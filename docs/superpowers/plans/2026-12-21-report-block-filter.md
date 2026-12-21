# Report, block, filter and community rules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Meet the App Store's and Google Play's rules for apps where people see each other's posts: report, block, a word filter, community rules people agree to, and a published contact address.

**Architecture:** Firestore rules enforce blocks and check every report against the real content; the data layer (`src/data/*`) gains `safety.ts` for blocks and reports and runs a lazily loaded word filter (`src/lib/moderation.ts`) before writing text; the app adds a report sheet, a block confirmation, a blocked-people list, an editor-only Reports screen and a `/rules` page.

**Tech Stack:** Expo Router (React Native + web), Firebase JS SDK 11 (Firestore), Firestore security rules, `obscenity` 0.4.6, Jest (unit + `@firebase/rules-unit-testing` against the emulator), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-21-report-block-filter-design.md`

## Global Constraints

- `obscenity` pinned exactly at `0.4.6` (MIT, no dependencies); loaded with `import()` only when text is checked.
- Rules must not depend on the held confirmed-email rules (revert 24b377a). Rule changes reach production only through the "Publish Firestore rules" workflow, which the owner approves.
- Report reasons, in this order: `spam` "Spam", `harassment` "Harassment or bullying", `hate` "Hate speech", `sexual` "Sexual content", `other` "Something else".
- Report text: comments up to 1000 characters (`DIARY_LIMITS.comment`), reviews up to 6000 (`DIARY_LIMITS.review`); note up to 500.
- Filter message: "Please reword this: it includes words eyelevel doesn't allow."
- Report confirmation: "Thanks for telling us. We'll take a look."
- Sign-up line: "By creating an account, you agree to the Community rules and the Privacy policy." (both linked).
- Community rules version: `1` (`users/{uid}.rulesAccepted`).
- Handled reports are deleted 90 days after `handledAt`; open reports are never deleted by the clean-up.
- New icons only through `npm run fonts` (the icon font is trimmed to icons in use).
- `SUPPORT_EMAIL` is `"jonathanwubrave@gmail.com"` (the owner's chosen support address). Anything that shows it still renders nothing if it's ever set to `""`.

## Review Focus

- Reporting something deleted in the meantime: the rules refuse it; the sheet should say "We couldn't send this: it may have been changed or deleted." instead of a permission error (test in Task 7).
- Blocking a stranger (no friendship, no requests): the batch deletes missing documents and must still succeed (test in Task 5).
- Editing a review to add a slur: `updateLog` must refuse it like `logFilm` does, and leave the entry as it was (test in Task 2).
- An editor deleting a comment its author already deleted: the report must still be marked handled, without an error (test in Task 5).
- Reporting your own comment, review or profile: hidden in the app and refused by the rules (test in Task 4).

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/lib/moderation.ts` (new) | The word filter: `isAllowed`, `assertAllowed`, `ModerationError` |
| `src/lib/errors.ts` | `ModerationError` shows its own message |
| `src/data/diary.ts`, `library.ts`, `profile.ts`, `swipes.ts` | Call `assertAllowed` before writing text |
| `firestore.rules`, `firestore.indexes.json` | Blocks, reports, `rulesAccepted`, editors deleting comments; indexes |
| `src/data/safety.ts` (new) | Blocks and reports: every read and write |
| `src/data/types.ts` | `ReportKind`, `ReportReason`, `Report` |
| `src/data/account.ts` | Deleting an account removes your reports and blocks |
| `src/lib/blocking.ts` (new) | `withoutBlocked`: the one filter every list uses |
| `src/context/SocialContext.tsx` | `blocked`, `isBlocked`, `block`, `unblock` |
| `src/components/safety/ReportSheet.tsx`, `useBlockPerson.ts` (new) | Reporting and blocking UI |
| `app/log/[uid]/[id].tsx`, `app/user/[uid].tsx`, `app/(tabs)/profile.tsx` | Entry points, Blocked people, the editors' Reports row |
| `app/reports.tsx` (new), `src/hooks/useReports.ts` (new) | The editors' Reports screen |
| `app/rules.tsx` (new), `app/privacy.tsx`, `app/register.tsx`, `src/components/auth/SocialSignIn.tsx`, `src/components/safety/RulesAgreement.tsx` (new) | Community rules and agreeing to them |
| `scripts/cleanup-rounds.js` | Nightly: delete reports handled over 90 days ago |
| `docs/FEATURES.md`, `docs/DEVELOPMENT.md` | What people can do; the data model |

---

### Task 1: The word filter

**Files:**
- Create: `src/lib/moderation.ts`
- Modify: `src/lib/errors.ts`, `package.json`, `package-lock.json`
- Test: `tests/unit/moderation.test.ts`

**Interfaces:**
- Produces: `type TextKind = "talk" | "name"`; `isAllowed(text: string, kind: TextKind): Promise<boolean>`; `assertAllowed(texts: readonly (string | null | undefined)[], kind: TextKind): Promise<void>` (throws `ModerationError`); `class ModerationError extends Error` with `name = "ModerationError"` and the filter message.

- [ ] **Step 1: Add the dependency:** `npm install --save-exact obscenity@0.4.6`.

- [ ] **Step 2: Write the failing tests**

```ts
describe("the word filter", () => {
  it.each(["you n1gger", "f4gg0t", "a k1ke", "what a retard", "tranny"])("talk: refuses slurs, even disguised (%s)", async (t) => {
    expect(await isAllowed(t, "talk")).toBe(false);
  });
  it.each(["Moby Dick", "Dick Tracy", "Bad Ass Mama", "Shithouse", "this film is fucking great", "a harrowing film about rape and incest",
    "Boogie Nights is about porn", "I Am Not Your Negro", "the Dyke March", "a chink in the armour", "Fagin in Oliver Twist", "Scunthorpe",
    "what is this film about", ""])(
    "talk: lets film talk through (%s)", async (t) => expect(await isAllowed(t, "talk")).toBe(true));
  it.each(["fuck", "sh1thead", "cunt", "dickhead", "n1gger"])("name: refuses profanity and slurs (%s)", async (t) => {
    expect(await isAllowed(t, "name")).toBe(false);
  });
  it.each(["Moby", "Charles Dickens", "Scunthorpe", "Jo"])("name: lets ordinary names through (%s)", async (t) => expect(await isAllowed(t, "name")).toBe(true));
  it("assertAllowed throws the message people see, and skips empty values", async () => {
    await expect(assertAllowed([null, "fine", "you n1gger"], "talk")).rejects.toThrow("Please reword this: it includes words eyelevel doesn't allow.");
    await expect(assertAllowed([undefined, ""], "name")).resolves.toBeUndefined();
    const error = await assertAllowed(["f4gg0t"], "talk").catch((e) => e);
    expect(friendlyError(error)).toBe("Please reword this: it includes words eyelevel doesn't allow.");
  });
  it("checks a 6000-character review quickly", async () => {
    const started = Date.now();
    expect(await isAllowed("A slow, beautiful film. ".repeat(250), "talk")).toBe(true);
    expect(Date.now() - started).toBeLessThan(500);
  });
});
```

- [ ] **Step 3: Run:** `npx jest tests/unit/moderation.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 4: Implement `src/lib/moderation.ts`.** One matcher per kind, built once on first use from `englishDataset` with `englishRecommendedTransformers`. "name" uses the whole dataset. "talk" keeps only phrases whose `metadata.originalWord` is in `SLURS = ["abeed", "abo", "africoon", "arabush", "boonga", "chingchong", "chink", "fag", "kike", "nigger", "retard", "spastic", "tranny"]` (via `removePhrasesIf`). Both add whitelisted terms `["chink in the armour", "chink in the armor", "fagin", "dickens", "scunthorpe"]` to the built `whitelistedTerms`. Add `"ModerationError"` to `APP_ERRORS` in `src/lib/errors.ts`.

- [ ] **Step 5: Run:** `npx jest tests/unit/moderation.test.ts`. Expected: PASS. If a listed innocent phrase still fails, add its exact phrase to the whitelist, not to the slur list.

- [ ] **Step 6: Commit:** `git add src/lib/moderation.ts src/lib/errors.ts tests/unit/moderation.test.ts package.json package-lock.json && git commit -m "Word filter: slurs in film talk, more in names"`

### Task 2: The filter in the data layer

**Files:**
- Modify: `src/data/diary.ts` (`logFilm`, `updateLog`, `addComment`), `src/data/library.ts` (`createList`, `updateList`), `src/data/profile.ts` (`setupAccount`, `updateProfile`), `src/data/swipes.ts` (`createRound`, `joinRound`)
- Test: `tests/rules/data-layer.test.ts`

**Interfaces:**
- Consumes: `assertAllowed`, `ModerationError` (Task 1).
- Produces: every listed function rejects with `ModerationError` before writing anything when text is refused.

- [ ] **Step 1: Write the failing tests** in a new `describe("the word filter", …)`, using the file's `signUp`, `withState`, `caught`:
  - `addComment` with "you n1gger" rejects with name `ModerationError`; the entry has no comments.
  - `logFilm` with review "Moby Dick is a slog" saves; with review "f4gg0t" rejects and writes no diary entry.
  - `updateLog` changing the review to "you n1gger" rejects; `getEntry` still has the old review.
  - `createList` named "k1ke films" rejects; "Sex comedies" saves.
  - `updateProfile` with username "dickhead" rejects; display name "Dick Smith" saves; bio "you n1gger" rejects; bio "fuck yeah, films" saves (Ruling R7).
  - `joinRound` with guest name "n1gger" rejects; "Dick" saves.
  - `setupAccountWithGeneratedUsername` with display name "Dick Smith" creates the profile with that display name and a username matching `/^member\d{4}$/`; with display name "you n1gger" it creates the profile with display name "Film fan".
- [ ] **Step 2: Run:** `npm run test:rules -- -t "the word filter"`. Expected: FAIL.
- [ ] **Step 3: Implement:** first line of each function, before any read or write: `await assertAllowed([...], "talk" | "name")` with review and tags (talk), comment text (talk), list name and description (talk), display name and bio (talk), username (name), `hostName` / guest `name` (talk). `setupAccountWithGeneratedUsername` treats a `ModerationError` on a candidate like `UsernameTakenError`, switches the remaining candidates to the base `member` once the derived base is refused, and uses the display name "Film fan" when the display name itself is refused (Ruling R7). Imports are left out (spec: non-goal).
- [ ] **Step 4: Run:** `npm run test:rules`. Expected: PASS (the whole suite).
- [ ] **Step 5: Commit:** `git commit -m "Check text with the word filter before saving it"` (the four data files and the test).

### Task 3: Rules for blocks, agreeing to the rules, and editors deleting comments

**Files:**
- Modify: `firestore.rules`
- Test: `tests/rules/firestore.rules.test.ts`

**Interfaces:**
- Produces: `users/{uid}/blocked/{other}` documents `{ createdAt }`; rules functions `blocked(owner, other)` and `eitherBlocked(a, b)`; `users/{uid}.rulesAccepted` (int, 1 to 100).

- [ ] **Step 1: Write the failing tests** in `describe("blocking", …)` and additions to existing describes, using `seedAccount`, `seedFriendship`, `seedRequest`, `seedDoc`, `diaryData`, `commentData`:
  - The owner creates `users/alice/blocked/bob` with `{ createdAt: serverTimestamp() }`, reads it and deletes it; bob can't read or create it; alice can't block herself; extra fields are refused.
  - With `users/alice/blocked/bob`: bob's request to alice fails, alice's request to bob fails; with a seeded request from bob, alice accepting it (the friendship create) fails.
  - With a friendship and a "friends" diary entry of alice's, plus the block: bob's comment create fails; bob's like toggle fails. Without the block, both succeed (existing tests).
  - (Ruling R8) While alice and bob are friends, alice creating the block alone fails; one batch that creates it and deletes the friendship and both requests succeeds. A pending request either way also stops a lone block create. Blocking a stranger (nothing to delete) succeeds.
  - With `editors/eve` seeded: eve deletes bob's comment on alice's entry; carol (a friend of alice, not the author) can't.
  - `users/alice` update with `rulesAccepted: 1` succeeds; `"yes"` and `0` fail.
- [ ] **Step 2: Run:** `npm run test:rules -- -t "blocking|rulesAccepted|editor"`. Expected: FAIL.
- [ ] **Step 3: Implement** in `firestore.rules`: the two functions; a `match /blocked/{otherId}` inside `users/{userId}` (owner reads and deletes; create needs `otherId != userId`, keys only `createdAt`, `createdAt == request.time`, and `!existsAfter` on the friendship and on the friend requests both ways, so the block's write must end the friendship (Ruling R8); no update); `&& !eitherBlocked(...)` on friend request create and friendship create; `&& !blocked(userId, uid())` on comment create and on the like branch of the diary update; `|| isEditor()` on comment delete; `rulesAccepted` in the `users/{uid}` allowed keys and in `validUserFields`.
- [ ] **Step 4: Run:** `npm run test:rules`. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "Rules: blocks, agreeing to the community rules, editors delete comments"`

### Task 4: Rules for reports

**Files:**
- Modify: `firestore.rules`, `firestore.indexes.json`
- Test: `tests/rules/firestore.rules.test.ts`

**Interfaces:**
- Produces: `reports/{id}` with exactly `reporter, kind, subject, path, text, reason, note?, createdAt, status` on create, plus `handledBy, handledAt` after handling (field table in the spec).

- [ ] **Step 1: Write the failing tests** in `describe("reports", …)` (`report(overrides)` builds a valid comment report by bob about carol's comment on alice's "friends" entry; all three are friends of each other):
  - comment: valid succeeds; `text` differing by one character fails; `subject` not the author fails; a reporter who isn't alice's friend fails; reporting your own comment fails; a deleted comment fails.
  - review: bob reports alice's review with the exact text: succeeds; a private entry fails; an empty review fails.
  - person: `path: null, text: ""` about an existing profile succeeds; about yourself fails; about a missing profile fails.
  - `status` other than `"open"`, a `reason` not in the list, a note over 500 characters, extra keys: each fails.
  - With `editors/eve`: eve lists `where("status", "==", "open")` ordered by `createdAt` desc; eve updates to `{ status: "handled", handledBy: "eve", handledAt: serverTimestamp() }`; eve deletes. carol can't read bob's report; bob reads, lists (`where("reporter", "==", "bob")`) and deletes his own; bob can't update it. (Ruling R9) bob deleting a report that's already gone succeeds; carol still can't delete bob's.
- [ ] **Step 2: Run:** `npm run test:rules -- -t reports`. Expected: FAIL.
- [ ] **Step 3: Implement** `match /reports/{reportId}`. Parse `path` with `split('/')` and read it with `get(path('/databases/' + database + '/documents/' + d.path))`: comment paths have 6 segments `users/{owner}/diary/{entry}/comments/{id}`, review paths 4. Visibility uses the existing `isFriend` and `diaryEntry`. Every kind requires `subject != uid()`. Indexes: `reports` (`status` ASC, `createdAt` DESC) and (`status` ASC, `handledAt` ASC); collection group `comments` (`entryOwner` ASC, `author` ASC) for Task 5.
- [ ] **Step 4: Run:** `npm run test:rules`. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "Rules: reports, checked against the reported content"`

### Task 5: Blocks and reports in the data layer

**Files:**
- Create: `src/data/safety.ts`
- Modify: `src/data/types.ts`, `src/data/account.ts`
- Test: `tests/rules/data-layer.test.ts`

**Interfaces:**
- Consumes: the rules and indexes from Tasks 3 and 4.
- Produces, in `src/data/types.ts`: `type ReportKind = "comment" | "review" | "person"`; `type ReportReason = "spam" | "harassment" | "hate" | "sexual" | "other"`; `interface Report { id: string; reporter: string; kind: ReportKind; subject: string; path: string | null; text: string; reason: ReportReason; note: string | null; createdAt: Timestamp | null; status: "open" | "handled" }`.
- Produces, in `src/data/safety.ts`:
  - `blockPerson(db: Firestore, me: string, other: string): Promise<void>`
  - `unblockPerson(db: Firestore, me: string, other: string): Promise<void>`
  - `subscribeBlocked(db: Firestore, me: string, onChange: (uids: string[]) => void, onError: OnError): Unsubscribe`
  - `reportContent(db: Firestore, input: { reporter: string; kind: ReportKind; subject: string; path: string | null; text: string; reason: ReportReason; note?: string }): Promise<void>`
  - `subscribeOpenReports(db: Firestore, onChange: (reports: Report[]) => void, onError: OnError): Unsubscribe` (newest first, 50)
  - `markReportHandled(db: Firestore, reportId: string, editor: string): Promise<void>`
  - `deleteReportedComment(db: Firestore, report: Report, editor: string): Promise<void>`

- [ ] **Step 1: Write the failing tests** in `describe("blocking and reporting", …)`:
  - alice and bob are friends, with a pending request between alice and carol; bob has two comments on alice's entries and one on carol's. `blockPerson(alice, bob)`: the friendship is gone, `users/alice/blocked/bob` exists, bob's two comments on alice's entries are gone, his comment on carol's entry stays. `sendFriendRequest` from bob to alice then rejects.
  - `blockPerson(alice, dan)` with no relationship succeeds (Review Focus).
  - `unblockPerson` removes the block and doesn't restore the friendship.
  - `reportContent` for carol's comment (by bob, a friend) writes an open report; `subscribeOpenReports` as editor eve delivers it; `deleteReportedComment` removes the comment and marks the report handled by eve; after carol deletes her own comment first, `deleteReportedComment` still marks it handled (Review Focus).
  - `deleteUserData` for bob removes `reports` where `reporter == bob` and everything under `users/bob/blocked`; extend the existing "nothing left" test.
- [ ] **Step 2: Run:** `npm run test:rules -- -t "blocking and reporting|deleteUserData"`. Expected: FAIL.
- [ ] **Step 3: Implement.** `blockPerson`: one batch (the block, the friendship by `pairId`, both requests), then delete the comments found by the collection-group query `entryOwner == me && author == other`, in batches of 400. `reportContent` trims `note` with `sanitizeMultiline` and leaves it out when empty. `deleteReportedComment`: one batch deleting `report.path` and marking the report handled. `account.ts` adds both deletions to `deleteUserData`.
- [ ] **Step 4: Run:** `npm run test:rules`. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "Data: blocking, reporting, and what deleting an account removes"`

### Task 6: Blocked people disappear from the blocker's app

**Files:**
- Create: `src/lib/blocking.ts`
- Modify: `src/context/SocialContext.tsx`, `app/(tabs)/friends.tsx` (`FindPeople`), `src/components/social/FindFriends.tsx`, `src/components/social/Nearby.tsx`, `app/log/[uid]/[id].tsx` (comments and "Liked by"), `src/components/diary/Incoming.tsx`
- Test: `tests/unit/blocking.test.ts`

**Interfaces:**
- Consumes: `blockPerson`, `unblockPerson`, `subscribeBlocked` (Task 5).
- Produces: `withoutBlocked<T>(items: readonly T[], uidOf: (item: T) => string, blocked: ReadonlySet<string>): T[]`; on `SocialValue`: `blocked: ReadonlySet<string>`, `isBlocked(uid: string): boolean`, `block(uid: string): Promise<void>`, `unblock(uid: string): Promise<void>`.

- [ ] **Step 1: Write the failing test:** `withoutBlocked` keeps order, drops blocked uids, returns the same items when nothing is blocked.
- [ ] **Step 2: Run:** `npx jest tests/unit/blocking.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `withoutBlocked`; subscribe to `subscribeBlocked` in `SocialProvider` while signed in; apply `withoutBlocked` to search results, Find friends results, nearby people, comments, likers and incoming comments and likes.
- [ ] **Step 4: Run:** `npx jest tests/unit/blocking.test.ts && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "Hide blocked people everywhere in the blocker's app"`

### Task 7: Reporting and blocking from comments, reviews and profiles

**Files:**
- Create: `src/components/safety/ReportSheet.tsx`, `src/components/safety/useBlockPerson.ts`
- Modify: `app/log/[uid]/[id].tsx`, `app/user/[uid].tsx`, `src/components/ui/iconGlyphs.json` and the icon fonts (through `npm run fonts`)
- Test: `e2e/safety.spec.ts` (new)

**Interfaces:**
- Consumes: `reportContent` (Task 5), `block` / `unblock` / `isBlocked` (Task 6).
- Produces: `type ReportTarget = { kind: ReportKind; subject: string; subjectName: string; path: string | null; text: string }`; `ReportSheet({ target, onClose }: { target: ReportTarget | null; onClose: () => void })`; `useBlockPerson(): (uid: string, name: string) => Promise<boolean>`.
- testIDs: `comment-report-{commentId}`, `report-review`, `user-report`, `user-block`, `user-unblock`, `report-sheet`, `report-reason-{reason}`, `report-note`, `report-block`, `report-send`.

- [ ] **Step 1: Write the failing browser tests** (three people via `newUserPage`, made friends with the `befriend` pattern from `e2e/diary.spec.ts`):
  - carol comments on alice's log; bob opens it, taps `comment-report-…`, picks Harassment or bullying, ticks `report-block`, sends: the toast says "Thanks for telling us. We'll take a look."; carol's comment is no longer shown to bob; carol is gone from bob's friends list.
  - bob reports alice's review (`report-review`) as Spam.
  - On carol's profile, bob taps `user-block`, confirms: `user-unblock` shows; tapping it brings back `user-block`, without restoring the friendship.
  - With bob's report sheet already open on carol's comment, carol deletes the comment; bob's Send then shows "We couldn't send this: it may have been changed or deleted." (Review Focus; the sheet is opened first because comments update live and the button would otherwise disappear).
  - bob sees no report button on his own comments.
- [ ] **Step 2: Run:** `npm run test:e2e -- e2e/safety.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add the `outlined-flag` icon with `npm run fonts`. The sheet uses `Sheet`, `Chip`, `TextField` (500), `ToggleRow` and `Button`. A permission-denied error from `reportContent` shows the Review Focus message. The block confirmation (`useFeedback().confirm`, destructive): title "Block {name}?", message "You'll stop being friends, and they won't be able to send you a request, comment on your logs or like them. You won't see their comments or likes anywhere. They aren't told.", confirm label "Block". Buttons go on other people's comments, on a friend's non-empty review, and in the profile's action row next to `RelationshipActions`.
- [ ] **Step 4: Run:** `npm run test:e2e -- e2e/safety.spec.ts`. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "Report comments, reviews and people; block from a profile or a report"`

### Task 8: Blocked people in Profile

**Files:**
- Modify: `app/(tabs)/profile.tsx` (`PrivacyCard`)
- Test: `e2e/safety.spec.ts`

**Interfaces:**
- Consumes: `blocked`, `unblock` (Task 6); `useProfiles`.
- testIDs: `blocked-people` (the row, "Blocked people · {n}"), `blocked-sheet`, `unblock-{username}`.

- [ ] **Step 1: Write the failing test:** after bob blocks carol, Profile shows "Blocked people · 1"; the sheet lists carol; `unblock-{carol}` empties the list.
- [ ] **Step 2: Run** the spec. Expected: FAIL.
- [ ] **Step 3: Implement** the row (shown only when the count is above zero) and the sheet.
- [ ] **Step 4: Run** the spec. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "Profile: blocked people, with Unblock"`

### Task 9: Reports for editors

**Files:**
- Create: `app/reports.tsx`, `src/hooks/useReports.ts`
- Modify: `app/_layout.tsx` (`<Stack.Screen name="reports" options={{ title: "Reports" }} />`), `app/(tabs)/profile.tsx`
- Test: `e2e/safety.spec.ts`

**Interfaces:**
- Consumes: `subscribeOpenReports`, `markReportHandled`, `deleteReportedComment` (Task 5); `EditorGate`, `useEditorStatus`.
- Produces: `useOpenReports(): { reports: Report[]; loading: boolean; error: string | null }` (subscribes only for editors).
- testIDs: `reports-link` ("Reports · {n} open"), `report-{id}`, `report-delete-comment`, `report-handled`.

- [ ] **Step 1: Write the failing test** (`makeEditor` from `e2e/editorial.spec.ts`): eve is an editor; after bob reports carol's comment, eve's Profile shows "Reports · 1 open"; `/reports` shows the reason, carol's full comment, "@bob reported @carol"; Delete comment removes the comment from alice's log and the report from the list. A second report is cleared with Mark handled. A non-editor at `/reports` sees the existing not-an-editor page.
- [ ] **Step 2: Run** the spec. Expected: FAIL.
- [ ] **Step 3: Implement** the hook, the screen and the Profile row (editors only, next to `EditorDeskCard`).
- [ ] **Step 4: Run** the spec. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "Editors: open reports, delete a reported comment, mark handled"`

### Task 10: Community rules, agreeing to them, contact, the privacy page

**Files:**
- Create: `app/rules.tsx`, `src/components/safety/RulesAgreement.tsx`
- Modify: `src/lib/links.ts`, `app/_layout.tsx` (`rules`, title "Community rules"), `app/register.tsx`, `src/components/auth/SocialSignIn.tsx`, `src/data/profile.ts` (`setupAccount`), `app/log/[uid]/[id].tsx` (posting a comment), `src/context/DiaryContext.tsx` (`LogSheet` save with a review), `app/privacy.tsx`, `app/(tabs)/profile.tsx` (About: Contact)
- Test: `tests/rules/data-layer.test.ts`, `e2e/safety.spec.ts`, `e2e/smoke.spec.ts`

**Interfaces:**
- Produces: in `src/lib/links.ts`, `SUPPORT_EMAIL = "jonathanwubrave@gmail.com"` and `COMMUNITY_RULES_VERSION = 1`; in `src/data/profile.ts`, `acceptCommunityRules(db: Firestore, uid: string): Promise<void>` and `setupAccount` writing `rulesAccepted: COMMUNITY_RULES_VERSION` in a separate write after the account is created, ignoring a permission-denied refusal (Ruling R15); `useRulesAgreement(): { ensureAgreed: () => Promise<boolean> }` (resolves true at once when `users/{uid}.rulesAccepted >= 1`; otherwise opens the agreement sheet, testID `rules-agreement`, button `rules-agree` "Agree and post", and resolves on its answer; if recording the agreement is refused with permission-denied, it still resolves true and doesn't ask again until the app restarts (Ruling R15)).

- [ ] **Step 1: Write the failing tests:**
  - data-layer: a new account's `users/{uid}` has `rulesAccepted: 1`; `acceptCommunityRules` sets it on an account without it.
  - e2e: the register page and the social buttons show the sign-up line, linking to `/rules` and `/privacy`; `/rules` has the sections the spec lists.
  - e2e: an account whose `rulesAccepted` was removed (emulator REST PATCH with an `updateMask` and no field) sees `rules-agreement` when posting its first comment; after "Agree and post" the comment posts, and the next comment posts without it.
  - smoke: `/privacy` describes reports (who sees them, the copied text, 90 days after handling) and blocks.
- [ ] **Step 2: Run:** `npm run test:rules -- -t "account setup" && npm run test:e2e -- e2e/safety.spec.ts e2e/smoke.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the page (built like `app/privacy.tsx`), the line, the sheet, the gate before posting comments and reviews, and the privacy text. The Contact section (on `/privacy` and `/rules`) and the About link are `mailto:` links to `SUPPORT_EMAIL`, rendered only when it isn't empty; the e2e smoke test checks `/privacy` links to `mailto:jonathanwubrave@gmail.com`.
- [ ] **Step 4: Run** the same commands. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "Community rules: the page, agreeing at sign-up or before posting, privacy text"`

### Task 11: The nightly clean-up deletes old handled reports

**Files:**
- Modify: `scripts/cleanup-rounds.js`
- Test: `tests/rules/cleanup.test.ts`

**Interfaces:**
- Produces: `cleanupReports({ baseUrl, project, token, now, dryRun, log }): Promise<number>`, called from the script's main run after `cleanupBeacons`, with the same options.

- [ ] **Step 1: Write the failing test:** `it("deletes reports handled more than 90 days ago, and keeps recent and open ones")`: seed a report handled 91 days before `now`, one handled 89 days before, and an open one from a year ago; after `cleanupReports`, only the first is gone; a dry run deletes nothing and logs the count.
- [ ] **Step 2: Run:** `npm run test:rules -- -t "nightly cleanup"`. Expected: FAIL.
- [ ] **Step 3: Implement** with a structured query (`status == "handled"`, `handledAt` before the cutoff) and the existing `deleteAll`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "Nightly clean-up: reports handled more than 90 days ago"`

### Task 12: Documentation and the whole branch

**Files:**
- Modify: `docs/FEATURES.md` (reporting, blocking, the filter, community rules), `docs/DEVELOPMENT.md` (the `reports` and `blocked` data, the rules, the filter's two lists)

- [ ] **Step 1: Write the documentation** in the files' existing style.
- [ ] **Step 2: Run everything:** `npm run typecheck && npm run lint && npm test && npm run test:rules && npm run test:e2e`. Expected: all pass.
- [ ] **Step 3: Commit:** `git commit -m "Docs: reporting, blocking, the word filter and community rules"`
- [ ] **Step 4: After CI passes and `master` is updated, the rules publish waits for the owner's approval** (the "Publish Firestore rules" workflow). Until it's approved, production keeps the old rules: blocks and reports would be refused, so the app version with these screens ships after the publish.
