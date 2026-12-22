# Report, block, filter and community rules

Design, 2026-12-21. Approved in conversation: reports stay in the app (no email), and the
design below as proposed. Changed since: the filter (see "Filter"), what editors see, what a
block hides, and how long reports are kept (after a review of this document); the owner left
those to my recommendations ("go with your call").

## Why

Both app stores ask apps where people see each other's posts for the same safety features
before they'll list them:

- **Apple** (App Review Guideline 1.2): a way to filter objectionable material from being
  posted, a way to report offensive content with timely responses, a way to block abusive
  users, and published contact information.
- **Google Play** (User Generated Content policy): people accept the app's terms before
  posting; social apps offer in-app reporting of users and content, and blocking.

In eyelevel, diary reviews and comments are seen only by friends; profiles (name, username,
bio, avatar colour) are seen by every member, and any member can send a friend request. The
goal is to meet both stores' rules with as little friction as possible for a small app used by
friends.

## Goals, non-goals, anti-goals

Goals:

- Report a comment, a friend's review, or a person, with a reason and an optional note.
- Block a person; unblock from a list.
- Filter offensive words before text is saved.
- Community rules on a page of their own, agreed to before posting.
- Editors see open reports in the app, with a count, and can delete a reported comment and
  mark reports handled.
- A support email shown on the privacy page, the rules page and in Profile → About, once the
  owner has chosen it.

Non-goals:

- Email or push notifications for reports (decided: in-app only for now).
- Automated or AI moderation; suspending accounts in the app (editors use the Firebase console).
- An appeals flow.
- Filtering Letterboxd and IMDb imports (the person's own past entries, friends-only).

Anti-goals (failures even if it technically works):

- A blocked person can still send the blocker a friend request, or comment on or like the
  blocker's entries.
- Someone who blocked a person still sees that person's comments or likes anywhere in the app.
- An editor acts on a report whose text doesn't match the real content.
- The filter blocks ordinary film talk: titles such as Moby Dick, plots involving sex or
  violence.
- Existing users face more than a one-time agreement.
- Editors gain read access to diaries they couldn't read before.

## Constraints

- Firestore rules are the enforcement layer. Rule changes publish through the "Publish
  Firestore rules" workflow, which the owner approves.
- The confirmed-email rules are held (revert 24b377a) until after the next release; new rules
  must not depend on them.
- Web bundle size matters (the first page's JavaScript was cut by a third in December): the
  filter loads only when text is checked.
- The icon font holds only the icons in use (`src/components/ui/icons.ts`): a new icon needs
  `npm run fonts`.
- The privacy page says exactly what is kept and what deletion removes; it's also the
  data-deletion page given to Facebook. Anything this design stores is described there.
- Every rule change gets rules tests (tests/rules); flows get browser tests (e2e).

## Approaches considered

**Where reports go.** (a) A Reports list in the app for editors, with a count badge. (b) Email
to the owner through an email service. (c) Both. The owner chose (a): nothing new to sign up
for; email can come later.

**How blocking is enforced.** (a) A block document per blocked person, checked by the rules on
friend requests, friendships, comments and likes on the blocker's own entries, plus a client
batch that unfriends and cancels requests, and client-side hiding everywhere for the blocker.
(b) Hiding in the client only: a blocked person could still write through the API. (c) Rules
that hide each person from the other everywhere, including threads on mutual friends' entries:
a list query can't be filtered per comment author, so it can't be done with rules. Chosen: (a).

**What editors see.** (a) Editors may read any diary entry and comment: changes the privacy
promise. (b) Editors may read only reported items: needs a lookup document per reported path.
(c) The report holds a full copy of the reported text, which the rules check against the real
content when the report is made. Chosen: (c), the only one that keeps the promise.

**How text is filtered.** (a) The `obscenity` library (MIT, no dependencies, 0.4.6 from January
2026), loaded only when checking. (b) A hand-written word list: easy to get wrong in both
directions (disguised spellings, false positives). (c) A moderation API: needs a provider and
key. Chosen: (a).

## Design

### Data

`reports/{reportId}`, written once by the reporter:

| Field | Type | Notes |
| --- | --- | --- |
| `reporter` | string | the reporter's uid |
| `kind` | `"comment"`, `"review"` or `"person"` | |
| `subject` | string | uid of the person reported, or the author of the content |
| `path` | string or null | the comment's or diary entry's document path; null for a person |
| `text` | string | a full copy of the comment or review; empty for a person |
| `reason` | `"spam"`, `"harassment"`, `"hate"`, `"sexual"` or `"other"` | |
| `note` | string, up to 500, optional | |
| `createdAt` | timestamp | `request.time` |
| `status` | `"open"` or `"handled"` | created `"open"` |
| `handledBy`, `handledAt` | string, timestamp | set by an editor |

`users/{uid}/blocked/{otherUid}`: `{ createdAt }`. Only its owner reads and writes it; rules
use `exists()` to check it, so a blocked person can't read it (they aren't told).

`users/{uid}.rulesAccepted`: a number, the version of the community rules agreed to (1).

### Rules

- `reports` create: signed in, `reporter == uid()`, fields as above, `status == "open"`,
  `createdAt == request.time`, and, by kind:
  - comment: `path` is the comment's path, `users/{entryOwner}/diary/{entryId}/comments/{id}`
    (the entry's owner, not necessarily the subject); the comment exists, its `author == subject`, its `text == text`, and the reporter can read it (the entry's
    owner, or a friend of the owner on an entry marked "friends");
  - review: `path` is `users/{subject}/diary/{id}`; the entry exists, its `review == text`, it
    isn't empty, and the reporter is a friend of `subject` on an entry marked "friends";
  - person: `path == null`, `text == ""`, the subject's profile exists, `subject != reporter`.
- `reports` update (only `status`, `handledBy == uid()`, `handledAt == request.time`): editors.
  Read and delete: editors, or the reporter for their own reports (see "Reports and account
  deletion"). Deleting a report that's already gone is a harmless no-op, as for friend
  requests and comments, so deleting an account doesn't fail when the nightly clean-up removed
  one of its reports a moment earlier.
- `users/{uid}/blocked/{other}`: owner only; `other != uid`; created only by a write that leaves
  no friendship and no friend request between the two (the block batch deletes them), so a block
  always ends the friendship. Otherwise a block written straight to the database could leave the
  two friends, and the blocked person couldn't take back their likes, which deleting an account
  does.
- Friend requests and friendships: can't be created if either person has blocked the other.
- Comments: can't be created on the entry of someone who has blocked you. Editors may delete any
  comment.
- Likes: can't be toggled on the entry of someone who has blocked you.
- `users/{uid}` accepts `rulesAccepted` (a number) among its allowed keys.
- An index for `reports` where `status == "open"`, newest first.

### Blocking

Block someone (from their profile, or with the report sheet's "Block them too") after a
confirmation that says what happens (the report sheet's tick is the confirmation there):

1. deletes their comments on my diary entries (the entry owner may delete comments on their
   entries), so a failure here leaves nothing blocked and Block can be tried again;
2. one batch creates `users/{me}/blocked/{them}`, deletes the friendship, if any, and deletes
   friend requests in both directions (the rules require all three in the block's write);
3. deletes any comments of theirs posted in between.

Without the friendship, neither can see the other's diary or lists. My app then hides the
blocked person everywhere: their comments on any entry (including mutual friends'), their likes
in "Liked by" and in Likes & comments, and their profile in search results, Find friends and
People nearby. Their old likes stay stored on my entries (an owner can't change likes) but never
show.

What a block doesn't do, by design: they can still see my profile (profiles are visible to
every member), and they can still comment on a mutual friend's entry; their app shows my
comments there, mine hides theirs.

Profile → Privacy → **Blocked people** lists them with **Unblock** (deletes the block document;
it doesn't restore the friendship).

### Reporting

- A comment row: a small Report button on other people's comments (the log screen,
  `app/log/[uid]/[id].tsx`), beside the existing delete button.
- A friend's review: Report under the review on the log screen.
- A person: Report and Block buttons in the profile's action row (`app/user/[uid].tsx`), next to
  the friend button (`RelationshipActions`).

The Report sheet (the existing `Sheet`): reason chips (Spam; Harassment or bullying; Hate
speech; Sexual content; Something else), an optional note, and **Block them too**. Sending
writes the report (and the block batch if ticked) and confirms: "Thanks for telling us. We'll
take a look."

### Moderation (editors)

- Profile shows editors a **Reports** row with the number of open reports (a live query, limited
  to 50), beside the existing editor desk card.
- `/reports`, behind the existing `EditorGate`: open reports, newest first, each with reason, the
  full reported text, the note, who reported whom (usernames, linking to their profiles), and
  when. Actions: **Delete comment** (comment reports; deletes the document at `path`) and **Mark
  handled**.

### Reports and account deletion

Reports would otherwise outlive the accounts involved, and the privacy page promises that
deleting an account removes the person's likes and comments straight away. Decided:

- Reports you made are deleted with your account: reporters may list and delete their own
  reports, and `deleteUserData` does it.
- Reports about you are kept until an editor handles them, then deleted 90 days after handling
  by the nightly clean-up (`scripts/cleanup-rounds.js`), even if you delete your account
  meanwhile, so deleting an account doesn't erase evidence of abuse.
- The privacy page says this, and that eyelevel's editors see reports, including the copied
  text.

So the `reports` read rule becomes: editors, or the reporter for their own reports; delete:
editors, or the reporter.

### Filter

`src/lib/moderation.ts` exposes `checkText(text, kind)`, loading `obscenity` on first use. The
data layer checks before writing and throws an error the screens already show as a message:
"Please reword this: it includes words eyelevel doesn't allow."

| Text | Saved by | Seen by | Blocked |
| --- | --- | --- | --- |
| Reviews and tags | `logFilm`, `updateLog` (`src/data/diary.ts`) | friends | slurs only |
| Comments | `addComment` (`src/data/diary.ts`) | friends | slurs only |
| List names and descriptions | `createList`, `updateList` (`src/data/library.ts`) | friends | slurs only |
| Display name and bio | `setupAccount`, `updateProfile` (`src/data/profile.ts`) | every member | slurs only (people's real names) |
| Username | `setupAccount`, `updateProfile` (`src/data/profile.ts`) | every member | the library's whole English list |
| A guest's first name in a swipe round | `createRound`, `joinRound` (`src/data/swipes.ts`) | the round | slurs only |

Change from the proposal, which said slurs and strong profanity everywhere: trying the library
on film talk showed that blocking profanity and sexual words would block titles (Moby Dick, Dick
Tracy, Bad Ass Mama, Pussycat Dolls) and plot talk (sex, rape, incest, porn). "Slurs only" is the
library's list narrowed to racial, ethnic, homophobic, transphobic and ableist slurs. Real names
use it too: the whole list refused 13 of 40 ordinary names in a check (Dick, Dickinson, Hooker,
Cummings, Slutsky...), so only usernames, which people choose, get the whole list. Social sign-up
treats a refused generated username like a taken one and falls back to "member" plus four
digits, and a refused display name to "Film fan". It leaves out
words with legitimate film uses ("negro", as in I Am Not Your Negro; "dyke", which LGBTQ people
use about themselves) and phrases like "a chink in the armour" and "Fagin".

### Community rules

- `/rules`, built like `/privacy`: what isn't allowed (harassment and threats, hate speech,
  sexual content involving minors, sexual or violent content meant to shock, spam and scams,
  impersonation, illegal content, sharing someone's private information), how to report and
  block, what happens (content removed, accounts closed), and contact.
- Every way to create an account says "By creating an account, you agree to the Community rules
  and the Privacy policy", linked: the email sign-up form (`app/register.tsx`) and the social
  sign-in buttons (`SocialSignIn`), since social sign-up creates the account with no further
  screen. `setupAccount` records `rulesAccepted: 1`, in a separate write after the account is
  created, so signing up still works while the database rules that accept the field aren't
  published yet (the website deploys on merge; the rules publish waits for the owner).
- Existing accounts without `rulesAccepted` see the rules once, the next time they post a review
  or comment, with **Agree and post**. If recording the agreement is refused because those rules
  aren't published yet, the post still goes ahead (the person agreed), and the sheet isn't shown
  again until the app restarts; the agreement is recorded at the next post after the publish.

### Contact

`SUPPORT_EMAIL` in `src/lib/links.ts`: `jonathanwubrave@gmail.com`, the owner's chosen support
address. It appears as a Contact section on `/privacy` and `/rules`, and a Contact link in
Profile → About. The stores need it before submission (Apple's support URL must lead to contact
details).

### Privacy page

New text for: reports (who sees them, the copied text, how long they're kept), blocks (stored
until you unblock or delete your account), and the community rules agreement.

### Tests

- Rules: blocked people can't request, befriend, comment or like on the blocker's entries;
  report creation checks for each kind (matching text, subject, visibility) and rejects
  mismatches; reports' read, update and delete permissions; editors delete comments;
  `rulesAccepted` accepted; whatever the retention answer needs.
- Unit: the filter (slurs caught, disguised spellings caught, film titles and plot words pass;
  names stricter); the block batch.
- Browser: report a comment, see it as an editor and delete it; block a friend (friendship gone,
  request refused, their comments hidden, Unblock); sign-up agreement; an existing account
  agrees once before commenting.

## Left to the builder

- Exact placement and wording of buttons and sheets, following existing components.
- The icons (a flag for Report needs `npm run fonts`; `person-off` exists for Block).
- Pagination of the Reports list beyond 50 (not needed at this size).
