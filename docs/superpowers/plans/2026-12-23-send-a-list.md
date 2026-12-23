# Send a List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Anyone can be sent a list or collection by link and go through it, as swipe cards or a grid. Each person who finishes and the sender both get a collection in their own lists, and a collection can be sent on the same way.

**Architecture:**
- A send is a snapshot document, `sends/{code}`, that anyone with the code can read while it's open. Each person who goes through it writes their own decisions to `sends/{code}/pickers/{uid}`.
- Each side's app writes its own collection: a list document with a `collection` marker, plus the usual library membership.
  - The picker's app writes it on finishing.
  - The sender's app writes it from a live collection-group query over its finished picks.
- The nightly clean-up job and account deletion remove expired and deleted data.

**Tech Stack:** Expo SDK 58 / React Native 0.88, expo-router, React Native for Web, Firestore with security rules, Jest (unit + rules on the emulator), Playwright e2e (`scripts/run-e2e.js`).

**Spec:** `docs/superpowers/specs/2026-12-23-send-a-list-design.md`

## Global Constraints

- **Link and code:**
  - The link is `/pick/<code>`, built with `siteUrl()` from `src/lib/api.ts`.
  - The code comes from `newRoundCode()` (`src/lib/swipe.ts`: `CODE_ALPHABET`, `CODE_LENGTH` 6).
  - Link previews use one generic card, `PICK_METADATA`. They never show a send's details.
- **Limits:**
  - At most 200 films per send: the first 200 in the list page's order, newest `addedAt` first.
  - At most 50 people per send, counted by `pickerCount`.
  - A note of up to 140 characters, checked with `assertAllowed([note], "talk")`.
- **Time:**
  - A send is open to new people for 30 days.
  - A person has 30 days from starting to finish.
  - A finished pick is kept for 90 days after finishing.
- **Stop sharing** sets `stoppedAt`; it's a flag, not a delete. It closes the link to new people only. People already in can finish, unless the sender removes them.
- **Blocks:** a block either way denies reading the send, starting a pick and continuing one.
- **Accounts:** writes need `signedIn()` in the rules (signed in, not anonymous). The app also requires a ready, confirmed account, as for every other write.
- **Collections:**
  - Collections have their own limit of 100. The 50-list limit counts plain lists only.
  - A collection starts **private**.
  - It's named "<sender name> & <picker name>", sender first, with " 2", " 3"… when the name is taken, and at most 60 characters.
  - It records `with`, `fromTitle`, `fromName` and `source` (`<code>_<pickerUid>`). The source makes creating it idempotent.
- **Copy:** "Send", "Stop sharing", "Remove", "Keep", "Skip", "Finish", "Collections", "This link isn't available", "Sending lists is coming soon", "kept nothing", and "This sends the newest 200 of its N films." for a list longer than 200.
- **Rules and old rules:**
  - The rules and indexes publish waits for the owner's approval, and the website deploys at merge first.
  - Every send write maps `permission-denied` to `SendsOffError`, and the UI says "Sending lists is coming soon".
- **Release:** the Android app ships this in 1.2.3 (version code 10203). No new dependencies.

## Review Focus

- **Stopped mid-way:** someone who started before the sender pressed Stop sharing can still finish and gets their collection, while a newcomer sees "This link isn't available". Tested in Task 1 (rules) and Task 4 (e2e).
- **Reloading mid-way:** opening the link again, or on another device, resumes at the first undecided film, with decided films neither shown nor lost. Tested in Task 2 (unit) and Task 4 (e2e).
- **Sender not looking:** when the picker finishes while the sender's app is closed, the sender's collection appears the next time they open eyelevel. Tested in Task 5 (e2e).
- **Same two people twice:** the second collection is "Alex & Sam 2", and it never overwrites or merges with the first. Tested in Task 2 (unit) and Task 5 (e2e).
- **A list longer than 200 films:** it sends the newest 200, and the Send sheet says "This sends the newest 200 of its N films." Tested in Task 2 (unit: `sendFilms` and `sendSizeNote`); Task 3 renders `sendSizeNote`.

---

### Task 1: Rules and indexes for sends, picks and collections

**Files:**
- Modify: `firestore.rules`, `firestore.indexes.json`
- Test: `tests/rules/sends.test.ts` (new), `tests/rules/firestore.rules.test.ts` (collection marker on lists)

**Interfaces:**
- **Produces the data shapes later tasks write:**
  - **`sends/{code}`:**
    - `createdBy`, `senderName` (1–60), `title` (1–60), `note` (0–140);
    - `films` (MovieSnapshot maps, 1–200) and `filmIds` (numbers, the same size);
    - `filmCount` (equal to `films.size()`);
    - `from` (`{kind: "list"|"collection", listId: string ≤ 64}`);
    - `createdAt` (= `request.time`);
    - `expiresAt`, within `request.time` + 30 days ± 1 hour;
    - `stoppedAt` (null at create);
    - `pickerCount` (0 at create).
  - **`sends/{code}/pickers/{uid}`:**
    - `uid` (= the doc id), `sendCode` (= code), `sendOwner` (= the send's `createdBy`), `name` (1–60);
    - `kept` and `skipped`, number lists each ≤ 200, together ≤ `filmCount`, both contained in the send's `filmIds`;
    - `done`, `startedAt`, `finishedAt`, `updatedAt` (= `request.time`), `expiresAt`.
  - **List documents** may carry an optional `collection` map:
    - keys `with` (a list of 1–10 strings), `fromTitle` (≤ 60), `fromName` (≤ 60), `source` (≤ 80);
    - other list keys are unchanged.
- **Produces the indexes:** a collection-group composite index on `pickers` (`sendOwner` ASC, `done` ASC), and collection-group field overrides on `pickers.uid` and `pickers.expiresAt`.

- [ ] **Step 1: Write the failing rules tests** in `tests/rules/sends.test.ts`, using `member()`, `guest()`, `nobody()` and `asAdmin()`, as `tests/rules/swipes.test.ts` does. The test names give the assertions:
  - "a member creates a valid send; guests, signed-out visitors, other uids, 201 films, a 141-character note and a 31-day expiry are refused"
  - "anyone can get an open send by its code, except a signed-in person blocked either way; nobody can list sends except the sender's own (createdBy == me)"
  - "after Stop sharing, or after expiresAt: a newcomer and a signed-out visitor are refused, while the sender and an existing picker can still get it"
  - "only the sender can set stoppedAt, once, to request.time; nobody can change other fields"
  - "starting a pick: creating my picker document together with pickerCount + 1 in one batch succeeds; without the increment, as the sender, as a guest, on a stopped, expired or full (pickerCount 50) send, or across a block either way, it is refused"
  - "continuing: I can update my own kept/skipped while not done and before my expiresAt, and not someone else's; ids outside the send's filmIds, or more decisions than filmCount, are refused"
  - "finishing sets done, finishedAt = request.time and expiresAt = request.time + 90 days; after done nothing can be updated"
  - "a block after starting stops my updates and my reads of the send"
  - "the sender can list and delete the send's pickers; a picker can get and delete only their own"
  - "collection-group: the sender can query pickers where sendOwner == me and done == true; I can query pickers where uid == me; other queries are refused"
- [ ] **Step 2: Add to `tests/rules/firestore.rules.test.ts`:** "a list with a valid collection marker can be created and updated; unknown keys in it, an empty `with` or a 61-character fromTitle are refused".
- [ ] **Step 3: Run** `npm run test:rules`. Expected: the new tests FAIL.
- [ ] **Step 4: Implement the rules.**
  - Reuse `signedIn()`, `uid()` and `eitherBlocked(a, b)`.
  - Use `getAfter()` and `existsAfter()` for the join batch, as the friendships rules do.
  - Add a `match /{path=**}/pickers/{pickerId}` block for the collection-group queries.
  - Extend `validList` with the optional `collection` key.
  - Add the indexes to `firestore.indexes.json`.
- [ ] **Step 5: Run** `npm run test:rules`. Expected: all pass, and the existing rules tests stay green.
- [ ] **Step 6: Commit** `git commit -m "Rules: sends by link, picks, and lists that are collections"`

### Task 2: The data layer: sends, picks and collections

**Files:**
- Create: `src/lib/sends.ts` (pure helpers), `src/data/sends.ts` (Firestore)
- Modify: `src/data/types.ts`, `src/data/refs.ts`, `src/data/library.ts`, `src/context/LibraryContext.tsx`
- Test: `tests/unit/sends.test.ts` (new), `tests/rules/data-layer.test.ts`

**Interfaces:**
- Consumes the Task 1 shapes.
- **Produces, in `src/data/types.ts`:**
  - `CollectionInfo { with: string[]; fromTitle: string; fromName: string; source: string }`
  - `Watchlist.collection: CollectionInfo | null`
  - `Send { code; createdBy; senderName; title; note; films: MovieSnapshot[]; filmIds: number[]; filmCount; from: { kind: "list" | "collection"; listId: string }; createdAt; expiresAt; stoppedAt: Timestamp | null; pickerCount }`
  - `SendPick { uid; sendCode; sendOwner; name; kept: number[]; skipped: number[]; done; startedAt; finishedAt; updatedAt; expiresAt }`
  - `LIMITS.collectionsPerUser = 100`, `LIMITS.filmsPerSend = 200`, `LIMITS.pickersPerSend = 50` and `LIMITS.sendNote = 140`. `LIMITS.listsPerUser` now counts only lists without `collection`.
- **Produces, in `src/lib/sends.ts`:**
  - `SEND_OPEN_DAYS = 30`, `PICK_DAYS = 30`, `KEEP_FINISHED_DAYS = 90`
  - `sendFilms(entries: LibraryEntry[]): { films: MovieSnapshot[]; total: number }` returns newest `addedAt` first, capped at 200.
  - `sendState(send: Send, now: Date): "open" | "stopped" | "expired" | "full"`
  - `collectionName(senderName: string, pickerName: string, taken: string[]): string`
  - `collectionSource(code: string, pickerUid: string): string` returns `${code}_${pickerUid}`.
  - `pickProgress(send: Send, pick: SendPick | null): { decided: number; total: number; nextIndex: number }`
  - `toRoundFilm(film: MovieSnapshot): RoundFilm` takes genre names from the app's existing TMDB genre lookup, with `runtime: null` and `overview: ""`.
  - `pickUrl(code: string): string`
  - `sendSizeNote(total: number): string | null` returns "This sends the newest 200 of its N films." above 200, else null.
- **Produces, in `src/data/sends.ts`:**
  - `class SendsOffError`
  - `createSend(db, uid, input: { senderName: string; title: string; note: string; films: MovieSnapshot[]; from: Send["from"] }, makeCode = newRoundCode): Promise<string>`. It retries a taken code up to 5 times.
  - `stopSend(db, code)`
  - `subscribeSend(db, code, onSend: (send: Send | null) => void, onError)`
  - `subscribeMySends(db, uid, onSends: (sends: Send[]) => void, onError)`, newest first
  - `startPick(db, send: Send, uid, name)`, a batch: create the picker plus `pickerCount` + 1
  - `savePick(db, code, uid, kept: number[], skipped: number[])`
  - `finishPick(db, code, uid, kept, skipped)`
  - `subscribePick(db, code, uid, onPick: (pick: SendPick | null) => void, onError)`
  - `subscribeSendPicks(db, code, onPicks: (picks: SendPick[]) => void, onError)` (for the sender)
  - `subscribeFinishedPicksForMe(db, uid, onPicks, onError)` (collection group: `sendOwner == uid`, `done == true`)
  - `removePick(db, code, pickerUid)`
- **Produces, in `src/data/library.ts`:** `createCollection(db, uid, state: LibraryState, input: { name: string; info: CollectionInfo; films: MovieSnapshot[] }): Promise<string | null>`.
  - It returns `null`, with no write, when a list with the same `info.source` exists.
  - It creates the list with `visibility: "private"`.
  - It throws `LibraryError` at 100 collections.
  - It writes the list document and the films' library membership in one batch, creating entries from the snapshots for films not yet in the library.
  - It skips a film already in `LIMITS.listIdsPerMovie` lists.
- **Produces, in `LibraryContext`:**
  - `collections: ListSummary[]`, the lists with `collection`;
  - `createCollection(input) => Promise<string | null>`;
  - `defaultList` and quick-save ignore collections.

- [ ] **Step 1: Write the failing unit tests** in `tests/unit/sends.test.ts`:
  - `sendFilms` orders by `addedAt`, newest first, and caps at 200 (`total` stays the full count).
  - `sendSizeNote(201)` is "This sends the newest 200 of its 201 films.", and `sendSizeNote(200)` is null.
  - `sendState`:
    - open before `expiresAt`;
    - "stopped" when `stoppedAt` is set;
    - "expired" at or after `expiresAt`;
    - "full" at `pickerCount` 50.
  - `collectionName("Alex", "Sam", [])` is "Alex & Sam", and with `["alex & sam"]` taken it's "Alex & Sam 2". Long names are shortened so the result stays ≤ 60.
  - `pickProgress`:
    - `nextIndex` is the first film neither kept nor skipped;
    - `decided` counts both lists;
    - it's 0 with no pick.
  - `toRoundFilm` maps genre ids to names.
- [ ] **Step 2: Write the failing data-layer tests** in `tests/rules/data-layer.test.ts`:
  - "createSend writes a valid send and retries a taken code"
  - "a permission-denied write becomes SendsOffError"
  - "startPick then finishPick marks done with a 90-day expiresAt"
  - "createCollection writes the list with its marker and the films' membership, returns null for the same source, and refuses the 101st collection while the 50-list limit ignores collections"
- [ ] **Step 3: Run** `npx jest tests/unit/sends.test.ts --selectProjects unit` and `npm run test:rules`. Expected: FAIL.
- [ ] **Step 4: Implement** the interfaces above. `toWatchlist` reads `collection`, or null when it's absent.
- [ ] **Step 5: Run** the Step 3 commands, plus `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "Data: sends, picks and collections"`

### Task 3: Sending a list: the Send sheet, the link, the sender's page

**Files:**
- Create: `src/components/share/ShareLinkPanel.tsx` (extracted from `ShareRound`), `src/components/send/SendSheet.tsx`, `src/components/send/SendStatus.tsx`, `app/pick/[code].tsx` (the sender's branch and the "isn't available" state)
- Modify: `src/components/swipe/ShareRound.tsx` (it now uses `ShareLinkPanel`), `app/list/[id].tsx`, `src/lib/pageMetadata.ts`, `app/_layout.tsx`, `e2e/helpers.ts` (move `createList` here from `social.spec.ts`)
- Test: `e2e/send.spec.ts` (new)

**Interfaces:**
- Consumes the Task 2 data layer and helpers.
- **Produces:**
  - `ShareLinkPanel({ url: string; message: string; qrSize?: number })`
  - `SendSheet({ visible: boolean; list: ListSummary; entries: LibraryEntry[]; onClose: () => void })`
  - `SendStatus({ send: Send })`: the people who started and finished, with how many each kept ("kept nothing" for 0), **Remove** (`send-remove-<uid>`), **Stop sharing** (`send-stop`) and the share panel.
  - `SendSheet` shows `sendSizeNote(total)` when it isn't null.
  - the `/pick/[code]` route with `generateMetadata()` returning `PICK_METADATA`.
- **TestIDs:**
  - on the list page: `send-list` (the Send button) and `list-sends` (the "Sent" section, one row per send of this list: started and finished counts, Stop sharing, opens `/pick/<code>`);
  - in the sheet: `send-note`, `send-create`, `send-link`;
  - on the pick page: `pick-unavailable`.

- [ ] **Step 1: Write the failing e2e tests** in `e2e/send.spec.ts`:
  - "Send on a list makes a link and shows it with the share panel; the list's Sent section shows it"
  - "a note with a slur is refused with the filter's message"
  - "Stop sharing marks the send stopped in the Sent section"
  - "the sender opening their own link sees who started (none yet) and Stop sharing"
  - "an unknown code shows This link isn't available"
- [ ] **Step 2: Run** `node scripts/run-e2e.js e2e/send.spec.ts --trace off --project=chromium`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `SendsOffError` shows "Sending lists is coming soon" in the sheet.
  - The send's `senderName` is the account's display name.
  - `ShareRound`'s existing tests (`e2e/swipe.spec.ts`) must stay green.
- [ ] **Step 4: Run** the Step 2 command, then `e2e/swipe.spec.ts` and `e2e/watchlists.spec.ts`, and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Send a list: a link to share, and who's going through it"`

### Task 4: Going through a list: cards or grid, and the picker's collection

**Files:**
- Create: `src/hooks/usePick.ts`, `src/components/send/PickGrid.tsx`, `src/components/ViewSwitch.tsx` (extracted from `app/(tabs)/index.tsx`, which then imports it)
- Modify: `app/pick/[code].tsx`
- Test: `e2e/send.spec.ts`

**Interfaces:**
- Consumes the Task 2 data layer and helpers, and the Task 3 route.
- **Produces:**
  - `usePick(code)`, returning `{ send, pick, state, status: "loading" | "ready" | "missing" | "error", isSender }`
  - `PickGrid({ films: RoundFilm[]; decided: Record<number, boolean>; onDecide: (film: RoundFilm, keep: boolean) => void })`
  - `ViewSwitch({ value, onChange, choices })`, the same props as today, now exported.
- **The pick page shows, in order:**
  1. loading;
  2. `pick-unavailable` when missing, refused, blocked, or closed to you (stopped, expired or full, and you hadn't started);
  3. the sender's `SendStatus`, when you're the sender;
  4. signed-out preview `pick-preview`: "<sender> sent you <title> · N films", the note, the first posters, and "Sign in to pick", which returns to the same link after signing in;
  5. `pick-start` for a signed-in person who hasn't started (it calls `startPick`);
  6. picking, with `pick-progress` ("12 of 34") and **Finish** (`pick-finish`).
     - Cards are `SwipeDeck` with `testIDPrefix="pick"` and labels Keep/Skip, as on Discover: `onTap` opens the film's page, `onTrailer` opens the trailer layer, and `onUndo` takes back the last decision.
     - The grid is `PickGrid` with `pick-keep-<id>`/`pick-skip-<id>`.
     - The cards/grid switch is `ViewSwitch`, and each decision is saved with `savePick`.
     - When every film is decided, it finishes on its own.
  7. done, `pick-done`: "You kept N films" and the collection's name.
- **Finishing:**
  - Finishing calls `finishPick`, then `createCollection` with:
    - name `collectionName(send.senderName, myName, taken)`;
    - `info: { with: [send.senderName], fromTitle: send.title, fromName: send.senderName, source: collectionSource(code, myUid) }`;
    - the kept films.
  - Keeping nothing makes no collection.
- **Report** (`pick-report`) opens the existing report sheet for the sender's profile (`reportContent` with `kind: "person"`).

- [ ] **Step 1: Write the failing e2e tests** in `e2e/send.spec.ts`, with Alex sending a list of at least 4 films (Task 3's UI):
  - "Sam opens the link signed out, sees the preview, signs up, and lands back on it"
  - "Sam keeps 2 with cards and skips the rest in the grid; the counter counts; deciding the last film finishes on its own and shows You kept 2; Sam's lists have Alex & Sam with exactly those 2 films"
  - "Finish part-way keeps only the films kept so far"
  - **Review Focus:** "Sam reloads mid-way and continues at the first undecided film, with earlier decisions kept"
  - **Review Focus:** "after Alex stops sharing, Sam (already started) can still finish, while Jo (new) sees This link isn't available"
  - "a person Alex has blocked sees This link isn't available"
  - "Alex's Remove takes Sam out, and Sam's link becomes unavailable"
- [ ] **Step 2: Run** `node scripts/run-e2e.js e2e/send.spec.ts --trace off --project=chromium`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - Discover keeps using the extracted `ViewSwitch` unchanged. `e2e/explore.spec.ts`'s switch tests must stay green.
- [ ] **Step 4: Run** the Step 2 command, then `e2e/explore.spec.ts`, `e2e/compat.spec.ts` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Pick through a sent list: cards or grid, and a collection when you finish"`

### Task 5: Collections in your lists, the sender's copy, and sending a collection on

**Files:**
- Create: `src/hooks/useCollectSends.ts`, mounted once for a signed-in, ready account in the root layout
- Modify: `app/(tabs)/lists.tsx`, `app/list/[id].tsx`
- Test: `e2e/send.spec.ts`

**Interfaces:**
- Consumes `subscribeFinishedPicksForMe`, `createCollection`, `collectionName` and `collectionSource`.
- **`useCollectSends()`:** for each finished pick with kept films whose source isn't yet a collection, it does three things:
  1. gets the send;
  2. creates the sender's collection: name `collectionName(send.senderName, pick.name, taken)`, `info: { with: [pick.name], fromTitle: send.title, fromName: send.senderName, source }`, and the films of `send.films` whose ids are in `pick.kept`;
  3. at the 100 limit, holds the collection back and reports the waiting count.

  It must be safe to run on several devices at once, through the idempotent `source`.
- **The Lists tab:**
  - It gets a **Collections** section (`collections-section`), shown when there's at least one collection, under My lists.
  - Collection cards read "with <names> · from <fromName>'s <fromTitle>".
  - `collections-waiting` shows "N collections are waiting: remove a collection to add them" when held back.
  - My lists shows only lists without `collection`.
- **A collection's page:** `collection-from` shows the same line plus the date it was made. Its Send (Task 3's button) sends with `from.kind = "collection"`.

- [ ] **Step 1: Write the failing e2e tests** in `e2e/send.spec.ts`:
  - "with Alex's page open, Alex & Sam appears in Alex's Collections when Sam finishes, holding Sam's kept films"
  - **Review Focus:** "Alex's page closed while Sam finishes: Alex & Sam appears when Alex next opens eyelevel"
  - **Review Focus:** "Alex sends the same list to Sam again; after Sam finishes, both have Alex & Sam 2 beside the first"
  - "Sam sends Alex & Sam on to Jo; Jo keeps 1; Sam and Jo each have Sam & Jo with that film"
  - "a quick-save (a right swipe on Discover) goes to the Watchlist, never to a collection"
- [ ] **Step 2: Run** `node scripts/run-e2e.js e2e/send.spec.ts --trace off --project=chromium`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the Step 2 command, then `e2e/watchlists.spec.ts`, `e2e/social.spec.ts` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Collections: in both people's lists, and sendable on"`

### Task 6: Clean-up, account deletion, privacy, docs, version 1.2.3, and the whole run

**Files:**
- Modify:
  - `scripts/cleanup-rounds.js`: add `cleanupSends`, and call it from the job.
  - `src/data/account.ts`: delete my sends and their pickers, then my picks.
  - `app/privacy.tsx`: a "Sending a list" section, `privacy-send`, with the spec's Privacy text, and `UPDATED`.
  - `docs/FEATURES.md`, `docs/DEVELOPMENT.md`, `DEPLOYMENT.md`.
  - `app.json` and the version files: 1.2.3, version code 10203.
- Create: `release-notes/1.2.3.md`
- Test: `tests/unit/cleanup-rounds.test.ts`, `tests/rules/cleanup.test.ts`, `tests/rules/data-layer.test.ts`, `e2e/smoke.spec.ts`

**Interfaces:**
- **`cleanupSends({ baseUrl, project, token, now, dryRun, log }): Promise<{ sends: number; picks: number }>`:**
  1. A collection-group query deletes pickers with `expiresAt < now`.
  2. It then deletes sends that are closed (`expiresAt < now` or `stoppedAt` set) and have no pickers left.

  It uses the same REST calls as `cleanupRounds`, since the job's account can only read and delete.
- **`deleteUserData`** also:
  - deletes `sends where createdBy == uid`, each with its pickers;
  - deletes the collection-group pickers where `uid == uid`.

- [ ] **Step 1: Write the failing tests:**
  - **Unit, `cleanupSends`:** with a fake fetch, the URLs and bodies are those of the two queries and the deletes.
  - **Emulator:**
    - "an expired unfinished pick and an expired finished pick (90 days) are deleted; a send closed with no pickers is deleted; an open send and a closed send with a live pick stay"
    - "deleteUserData removes my sends with their pickers, and my picks on others' sends"
  - **Smoke:** `/privacy` has `privacy-send`, containing "link" and "90 days".
- [ ] **Step 2: Run** `npx jest tests/unit/cleanup-rounds.test.ts --selectProjects unit`, `npm run test:rules` and `node scripts/run-e2e.js e2e/smoke.spec.ts --trace off --project=chromium`. Expected: FAIL.
- [ ] **Step 3: Implement and write.**
  - Docs in each file's style.
  - `DEPLOYMENT.md`: publishing the rules and the new indexes, and the clean-up now covering sends.
  - `release-notes/1.2.3.md` in the 1.2.2 file's style: "Send a list" and "Collections".
  - Bump to 1.2.3 (10203) wherever 1.2.2 / 10202 is set.
- [ ] **Step 4: Run everything:** `npm run typecheck && npm run lint && npm test && npm run test:rules && npm run test:e2e`. Expected: all pass.
- [ ] **Step 5: Commit** `git commit -m "Send a list: clean-up, account deletion, privacy, docs, 1.2.3"`
