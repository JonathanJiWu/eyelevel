# Send a list: pick through it, both get a collection

Design, 2026-12-23. The owner's request:
> "Add feature pushing watchlists for your friend to swipe through, in cards or scrolling modes. And both receive a collection in their lists after it's done, and the lists can be sent out as a collection again to anyone else."

Offered friends-only sending or sending to anyone with a link, the owner chose: "Anyone with a link, go".

## Intent

Narrowing a list down together without both people being online at once. Swipe together already does live group swiping: 10 popular films, everyone at the same time, gone after a day. This is the slow, list-based way:
- You send a list you care about.
- The other person goes through it when they have time.
- You both end up with the shortlist, a collection.
- A collection can be passed on to someone else to narrow further.

## What the owner decided

- **Who can receive:** anyone with the link, not only friends.
- **Going through it:** swipe cards or a scrolling grid.
- **When it's done:** both the sender and the person who went through it get a collection in their lists.
- **Sending on:** a collection can be sent on again, the same way, to anyone.

## The experience

### Sending

- Every list (the Watchlist, a list you made) and every collection gets a **Send** button.
- Sending makes a link, `https://<site>/pick/<code>`. It's shared with the panel Swipe together uses: share sheet, Copy link, QR code and NFC.
- **What goes with the link:**
  - the list's name;
  - your display name;
  - an optional note (my call: up to 140 characters, checked by the word filter like other text);
  - the films as they are now.

  It's a snapshot, so later changes to your list don't change what you sent.
- **Size:** up to 200 films (my call). A longer list sends its first 200 in the order the list page shows them, and the Send sheet says so.
- **Your sends** show on the list's page or collection's page, under "Sent": when you sent it, who has started and who has finished, and **Stop sharing**.
  - **Stopping closes the link to new people at once** (my call). Anyone who already started can still finish and keep their collection.
  - **Remove** next to a person takes them out: they lose access, and no collection is made with them.
- **Expiry:** a send is open to new people for 30 days (my call). Each person who starts has 30 days from starting to finish. Collections already made stay.

### Opening the link

- Anyone can open it, signed in or not.
  - They see "Alex sent you *Watchlist* · 34 films", the note, and the first few posters.
  - Signed-out visitors get a preview to share and a sign-in prompt.
- **To go through it, they sign in or create an account** (my call: an account is how they receive the collection).
  - After signing in they land back on the same link.
  - Swipe together's guest mode is not offered here.
- **Unavailable link:** if either of them has blocked the other, or the link is closed to new people (stopped, expired or full) and they hadn't started, it says "This link isn't available" and nothing more. Someone who already started still gets in.
- **Link preview in chat apps:** the same generic card Swipe together links get (my call). A card naming the list and its sender would hand those details to the chat service's servers and caches, and would need a new server step. That's a possible follow-up, not this project.
- **The sender's own link:** opening it shows the send's status instead: who went through it, and their collections.
- **No app links yet:** the app has no verified app links today, so a link opens the website. That works on phones too: the website has the same cards. Opening such links in the app is a follow-up, not this project.

### Going through it

- **Cards:** the same deck as Discover. Right keeps, left skips, tap opens the film, plus the Trailer button and undo.
- **Scrolling:** a grid of posters, each with **Keep** and **Skip**. The cards/grid switch is Discover's.
- **Progress:** a counter shows "12 of 34". Progress is saved, so they can stop and come back, on another device too, and the link opens where they left off.
- **Finishing:**
  - **Finish** works at any time. Films they didn't reach aren't kept.
  - Once every film is decided, it finishes on its own and shows what they kept.
  - Finishing is final for that person and that link (my call). To change their mind they edit the collection, which is an ordinary list.
- **Films already in their own lists or diary** still appear (my call). The card can say "In your lists" or "Watched", but they're still decided like the others.

### The collection

- Finishing makes a collection named "**Alex & Sam**". It holds the films Sam kept, which are the films both of them want.
- **Where it lands:**
  - Sam's appears in Sam's Lists tab, under a new **Collections** section, at once.
  - Alex's appears in Alex's Collections the next time Alex opens eyelevel, or right away if it's open.
  - Each person's app saves their own copy, because nobody can write into another person's lists.
  - **The sender's copy is guaranteed** (my call). A finished pick is kept for 90 days after finishing, even if the send was stopped or has expired, so Alex's copy still arrives if Alex opens eyelevel weeks later. If Sam deletes their account first, it doesn't arrive.
- **What it shows:** who it's with, when it was made, and where it came from ("from Alex's *Watchlist*").
- **It behaves like a list.** It can be renamed, have films added or removed, be deleted, or be saved from as usual.
  - It starts **private** (my call), and can be made visible to friends like any list.
  - The two copies are independent after that: editing yours doesn't change theirs.
- **More than one person per link.** Each person who goes through the same link makes their own collection with the sender, so Alex can have "Alex & Sam" and "Alex & Jo".
- **Keeping nothing** makes no collection. The sender sees "Sam went through it and kept nothing".
- **Your copy has a "Remove"** like any list. The other person's copy isn't affected.

### Sending a collection on

A collection has the same **Send** button. If Sam sends "Alex & Sam" to Jo:
- Jo picks from those films.
- Sam and Jo get "**Sam & Jo**", the films all three of them want.
- Alex isn't part of that send and sees nothing of it. What Jo sees is what Sam chose to send: the collection's name and its films.

## Rules and limits (my calls unless marked)

- **Who can take part:**
  - Sending and going through a link need a signed-in account with a confirmed email (or Google sign-in), like every other write.
  - Anonymous guests can't send or pick.
- **Links:**
  - A link's code is like a Swipe together code.
  - Sends can be opened only by their code. They can never be listed or searched.
- **Caps:**
  - 200 films per send;
  - 50 people per send (after that the link says it's full);
  - a 140-character note;
  - 30 days open to new people;
  - 30 days from starting to finish;
  - finished picks kept 90 days for the sender's copy;
  - collections have their own limit of 100, separate from the 50-list limit. Past it, a new collection waits with "Remove a collection to add this one".
- **Blocking:** a block either way stops the link working for that pair, both for opening and for picking.
- **Reporting:** the send page has **Report**, which reports the sender's profile through the existing report flow.

## Goals, non-goals, anti-goals

- **Goals:**
  - send any list or collection by link;
  - go through it as cards or a grid, at your own pace, across devices;
  - both people get a collection;
  - collections send on the same way;
  - it works on the website and in the app.
- **Non-goals:**
  - phone notifications (the app has none);
  - live group swiping (that's Swipe together);
  - editing a send after it's sent (send a new one);
  - keeping a collection in sync with the list it came from;
  - opening links in the app (verified app links).
- **Anti-goals:**
  - anything that shows a list beyond the people its owner chose to share the link with;
  - anything that writes into another person's lists;
  - any way to find a send without its link;
  - a guest who goes through a list and is then told they can't keep the result.

## Constraints from the codebase

- **Where lists live:** lists are named lists in each user's own data (`users/{uid}/watchlists`), with a film's lists recorded on the film's library entry (`users/{uid}/library`).
  - Only the owner can read or write them. Friends read just the derived shared index.
  - So a collection must live in each owner's lists, written by that owner's app.
- **No server writes on users' behalf** (no Cloud Functions; the API routes write nothing). The sender's collection is created by the sender's app when it sees a finished pick on one of their sends, so it must be safe to do twice.
- **Rules:**
  - The Firestore rules hold the fixed list of list fields, so collections and sends need a rules change.
  - Publishing rules waits for the owner's approval, and the website deploys at merge before that.
  - Until the new rules are live, Send must explain itself ("Sending lists is coming soon") rather than fail, as rounds do with their "rounds off" state.
- **Account deletion** (`src/data/account.ts`) deletes every collection by name. It must also delete the person's sends (their links stop working) and their picks. The nightly clean-up deletes expired sends and their picks.
- **The privacy page** promises "private lists are visible only to you". It must say what sending shares (see Privacy).
- **Films:** the card deck takes the film details Swipe together uses. A list's films carry title, poster, year, genres and rating, but not runtime or overview. The send carries what lists have, and the cards show that; tapping opens the film's page.
- **Android:** 1.2.2 is out as a pre-release, so this reaches the app in its next version. The website gets it at merge.

## Approaches

1. **Friends only, with a "Sent to you" inbox on the Friends tab.** It uses friendships and blocks as they are, but reaches only friends. *Not chosen: the owner chose links.*
2. **A link to a snapshot.**
   - The send stores its films and can be read by anyone with the code.
   - Each person who opens it records their own picks under it.
   - Each side's app writes its own collection.

   *Chosen.* It's the only way a list can reach someone outside your friends without opening up your lists themselves.
3. **A live session, like Swipe together.** *Not chosen:* the point is not being online together, and rounds are built for 10 films and one day.

Within approach 2, two further choices:
- **The send is a snapshot,** not a live view of the list. A live view would need your lists readable by anyone with a link, against the privacy promise.
- **A collection is a list marked as a collection,** in the existing lists. *My call.* It reuses list pages, Save to lists and friends' visibility, rather than adding a separate store with its own pages.

## Data sketch (the builder may refine it)

- **`sends/{code}`** holds:
  - `createdBy`, `senderName`, `title`, `note`;
  - `films[]` (id, title, posterPath, year, genre ids, voteAverage) and `filmCount`;
  - `from` (`{ kind: "list" | "collection", id }`);
  - `createdAt` and `expiresAt` (open to new people until then);
  - `stoppedAt`. Stop sharing sets it; it's a flag, not a delete, so people already in can finish and the sender's copies can still be made.

  Anyone may get it by code, including signed out, for the preview. No one may list sends. Only the sender may create it or stop it.
- **`sends/{code}/pickers/{uid}`** holds `name`, the decisions so far (kept and skipped film ids), `done`, `finishedAt`, `updatedAt`, `expiresAt`, and a random 20-character `token` set at the start and never changed (ruling P20, final review).
  - `expiresAt` is 30 days from starting, or 90 days from `finishedAt` once done.
  - Starting (creating your picker document) needs the send open: not stopped, not expired, not full, and no block either way.
  - Continuing (updating your own) needs only that you haven't finished and your own `expiresAt` hasn't passed.
  - The sender reads all pickers of their sends, whatever the send's state, and may delete one ("Remove").
- **Clean-up:** the nightly clean-up deletes pickers past their `expiresAt`, then sends that are closed and have no pickers left. The existing job's account can only read and delete, which is all this needs.
- **Collection marker:** the list document gains a collection marker. It records who it's with (names), where it came from (the send's title and the sender's name), and a source key so a collection is never created twice. The source key is the pick's `token`, which is also the collection's id in both people's lists; it never contains the send code (ruling P20, final review: the code leaked through collections sent on or shown to friends).

## Privacy

The privacy page gains a "Sending a list" section:
- Anyone with the link can see the list's name, your name, your note and the films, until you stop sharing or 30 days pass. People who already started keep access until they finish, up to 30 days, unless you remove them.
- When someone goes through it, you see their name and which films they kept and skipped, and they see yours.
- Each of you keeps your own collection in your own lists.
- A finished pick is kept for 90 days, so your copy of the collection can reach you. Then it's deleted.
- Links shared in chat apps show a generic eyelevel card, not your list's details.

The page should also say what deleting your account does to your sends and picks.

## Review Focus candidates

- The sender opening their own link.
- A list longer than 200 films.
- Picking on two devices, or reopening halfway through.
- The source list being deleted after sending. Its open links stop taking new people, and anyone already in can finish; the delete confirmation says so (ruling P21, final review: otherwise the links had nowhere left to be managed).
- The website deployed before the rules are published.
- The sender stopping sharing while someone is part-way through: they can still finish, and a newcomer can't start.
- The sender removing someone part-way through: that person loses access.
- A sender who opens eyelevel weeks after someone finished: their copy still arrives, within 90 days.
- An account without a confirmed email.
- A blocked pair.
- The 51st person to open a link.
- The sender's collection count at its limit.

## Left to the builder

- Routes and component structure.
- Field names.
- How the sender's app notices finished picks: listening to its live sends while open, and checking on start.
- The code format, within Swipe together's style.
- What the cards and grid show.
- Copy for empty states, in the app's voice. The fixed copy is "Send", "Stop sharing", "Keep", "Skip", "Finish", "Collections" and "<Name> & <Name>".
- The test layout, following the existing rules, unit and end-to-end tests.
