# Report, block, filter and community rules: decisions and follow-ups

The record of building `docs/superpowers/plans/2026-12-21-report-block-filter.md` (spec: `docs/superpowers/specs/2026-12-21-report-block-filter-design.md`). Every decision taken on the owner's behalf during the build is listed here, with what it costs if it was wrong, so any of them can be overruled. The spec and plan were updated to match each ruling.

## Rulings

| # | Decision | Why | Cost if wrong |
| --- | --- | --- | --- |
| R1 | The test for reporting a comment that's deleted meanwhile opens the report sheet before the comment is deleted. | Comments update live, so the Report button would vanish first. | One test rewritten. |
| R2 | The filter tests include "what is this film about". | The slur list contains "abo", so the test guards against matching inside "about". | One assertion. |
| R3 | `SUPPORT_EMAIL` is jonathanwubrave@gmail.com. | The owner gave the address mid-build. | None. |
| R4 | The branch was pushed after each task (CI only). `master` is updated only after the final review and green CI. The rules publish then waits for the owner's approval. | Fast-forwarding `master` after green CI was pre-approved. | A short window in which the website shows the report and block screens before production rules accept them. |
| R5 | Model choices: Opus for the rules, data-layer and big UI tasks and for the final review, Sonnet elsewhere. Task 10's review was raised to Opus for risk. | Cost against accuracy. | Cost only. |
| R6 | Focused rules tests run through `firebase emulators:exec … "jest -t '<name>'"`. | `npm run test:rules -- -t` passes the flag to firebase-tools instead. | None. |
| R7 | Display names, bios and swipe guest names use the "talk" list (slurs only). Usernames keep the whole list. If a generated username is refused, social sign-up uses "member" plus 4 digits, and a refused display name becomes "Film fan". | The whole list refused 13 of 40 real names (Dick Smith, Dickinson, Hooker, Cummings…), which stopped those people signing up. | Mild profanity is possible in display names and bios. Slurs are still blocked, and reporting covers the rest. |
| R8 | A block can be created only in a write that also ends the friendship and removes friend requests both ways. | Otherwise a block written straight to the database would leave the two friends. The blocked person then couldn't take back their likes, so deleting their account would fail every time. | 3 lookups per block. |
| R9 | Deleting a report that's already gone is a harmless no-op. | Account deletion would otherwise fail if the nightly clean-up removed one of your reports at the same moment. | Anyone can "delete" a nonexistent report id, which has no effect. |
| R10 | When a report is refused, the sheet says "We couldn't send this: it may have been changed or deleted." | The rules also refuse edited content, private entries and ended friendships, so "deleted" alone would mislead. | One string. |
| R11 | The sign-up form checks names before creating the account. Set-up falls back instead of getting stuck, and a failed filter load is retried. | Accounts could never finish setting up. People who registered on the old website could also be stuck after confirming their email. | A little code in sign-up. |
| R12 | Set-up keeps an allowed username when only the display name is refused, and the notice says exactly what changed. | R11 as first built threw away valid usernames. | A few lines in set-up. |
| R13 | The report note limit and the ordered reasons are exported from one place, `types.ts`. | One source of truth. | Two extra files touched. |
| R14 | The editors' Reports test reads the count first and checks that it rises by one. | Earlier tests leave open reports in the shared test database. | None. |
| R15 | "Agreed to the rules" is saved as a separate step. If production refuses that step, the post still goes ahead. | The website deploys at merge, but the new rules wait for the owner. The old rules refuse the new field, so without this every sign-up and post would break in between. | During the window, agreements aren't stored. They're recorded at the next post after the publish. |
| R16 | Before a first review, the rules prompt shows inside "Log a film" instead of as a second popup. | iPhones can't show a popup on top of another popup, so Save would hang. | A little more code in the log sheet. This is untested on iPhone, because there's no iOS build yet. |
| R17 | A social sign-up whose name the filter changed gets the same "here's what changed" notice. | People should know why they're "Film fan", and the docs said so. | One notice. |
| R18 | Fagan, Fager…, Fagund…, fagioli and "flame retardant" are let through. Whole-word "kike" and "abo" stay refused. | Real surnames were refused. "kike" and "abo" are slurs, and letting them through would allow the slurs everywhere. | A Spanish "Kike" has to write Enrique, and German "Abo" has to be written out. Overrule if you prefer. |
| R19 | The final fix round also took in cheap store-readiness items. These were a Community rules link in Profile → About, `/rules` in the deploy check, the sign-up line right under "Create account", and the username hint warning about refused names. | Each is small and visible to users or to app-store reviewers. | A slightly larger final round. |

### Accepted or parked at the final review

- **M3 residual.** If the second comment clean-up fails after the block was written, the toast says the block failed. Accepted: the window is under a second and retrying is harmless.
- **M5 and M7.** The block list and editors' row recovering after the publish, and unblock errors shown inside the sheet, have no committed test. They were checked with a one-off test the reviewer read. Accepted, because the test setup can't swap rules without breaking parallel tests.
- **Deferred, small:**
  - `docs/DEVELOPMENT.md` says "so they can't read it", which should be "so the person blocked can't read it".
  - The same file says a taken username becomes "member####". It actually becomes the name plus 4 digits.
  - The unblock error sits below the rows, so with 10 or more blocked people it can be off-screen.
  - The username notice isn't cleared on sign-out, so a second account in the same tab could see the first account's notice.

## Deferred minors

None of these was judged necessary before merge by the final review. They're follow-up material.

### Already fixed later in the build

- T1 (a): a failed filter load was cached forever. Fixed by R11.
- T3 and T12 (a): "nobody can tell they're blocked" overstated it. Reworded.
- T5 (g): the report constants were private. Fixed by R13.
- T6 (a): like counts included blocked people. Fixed.
- T10 (d): the sign-up line was far from "Create account". Fixed.
- T10 (i): `/rules` was only reachable via `/privacy`. Fixed with an About link.
- T12 (b): "one batch" included the comment deletion. Fixed.
- T12 (d): the deploy check didn't cover `/rules`. Fixed.
- REG (b): the "@x is available" hint showed for a name the filter refuses. Fixed.

### Word filter and sign-up

- T1 (b): no test for each slur word. Add one when upgrading obscenity.
- T1 (c): the Jest dynamic-import plugin drops default-interop. Comment only.
- T1 (d): the speed test relies on a warm matcher. Comment it.
- T2: no tests for refusals in `updateList`, `createRound` and `setupAccount`. Each is a one-line guard.
- REG (a): two e2e assertions match text page-wide instead of on the field.
- REG (c): the guard test imports `@expo/metro` without declaring it.
- REG (d): the guard test uses fixed main fields rather than Expo's per-platform ones.
- REG (e): Jest sometimes says "worker failed to exit gracefully". This predates the build.
- REG (f): the notice wording lives in the data module.
- REG (g): the taken-username fallback is tested only at the wording level.
- REG (h): a word-list change mid-sign-up now rethrows. Effectively unreachable.
- REG (i): a refused username's replacement is derived from the refused text. Only an allowed remainder survives.

### Rules and data

- T4 (a): untested backup clauses in the report rules.
- T4 (b): the "can read the comment" check repeats the comment read rule.
- T4 (c): R9 lets a delete reveal that a known report id doesn't exist. Harmless, because ids are random.
- T4 (d): emulator IPv6 warnings. Environment only.
- T4 (e): reporters can read who handled their report. The app doesn't show it.
- T5 (a): a misnamed test.
- T5 (b): a weak note assertion.
- T5 (c): a weak rejection assertion.
- T5 (d): untested directly: blocking someone who sent you a request, `markReportHandled` and `subscribeBlocked`.
- T5 (e): truly simultaneous double taps on Block. The UI guards against this.
- T5 (f): a third copy of the batch-delete loop.
- T5 (h): the first failing test run was a missing module.
- T11 (a): the missing-index handling is copied from the beacons clean-up.
- T11 (b): a long header comment line.
- T11 (c): the dry-run count is capped at one page.
- T11 (d): no test across several pages or at exactly 90 days.

### Screens

- T6 (b): a failure loading the block list says "We couldn't load your friends."
- T6 (c): the context's behaviour before the publish has no unit test.
- T6 (d): import order.
- T7 (a): Cancel stays enabled while a report is sending.
- T7 (b): the Block spinner shows behind its confirmation.
- T7 (c): after "Block them too" on a friend's review, their log page shows "can't see this". Leaving the page would be nicer.
- T7 (d): two e2e gaps: "Block them too" on a review, and reporting a person after blocking.
- T7 (e): the block explanation text lives in a hook file.
- T8 (a): the unblock toast can say "…" before a profile loads.
- T8 (b): the Blocked people row has no accessibility hint.
- T8 (c): import order.
- T8 (d): no e2e for a failed unblock or a deleted account.
- T8 (e): a one-frame flicker.
- T9 (a): the count pattern doesn't match "50+".
- T9 (b): one e2e check could pass trivially.
- T9 (c): "Delete comment" has no confirmation. Product call, editors only.
- T9 (d): no spinner on "Mark handled".
- T9 (e): a hook can wait forever without Firebase.
- T9 (f): `profile.tsx` keeps growing.
- T10 (a): an account still loading may be asked to agree twice. Harmless.
- T10 (b): overlapping agreement prompts. Unreachable.
- T10 (c): the agreement sheet shows rule names, not details.
- T10 (e): page helpers are duplicated between `/rules` and `/privacy`.
- T10 (f): the email link does nothing visible on a phone with no mail app. Make the address selectable.
- T10 (g): a multi-project warning in one emulator test.
- T10 (h): imported reviews skip the agreement. Explicit non-goal.
- T12 (c): `DEVELOPMENT.md`'s Testing section doesn't list the new tests.

## After merge

- Approve the "Publish Firestore rules" run soon after `master` is updated. Check that the three new indexes show "Enabled" in the Firebase console before relying on Block.
- After the publish, block a friend who has commented on your logs and check that their comments are gone.
- Ship the Android update soon after the publish. Old versions can't remove your reports and blocks when an account is deleted.
- Before releasing, check the APK size figure in `release-notes/1.2.1.md`.
- On the first iPhone build, check that an account from before the rules can post its first review (R16).
