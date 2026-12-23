# Send a list: decisions and follow-ups

This is the record of building `docs/superpowers/plans/2026-12-23-send-a-list.md` (spec: `docs/superpowers/specs/2026-12-23-send-a-list-design.md`). It lists every decision taken on the owner's behalf during the build, with what it costs if it was wrong, so any of them can be overruled.
- The branch merged to `master` at f1e2a95 on December 23, 2026, after a clean final review and green CI. The website deployed it.
- The website shows "Sending lists is coming soon" until the owner publishes the new Firestore indexes and rules (below).
- Android 1.2.3 waits for the owner.

## Rulings

| # | Decision | Why | Cost if wrong |
| --- | --- | --- | --- |
| P1 | A pick's expiry is checked against 30 days (start) or 90 days (finish) from the server's clock, with slack. The slack was ±1 hour, widened to ±1 day in the final round (M6). | The app can't know the server's clock exactly, and a phone's clock can be off. | A day's slack on a 30- or 90-day clock. |
| P2 | Remove keeps the person out of the link while it's open. (How it's stored was replaced by P10.) | Otherwise a removed person could start again. | None. |
| P3 | A send made from a collection is marked as one by the Send sheet. | One place decides it. | None. |
| P4 | When collections got their own section, the earlier tests' locators moved with them, as strong as before. | Behaviour change, same checks. | None. |
| P5 | A send carries only each film's public details: id, title, poster, date, year, genres, rating and language. Never which of the sender's lists hold it, or their ratings. | Anyone with the link can read the send. | None. |
| P6 | Model choices: Opus for the rules, the picking page, their reviews and the final review. Sonnet elsewhere. | Cost against accuracy. | Cost only. |
| P7 | The branch was pushed after each task (CI only). `master` was updated only after the final review and green CI. The rules publish and Android 1.2.3 wait for the owner. | Fast-forwarding `master` after green CI was pre-approved. | None. |
| P8 | Focused runs: `npm run test:rules`, `npx jest <file> --selectProjects unit`, and `node scripts/run-e2e.js <spec> --trace off --project=chromium` (`SKIP_BUILD=1` reuses a build). | One way to run them. | None. |
| P9 | The index friends read holds up to 150 lists (50 lists and 100 collections), up from 50. | A friends-visible collection past the 50th would have refused every list and library write. | A bigger index document: about 300 KB at worst, under Firestore's 1 MiB. |
| P10 | Who was removed from a link is kept in records only the sender can read, not on the send. | Anyone with the link reads the send. | One extra check per pick write. |
| P11 | Someone who deletes their own pick (only deleting the account does) and starts again takes another of the 50 places. | Rare, and it takes scripting to abuse. The sender can stop the link and send a new one. | Someone determined could fill a link. |
| P12 | "Your sends" are sorted in the app. | A person's sends are few, so no extra index. | None. |
| P13 | A removed person can't read the send at all, so they see "This link isn't available". | The spec says Remove takes them out. | One extra check per signed-in read. |
| P14 | Send links use 10-character codes. Watch together rounds keep 6. | A script could find open 6-character links over 30 days; the spec rules out any way to find a send without its link. | Longer links, shared by copy, QR or share sheet anyway. |
| P15 | A film can be in up to 150 lists, up from 50. | Matches 50 lists and 100 collections. Collections would otherwise lose films without saying. | Bigger library entries. |
| P16 | A block made after someone finished doesn't undo their pick. The sender's app skips picks from people the sender has blocked. | The rules can't check blocks per document in those queries. | Someone who blocks the sender after finishing still names the sender's collection. |
| P17 | Two data functions also take the sender's id. | The rules filter picks by sender. | None. |
| P18 | When saving or finishing is refused while picking, the page re-reads the send. If the link is now closed to you, it says "This link isn't available"; otherwise it shows a message. Finish doesn't ask to confirm when nothing is left. | The spec says a blocked pair sees "This link isn't available", not "coming soon". | One re-read per refused write. |
| P19 | A deleted collection stays deleted. Deleting it leaves a small private note so the app doesn't make it again. | Picks last 90 days, so the app kept remaking it. | One tiny private document per deleted collection. |
| P20 | A collection is known by a random 20-character token, never by the link's code. | The final review found the code leaked through collections that were sent on or shown to friends, which let people without the link open it. | A rules and data change, free before the publish. |
| P21 | Deleting a list stops its open links: nobody new can join, and people already in can finish. The delete confirmation says so. | Otherwise the links had nowhere left to be managed. | The sender can no longer remove people from those links. |
| P22 | The final fix round took the leak (P20), two Important bugs, two must-fix minors, and eight cheap minors. The rest wait (below). | The cheap ones were in the spec and in the same files. | A larger final round. |
| P23 | The final reviewer's open questions were accepted as designed: no limit on how many lists a person sends (as with rounds); the share text names the list to the chat app the sender picks; a signed-out blocked or removed person can still see an open link's preview; many accounts can fill a link (50 places, with Stop, Remove and Block); film details are counted, not checked; the grid finishes on the last decision; Remove doesn't free a place. | Outside the spec, or the spec's own choices. | Each stays as built until changed. |
| P24 | The rules accept only a token for a collection's source and for its deleted-collection note. | Nothing is published yet, so no stored data has another shape, and the server now enforces P20. | None known. |
| P25 | The picker's app chooses the token, so two things are left for later: someone using their own code (not the app) could delete their pick and start again to put extra collections in the sender's lists, or reuse a token they learned on another of the sender's open links. | Both need deliberate scripting and show no one's data. Extra collections can be deleted and stay deleted, and Block stops new ones. The fix, if wanted: a private claim the rules check, one token per pick. | A determined person could clutter a sender's Collections, or replace one of them. |
| P26 | The privacy page's "30 days" and "90 days" become "about 30 days" and "about 90 days" in the declutter's privacy-page pass. | The final round's one-day slack (P1) can make them a day short for a phone with a wrong clock. | Until then, the text can be a day short. |
| P27 | The delete confirmation counts open links from the page; the delete itself reads them again and stops them. | The stopping is what matters, and it happens either way. | Rarely, a confirmation without the open-links sentence. |
| P28 | The spec was brought in line with P20, P21 and the privacy wording (kept and skipped). | Docs only. | None. |

## Before it works on the website: the owner's publish

1. Run the "Publish Firestore rules" workflow for the **indexes first**, and wait until Firebase shows them built.
2. Then publish the rules.
3. Then run the clean-up workflow once as a dry run, to check its queries work on production.

Until then, sending shows "Sending lists is coming soon" and nothing breaks.

**Known issue for old apps (M9):** after the publish, Android 1.2.2 shows collections as plain lists, which count toward its 50-list limit. Deleting one there leaves no deleted-collection note, so a sender's copy can come back. 1.2.3 fixes both.

## Checked on production after the merge

- `verify:deploy` passed every check.
- A link such as `/pick/ABCDEFGHJK` serves the generic card ("Pick films together on eyelevel", "Someone sent you a list of films…"), never a list's details.
- Before the publish, that link says "This link isn't available. It may have been stopped, or it has expired." Sending says "Sending lists is coming soon" (covered by the end-to-end tests; no account was made on the live site).
- The privacy page has the "Sending a list" section, says the sender sees "which films they kept and skipped", and keeps removal notes "up to about four months after it closes".

## Phone test for 1.2.3

Links open in the browser (app links are a later step), so the picking itself is the website's. On the phone:
- **Sending:** Send on a list opens the sheet with the link, Copy link and the QR code.
- **Sent:** each row shows when it was sent. Stop sharing asks first. Remove asks first.
- **Collections:** after a friend finishes, the collection appears under Collections in My Lists. It can be opened, sent on, and deleted, and stays deleted.
- **Deleting a sent list:** the confirmation says its open links stop taking new people.

## Follow-ups

Small points the reviews found and left for later. None blocks the merge.

- **Tests to add:**
  - rules: an empty sender name, a 61-character picker name, an empty `from.listId`, `collection: null`;
  - data: starting on a full or stopped send, someone else stopping a send, a send with no date yet;
  - `pickLink`; the blocked-picker skip (P16); the collector's 10-second wait running out; two devices at once; the collector hook's account-switch wiring (the logic itself is tested);
  - the clean-up's paging past one page; account deletion's re-list and retry;
  - the picking page's "full" and "your 30 days ran out" states; Finish during the last card's fly-off;
  - signing up from the pick page through the sign-in page's register link;
  - the "100 collections, one waiting" test never failed first (it passed before its code existed).
- **Behaviour polish:**
  - any refused send shows "coming soon" after five tries; check the title and source first;
  - Sent counts read "0 finished" while loading or after an error;
  - an empty display name makes sending refuse with "coming soon", and the Send sheet does nothing, silently, when no one is signed in;
  - going through or finishing a pick that's already done isn't stopped in the app (the rules refuse it);
  - a collection named for a picker with an empty name would read "Alex & " (the app never starts a pick without a name), and no test has two long names;
  - a refused finish shows Done for a moment, then resets the cards and Undo; a finish that fails for a passing reason isn't retried on its own (Finish is there); a re-read that fails for another reason shows the full error page; a send cached on the device can look readable for a moment before the server refuses;
  - a refused Start shows the cards for a moment before "This link isn't available";
  - the collector skips a pick after any error until the app restarts;
  - if the deleted-collection listener errors after it was live, a pass could remake a deleted collection;
  - the word filter checks the picker's name where it's stored; the sender's link page and Sent row still show the name as typed;
  - the 100-collection limit can be passed by a few if several arrive at once;
  - the clean-up's dry run counts a send that is both expired and stopped twice.
- **Code tidying:**
  - `src/lib/sends.ts` imports the default genres from a React context file;
  - `removePick` uses a refused batch to decide what to write;
  - `pickLink` repeats `roundLink`'s fallback address;
  - the Sent section imports from the status component, with one listener per row;
  - the view switch hard-codes Discover's test ids; the send error text exists twice; Discover's film view is duplicated;
  - every grid tile re-renders on each decision (up to 200 in the app);
  - the poster strip's label sits on a plain view (screen readers may skip it);
  - `lists.tsx` imports are out of order.
- **After the publish:** check the clean-up's query on stopped sends, and that production accepts the rules' checks as the emulator does.
- **Found and fixed later in the build:** kept and skipped ids are de-duplicated when a collection is made; a collector pass stops when the account changes (:103); a collection made again can be deleted again (I1); the privacy text's removal-note period (:123); deletes of picks the clean-up already removed are retried by account deletion.
- **For the declutter:** someone with only collections sees "No lists yet" above the Collections section.
- **A test that failed once:** in one local run, a send test's setup timed out on a blank My Lists page. It passed on five repeats, in a second full run, and has never failed in CI. If it comes back, capture the browser console.
