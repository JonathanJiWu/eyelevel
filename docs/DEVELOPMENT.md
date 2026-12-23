# Developing eyelevel

eyelevel is a React Native app built with Expo Router. The same code runs as a website and as iOS and Android apps. Accounts and data live in Firebase; movie data comes from TMDB through the app's own server, so the TMDB key never reaches a browser.

This guide covers how eyelevel is built, running it on your computer, the scripts and the tests. For what the app does, see [FEATURES.md](FEATURES.md); for putting it online, [DEPLOYMENT.md](../DEPLOYMENT.md).

## Tech stack

| Layer | Technology |
| --- | --- |
| App | Expo SDK 58, Expo Router (pre-rendered pages + API routes), React 19, React Native 0.88, React Native Web |
| Accounts and data | Firebase Authentication, Cloud Firestore (access rules in `firestore.rules`) |
| Movie data | TMDB API, called only from the app's server (`/api` routes) |
| Hosting | Vercel (`vercel.json`, `api/index.js`) or any Node or Docker host (`server/index.js`, `Dockerfile`) |
| Native builds | EAS Build (`eas.json`); native projects are generated from `app.json` |
| Tests | Jest, `@firebase/rules-unit-testing` with the Firestore emulator, Playwright |

## How it works

```
Browser or native app
  ├─ Firebase Auth ........... sign-in, sessions, password reset
  ├─ Cloud Firestore ......... profiles, reports and blocks, streaming services, lists, saved movies, diaries and comments, friends' activity, friendships, Editor's Choice, the Discover programme, Swipe together rounds, sent lists and their picks, People nearby beacons (checked by firestore.rules)
  └─ /api/* (the app server) . movie data: caching, retries, rate limiting, clean JSON
                                 └─ TMDB API (the key stays on the server)
```

Server routes (all cached and rate limited, and none of them writes anything):

| Route | Returns |
| --- | --- |
| `GET /api/movies/discover` | Browse with filters, using the same parameters as the page URL (`people=525-director`, `exclude=878`, `keywords`, `companies`, `language=en,ja,zh`, `country=JP,KR`, `decades=1970s,1990s`, `certification=G,R`, `runtime=short,long`, `yearFrom`, `ratingMax`, `votesMax`, `providers=8,337` with `watchRegion=US`…); paged, or by cursor when a filter needs per-film details or several TMDB queries are merged in order |
| `GET /api/movies/search?q=` | Text search, with the same filters |
| `GET /api/movie/:id` | Full details, credits, themes, studios, trailer and recommendations |
| `GET /api/movie/:id/trailers` | The film's YouTube trailers, best first (at most 8): TMDB's videos ranked, then, only when TMDB has none and `YOUTUBE_API_KEY` is set, a YouTube search. Cached for a week when found, a day when none, and not at all when the YouTube search failed |
| `GET /api/people/search?q=` / `keywords/search` / `companies/search` | Name lookups for the *who made it*, theme and studio filters |
| `GET /api/labels?people=&keywords=&companies=` | Names for ids in a shared link |
| `GET /api/lenses` | The built-in lenses and suggested themes and studios |
| `GET /api/movies/facts?ids=` | For Watch together: up to 50 films' summaries and details (every genre, score and votes, popularity, length, age rating, language, countries, themes, studios). Films not cached yet count against a per-visitor budget |
| `GET /api/movies/recommendations?ids=` | For Watch together: the films TMDB recommends for up to 20 seed films, merged and ranked (films more seeds point to, and higher up, first), each with the seeds that led to it |
| `GET /api/people/:id/films?role=director` | The ids of a person's films in one role, for the *who made it* filter in Watch together |
| `GET /api/watch/availability?region=US&ids=` | Where up to 50 movies stream, are free, rent or sell in one country |
| `GET /api/watch/providers?region=US` / `watch/regions` | The streaming services in a country, and the countries with where-to-watch data |
| `GET /api/genres` / `languages` / `countries` / `health` | Reference data and a health check |
| `POST /api/import/match` | Finds up to 50 imported films in TMDB, by IMDb id or by title and year, for the importer. Film lookups have their own per-visitor budget, sized for a large history |

Project layout:

- `app/`: screens (one file per route); `app/api/`: server routes
- `src/context/`: app state for auth, watchlists, the diary, friends, theme, toasts and dialogs
- `src/data/`: the Firestore data model (`types.ts`), atomic writes, the diary and friends' activity, imports, migration of old accounts
- `src/server/`: TMDB client, search and filtering, rate limiting, HTTP helpers (server only)
- `src/lib/`: the Watch together engine (`together.ts`), Swipe together's round logic (`swipe.ts`), filters, search ranking, comparisons, ratings, the diary and activity feed, the Letterboxd and IMDb parsers, validation, sign-in providers, page titles and link previews (`pageMetadata.ts`), API client
- `src/hooks/`: data hooks, including Watch together's batched film lookups (`useTogether.ts`)
- `modules/nfc-share/`: native code for tapping phones to join a round (Android, an Expo local module)
- `server/`: the Node server and the Content-Security-Policy builder; `api/index.js`: the Vercel function
- `firestore.rules`, `firestore.indexes.json`: database access rules and indexes
- `e2e/`, `tests/`: end-to-end, unit, API and security-rules tests

**Editor's Choice.** An editor works on drafts in `editorsChoiceDrafts/{slug}`, which only editors can read. Publishing copies the draft to `editorsChoice/{slug}`, which anyone can read, signed in or not, in the same batch write. Editors are the accounts listed in `editors/{uid}`. No client can write that collection; the site owner adds documents to it in the Firebase console. The built-in lists are code, in `src/editorial/` (`chronologies.ts` and `collections.ts`, in shelf order in `builtIn.ts`), with each film checked against TMDB. Everyone sees them after the published lists. On the desk an editor can turn one into a draft; publishing it, under the same slug, replaces the built-in version.

**Discover programme.** The top of Discover works the same way, with one document: the draft in `programmeDrafts/discover` (editors only) and the published copy in `programme/discover` (anyone). It holds the heading, the lenses (each a title, a line under it and Discover URL filters, with TMDB ids for themes and studios), the featured Editor's Choice lists and the built-in lists left off the shelf. Without a published programme, Discover shows the built-in heading and the lenses from `/api/lenses` (`src/server/lenses.ts`, resolved against TMDB); a new programme starts as a copy of them. The app cleans the document when it writes it and again when it reads it (`src/lib/programme.ts`), and Discover only shows lenses with a title and filters of their own. If the database is slow, Discover shows the built-in programme after a few seconds and switches when the published one arrives.

**Privacy by design.** Friends never read each other's private data. Each user's app keeps one friends-readable *shared index* document that holds only what that user chose to share, and the security rules let friends read that document and nothing else.

**Watch together.** The Together tab matches the group on the device (`src/lib/together.ts`), with everyone's films as friends see them: your lists marked *Friends*, and each friend's shared index, which the app already keeps in sync for the Friends tab. So everyone in a group sees the same matches. It writes nothing. A shared index keeps only each film's title, poster, year, first three genres, friends-visible lists, and (if shared) whether they watched it and their rating. So filters that need more look the films up through the server in batches of 50: `/api/movies/facts` for genres, scores, length and the rest, `/api/watch/availability` for streaming, and `/api/people/:id/films` for who made them. Answers are kept for half an hour in the app and for hours on the server. A film whose answer hasn't arrived is counted as *checking*, never guessed. Ordering by score or popularity waits for every film's numbers, so cards don't reshuffle as they arrive. Suggestions come from `/api/movies/recommendations`. Its seeds are the films more of the group want, then films two or more of you loved (4★ or more on average), then each person's own wants in turn, so everyone counts. They are fixed while the group stays the same, so saving a suggestion leaves the rest in place.

**Swipe together.** A round is one document, `swipes/{code}`, where the code is six characters from an alphabet without 0, O, 1, I or L (`src/lib/swipe.ts`). It holds the ten films as the cards show them (id, title, poster, year, length, score, up to three genres and a summary of up to 280 characters), their ids again as `filmIds`, the Discover filters they came from (`query`) and the films earlier rounds in the chain showed (`seen`, so *ten more* doesn't repeat them), the round's number with `prev` and `next` codes, and `expiresAt`, a day after it starts. Anyone can get a round whose code they know, signed in or not, but no one can list them. Each person in it has a document in `swipes/{code}/swipers/{uid}`: a first name, a colour, `likes` and `passes` (only the round's films) and whether it's a member's account. Anyone signed in can read those, and each person writes only their own, until the round closes. A person can leave (delete their own), and whoever started the round can take anyone out, so someone who left without finishing doesn't hold up everyone's matches. People without an account join with Firebase's anonymous sign-in (`startGuest` in `src/context/AuthContext.tsx`); the rules' `signedIn()` doesn't count those sign-ins, so guests can't touch anything outside rounds. Matching happens on each device as the swipes arrive (`roundResult`). *Ten more* (`startNextRound` in `src/data/swipes.ts`) starts the next round and then sets `next` on this one, which the rules allow once, only to someone in the round and only to a round that exists; anyone who loses that race joins the round that won. A job every night (`.github/workflows/rounds-cleanup.yml`, which runs `scripts/cleanup-rounds.js`) deletes the rounds that have closed, each with everyone's swipes, in one write per round, and then sent lists (`cleanupSends`): picks past their `expiresAt` (a collection-group query on `pickers`), then sends that are closed (past `expiresAt`, or `stoppedAt` set) with no pickers left, each after its `removed` documents, since a code could later be used again and a leftover removed document would keep someone out of the new send. Account deletion (`deleteUserData`) does the same for the user's own sends, their picks in others' sends (the collection-group query `pickers` where `uid == me`) and their `dismissed` documents; if the clean-up deleted something between listing and deleting (the rules refuse deleting what's already gone), it lists again and retries once. It signs in to Google without a stored key, as a service account that can read and delete documents but not create or change them, through a workload identity pool of its own, so it can't act as the rules publisher. (Firestore's own TTL deletion would do this, but it needs a project with billing.) Rules stop after 1,000 expressions per write, and checking a round's ten films uses a good share of that, so the film checks are lean, the app tidies films when it reads them (`toRoundFilm`), and a rules test checks the fullest possible round still fits with about 300 expressions to spare.

**Send a list.** A send is one document, `sends/{code}` (`src/data/sends.ts`, rules in `firestore.rules`). The code is ten characters from Swipe together's alphabet (`newSendCode`), so a link open for a month can't be guessed. It holds a snapshot: `createdBy`, `senderName`, `title`, `note`, up to 200 `films` (the list's snapshots) with their ids again as `filmIds`, `filmCount`, `from` (the list or collection it was made from), `createdAt`, `expiresAt` (30 days), `stoppedAt` (*Stop sharing* sets it once; it's a flag, not a delete) and `pickerCount`. Anyone with the code can get it while it's open (`stoppedAt` null and `expiresAt` ahead), signed in or not; once it's closed only its sender and people who had started. Only its sender can list sends (`createdBy == me`). Each person going through it writes `sends/{code}/pickers/{uid}`: `uid`, `sendCode`, `sendOwner`, `name`, `kept`, `skipped`, `done`, `startedAt`, `finishedAt`, `updatedAt` and `expiresAt` (30 days from starting, or 90 from finishing). Starting is one batch with the send's `pickerCount` + 1, which the rules check for room (50), openness and blocks. The sender reads and deletes picks by `sendOwner`, fixed when the person started, not by who holds the code now, so a code used again can't hand old picks to a new sender. *Remove* is one batch: `sends/{code}/removed/{uid}` (`sendOwner`, `removedAt`, kept off the send, which anyone with the link can read) and deleting their pick; a removed person can't read, start or continue. Every send write maps `permission-denied` to `SendsOffError`, so before the rules are published the UI says "Sending lists is coming soon". Link previews are the generic card (`PICK_METADATA`), never a send's details.

**Collections.** A collection is an ordinary list (`users/{uid}/watchlists/{id}`) with a `collection` marker: `with` (names), `fromTitle`, `fromName` and `source` (`<code>_<picker uid>`), which is also its id, so creating it twice is a no-op. Nobody can write into another person's lists, so each side's app makes its own: the picker's on finishing (`usePick`), the sender's by `useCollectSends`, which listens to the finished picks on the sender's sends (the collection-group query `pickers` where `sendOwner == me` and `done == true`) and makes any that is missing. Deleting a collection writes `users/{uid}/dismissed/{source}` (`dismissedAt`), so it isn't made again while the pick lasts. Collections have their own limit of 100 (the 50-list limit counts plain lists only) and start private.

**Rules and indexes for sends.** `firestore.indexes.json` has the collection-group index on `pickers` (`sendOwner` + `done`, for the sender's finished picks), and field overrides on `pickers.uid` (the collection-group query for a person's own picks, deleted with their account) and `pickers.expiresAt` (the clean-up's collection-group query). A collection-group rule, `match /{path=**}/pickers/{pickerId}`, lets a person list their own picks and a sender their finished ones. The queries must ask for what the rules check (`sendOwner == me`, `uid == me`). Until the indexes are built those queries fail with `failed-precondition`: the app and the clean-up treat that as nothing yet.

**Tapping phones (NFC).** In the Android app, while a round's invite is on screen, the phone answers like a read-only NFC Forum Type 4 tag holding one NDEF record with the round's link, so a phone that reads tags (any recent Android phone or iPhone) opens the link in its browser. That's NFC host card emulation: `NdefTagService` (a `HostApduService` declared in the module's `AndroidManifest.xml`) is registered for the NDEF tag application's AID, `D2760000850101`, in the *other* category, and answers the reader's commands with `Type4Tag` (select the application, read the capability container, read the NDEF file in pieces; nothing can be written). It shares only between `start` and `stop` (`modules/nfc-share/index.ts`, used by `src/components/swipe/NfcInvite.tsx`) and says there's no tag otherwise; while the app is in front it's the preferred service, so another app acting as a tag doesn't get the taps. `Type4Tag` and `NdefUri` are plain Kotlin, tested on the JVM (`Type4TagTest`, run by the Android workflow with `./gradlew :nfc-share:test`). iPhones can read tags but can't act as one, and websites can't reach NFC except in Chrome on Android, where Web NFC writes the link to a sticker or card instead (`WriteTag`, tested end to end with a stand-in for Web NFC).

**Link previews.** Chat apps show a link with the page's title and description, or its Open Graph tags, which they read from the HTML the server sends without running the app. Every page has the site's name and description (`app/+html.tsx`). A page that exports `generateMetadata` has its own title, description and Open Graph tags instead, written into its HTML when the site is built: the two Swipe together pages do (`src/lib/pageMetadata.ts`), so a round's link says what it is. That runs once per page, not per link, with no request and with a dynamic segment's name for its value (`[code]`), so a preview can't name the round or who started it. The browser tab starts with the title in the loaded page's HTML; as the app moves between pages without loading new HTML, `DocumentTitle` (`app/_layout.tsx`) names it from the path with `pageTitle`, so a page with its own title needs its path there too.

**Browsers, devices and languages.**

- **Older browsers.** The app's entry, `index.ts`, loads `src/lib/polyfills.ts` before Expo Router. That adds the newer array methods (`findLast`, `findLastIndex`, `toSpliced`, `toSorted`, `toReversed`, `with`) and `crypto.randomUUID` to browsers without them: Safari before 15.4 or 16, and Firefox before 104 or 115. The navigation library calls them on every change of tab. The bundle itself needs ES2022 class fields, flexbox `gap` and `aspect-ratio`, so Safari 15, Chrome 88 or Firefox 89 or later.
- **Page translation.** Chrome's and Safari's translation swap text for `<font>` elements that React doesn't know about. So:
  - Text that changes later (counts, headings, statuses) goes through `LiveText` (`src/components/ui/LiveText.tsx`), which renders a fresh element for each value.
  - `polyfills.ts` makes `removeChild` and `insertBefore` tolerate nodes the translation moved.
- **Other keyboards and scripts.** `parseRoundCode` reads codes typed in full-width letters (Japanese and Chinese keyboards), in Cyrillic or Greek letters that look like Latin ones, and with any separators. Avatar letters come from `firstLetter`, which takes whole characters (emoji and flags included) using `Intl.Segmenter` where the browser has it. `cutText` never cuts an emoji in half.
- **Screen sizes.** Discover's swipe card drops its posters below 360 px and shortens its labels below 330 px.
  - Widths come from `useResponsive`, which uses a fixed size on the server and until the page hydrates, so static pages hydrate cleanly.
  - In the apps, rows grow with the phone's text size, up to 1.4×.
- **Side arrows on touch screens.** With a mouse, the side arrows by the swipe card are buttons. On a touch screen they're smaller and fainter:
  - `useFinePointer` is a live `(hover: hover) and (pointer: fine)` media query.
  - The touch arrows read their own taps through React Native's responder system, with no click handler and no tabindex. Phone browsers stretch a touch onto any nearby button, which would make the arrows bigger than they look and catch swipes that start at the card's edge.

**Diary and friends' activity.** Each log is a document in `users/{uid}/diary`, with its comments under it. The rules let friends read only the logs marked `friends` (and only with queries that ask for just those), add or remove only their own like, and comment; the owner can delete any comment on their logs. A log's own writes are checked down to each field: half-star ratings, dates, a review of up to 6,000 characters, at most 20 tags. Friends' activity comes from one more friends-readable document per user, `users/{uid}/shared/feed`, holding their 50 latest events in a shape the rules check. So the feed costs one read per friend, not a query across everyone's diaries. The app updates it after each change it describes, leaving out what the user doesn't share; if that update fails, the change itself still stands.

**Reports and blocks.** `reports/{id}` is written once by the reporter (`reportContent` in `src/data/safety.ts`): the reporter's uid, a `kind` (`comment`, `review` or `person`), the `subject` (the person reported, or the author of the content), the document `path` (null for a person), a full copy of the `text` (empty for a person), a `reason` (`spam`, `harassment`, `hate`, `sexual` or `other`), an optional `note` of up to 500 characters, `createdAt` (the server's time) and `status: "open"`. The rules check a report against the real content: the comment or entry must exist, its text must equal the copy, its author must be the subject, and the reporter must be able to read it (a friend, on an entry marked `friends`). Reporting yourself is refused, and so is a report of something that has since changed or been deleted. So editors read the text people reported and nothing else of anyone's diary. Editors may read reports, delete them and delete any comment, and may update only `status`, `handledBy` and `handledAt`. A reporter may list and delete their own reports, and `deleteUserData` (`src/data/account.ts`) does it with the account. Reports about someone stay until an editor handles them; the nightly clean-up (`scripts/cleanup-rounds.js`, `cleanupReports`) deletes those handled over 90 days ago and never touches open ones. It queries `status` and `handledAt`, so that index (`firestore.indexes.json`, with the open-reports one: `status`, newest first) must be published first. Deleting a report that's already gone is a no-op, so deleting an account doesn't fail if the clean-up removed one a moment earlier. Editors see open reports through `subscribeOpenReports` (limited to 50, `OPEN_REPORTS_LIMIT`) in Profile → *Reports* (`ReportsRow`, `useOpenReports`) and on `/reports` (`app/reports.tsx`, behind `EditorGate`): `deleteReportedComment` deletes the comment at `path` and marks the report handled, also when its author already deleted it, and `markReportHandled` just closes it.

`users/{uid}/blocked/{other}` holds `{ createdAt }` and is readable and writable only by its owner, so they can't read it. `blockPerson` writes the block, deletes the friendship and deletes friend requests both ways in one batch. Their comments on my entries are deleted before and after it, in batches of their own: before, so that if deleting them fails nothing is blocked yet and Block can be tried again; after, for any posted in between. Blocking someone already blocked only deletes their comments. The rules create a block only in a write that leaves no friendship and no friend request between the two (so a block always ends the friendship), and refuse friend requests, friendships, comments and likes where either side has blocked the other, using `exists()` on the block document. A friend request refused that way reads "{name} isn't accepting friend requests.", like the setting, so it doesn't give the block away. Blocking a stranger works because deleting a missing document is a no-op. The app does the hiding: `SocialContext` listens to my blocked list (`blocked`, `isBlocked`, `block`, `unblock`) and every list goes through `withoutBlocked` (`src/lib/blocking.ts`): comments, likes, search, *Find friends* and *People nearby*. Old likes stay stored on my entries, since an owner can't change likes, but never show. `useBlockPerson` (`src/components/safety`) is the confirmation, and `ReportSheet` the report sheet.

**The word filter.** `src/lib/moderation.ts` loads [obscenity](https://github.com/jo3-l/obscenity) (pinned at 0.4.6) with `import()` the first time text is checked, so it stays out of the first page's JavaScript; a failed load is tried again on the next check. It has two lists. `talk` is slurs only (the library's list narrowed to racial, ethnic, homophobic, transphobic and ableist slurs, less phrases like "a chink in the armour" and "Fagin", and names and words that only begin like a slur, such as *Fagan*, *Fagerström*, *Fagundes*, *pasta e fagioli* and *flame retardant*): it checks reviews, comments, tags, list names and descriptions, and also display names, bios and Swipe together guest names, since real names such as *Dick Smith* fail the whole list. `name` is the library's whole English list, for usernames only. The data layer checks before writing (`assertAllowed` in `logFilm`, `updateLog`, `addComment`, `createList`, `updateList`, `setupAccount`, `createRound`, `joinRound`) and throws a `ModerationError`, whose message the screens already show. `updateProfile` checks only the fields that change (the username without regard to case), so a name from before the filter that it now refuses doesn't stop the rest of a profile being edited; its `ProfileModerationError` says which fields, and *Edit profile* shows the message on each. The sign-up form checks the username and display name before creating the account, and the username's availability hint, there and in *Edit profile*, says when the filter refuses it. Account set-up keeps an allowed username when only the display name is refused (it becomes "Film fan"), generates "member" plus four digits when the username is refused or taken, and says what changed, for a social sign-in too. Metro resolves `obscenity` to its CommonJS build on every platform (`metro.config.js`): its ES-module entry is a wrapper that only works with Node's interop and throws in the website bundle, which once broke sign-up. `tests/unit/lazyImports.test.ts` guards every package loaded with `import()`: Metro must resolve the same file Jest does, for the web and Android.

**Community rules.** `/rules` (`app/rules.tsx`) is built like `/privacy`. `users/{uid}.rulesAccepted` holds the version agreed to (`COMMUNITY_RULES_VERSION` in `src/lib/links.ts`, 1; raising it asks everyone again). `setupAccount` records it in a write of its own after creating the account, so sign-up works while production rules don't yet accept the field. Accounts without it are asked once, before their first review or comment: `ensureAgreed` (`src/lib/rulesGate.ts`, from `RulesAgreementProvider` in `app/_layout.tsx`) shows the rules inside *Log a film*, in place of its form, or in a sheet of its own for a comment, and records the answer. If recording is refused with `permission-denied`, the post goes ahead and they aren't asked again until the app restarts. Profile → *About* links to `/rules`, and the sign-up page's agreement line sits right under *Create account*. The contact address is `SUPPORT_EMAIL` in `src/lib/links.ts`, shown as a `mailto:` link on `/privacy`, `/rules` and in Profile → *About*, and not at all if it's empty.

**The rules publish lags the website.** The website deploys when a change merges, but the Firestore rules publish only when the owner approves the "Publish Firestore rules" workflow, so for a while the new screens meet the old rules. Code that reads or writes the new data tolerates that: the blocked list treats `permission-denied` as nobody blocked and listens again once a block or an unblock goes through, the editors' *Reports* row stays quiet on any error and listens again when Profile is shown again, and `rulesAccepted` is written separately from sign-up and its refusal is ignored. Blocks and reports themselves are refused until the publish, so the app version with these screens ships after it.

**Finding friends.** Members who choose *Let friends find me* get documents in `findBy/{key}` that point at their account: the key is `email:` plus the SHA-256 of their verified email address in lower case, or `github:` plus their GitHub user id. The rules accept an entry only from the account whose sign-in token proves the key (a verified `email`, or the GitHub id in `firebase.identities`) and only while `privacy.findable` is on. Anyone signed in can read an entry whose key they know, but no one can list the collection. The app hashes contacts' addresses on the device (`src/lib/findKeys.ts`) and reads each key once (`src/data/findFriends.ts`), so contact lists are never uploaded. Who you follow on GitHub comes from GitHub's API in the browser, with the access token GitHub gives when you connect it. Each session, the app brings a findable member's entries up to date: a newly verified email address is added, a GitHub account no longer connected is removed.

**Discover's cards.** Discover opens on `ExploreDeck` (`src/components/movies/ExploreDeck.tsx`): the same `SwipeDeck` as Swipe together, fed by Discover's own feed and filters, less the films you've saved (`library.isSaved`) or skipped. `useExplore` (`src/hooks/useExplore.ts`), kept by the Discover screen so it lives on in grid view, saves right swipes with the library's `quickAdd` (signed out, it keeps them on the device and saves them once you sign in), keeps left swipes on the device (`src/lib/exploreStore.ts`, AsyncStorage), and takes swipes back in order, each film's save and its undo one after the other. The view is a URL parameter (`?view=grid`), with cards the default; a second tap on the Discover tab switches it (a `tabPress` listener), a search always shows the grid, and `discoverHref` and `openDiscover` (links from a film's page) open the grid. The deck's test ids start `explore-` rather than `swipe-`, because Discover stays mounted under a round. A tap on the poster, title or short note opens the film and the trailer button opens the trailer layer, both through `SwipeDeck`; a tap moves under 10 px and lifts within 400 ms, and never counts during or after a drag, so a card flying off can't open a film, nor when it comes down within 150 ms of the page scrolling (`canTap`: on the web the card keeps the touch that stops a fling). At every width the cards view has a floating title bar over it, the lens chips right above the poster, and search and Filters under the deck; only on phones (`useResponsive().isPhone`) is the card the window's full width, edge to edge, with no side arrows. Under the deck the search field is a button that looks like it (*Search movies*): pressing it (a tap, a click, Enter or Space) switches to the grid with the field focused at the top, and focusing it does nothing, so the keyboard goes on to the switch and Filters. The grid keeps the path (`?view=grid`), so the cards and the grid each bring the top bars back as they appear (`useShowBars`). How a release decides between a swipe and a card going back is in `src/lib/swipeGesture.ts`: far enough, or a flick fast enough (velocity over the last 100 ms of the drag), or far and fast enough to carry on past the line.

**Trailers.** `src/server/trailers.ts` ranks TMDB's `/movie/{id}/videos` (YouTube only, keys of 11 characters, at most 8, best first) and, only when TMDB has none and `YOUTUBE_API_KEY` is set, searches the YouTube Data API (`search.list`, embeddable videos, at most 5 kept after dropping reactions, reviews and other films). The key stays on the server and is never logged; `YOUTUBE_API_BASE` (default `https://www.googleapis.com/youtube/v3`) is where e2e points the server at the mock in `scripts/mock-tmdb.js`. Answers are kept in memory for 6 hours and the route sends `Cache-Control` for a week when trailers are found and a day when none are; a failed search (a 403 when the daily quota is used up, another error or a timeout) answers with no trailers and `no-store`, so the next press tries again. `TrailerPlayer` (`src/components/trailers/`) plays the queue in an iframe on the web and, in the Android app, in a `react-native-webview` showing `public/trailer-embed.html` from the site: YouTube refuses embeds with no referring page (errors 152 and 153), so the page can't be inline HTML. Embeds use `https://www.youtube-nocookie.com`, which the Content-Security-Policy allows for frames. Player errors 2, 5, 100, 101, 150, 152 and 153 move to the next trailer.

**People nearby.** While someone looks (Friends → Add friends in person), `useNearby` (`src/hooks/useNearby.ts`) asks for their location (`src/lib/location.ts` on the web, `location.native.ts` with expo-location in the apps), works out its seven-character geohash and the eight round it (`src/lib/geohash.ts`, cells of about 150 m), and writes a beacon in each: `nearby/{cell}/beacons/{uid}`, holding only the uid, the cell they're in and `updatedAt` (the server's time, so a phone's wrong clock doesn't matter). It watches the beacons in its own cell, which the rules allow only while its own beacon there is under two minutes old, so two people see each other only when both are looking, near each other; the watch asks only for beacons refreshed in the last ten minutes, as the rules refuse anything older than 15, so beacons left by a closed page soon can't be read at all, and the app shows only those under two minutes old. Every minute it checks the position again, refreshes the beacons (moving cells if needed) and starts the watch afresh; if the phone can't say where it is that minute it stays put, and a dropped connection is tried again. Stopping, leaving the tab, putting the app or browser tab away, or five minutes from the tap takes the beacons away again (`src/data/nearby.ts`). The cells last used are kept on the device until they're deleted, so a visit that ended without stopping is tidied up on the next one, and the nightly clean-up deletes beacons not refreshed for ten minutes (a collection-group query on `beacons.updatedAt`, indexed in `firestore.indexes.json`). The site's `Permissions-Policy` allows geolocation for itself only (`server/index.js`, `vercel.json`).

**Import.** The importer reads the Letterboxd `.zip` (with [fflate](https://github.com/101arrowz/fflate)) or IMDb's `.csv` files in the browser (`src/lib/imports.ts`), sends only titles, years and IMDb ids to `/api/import/match`, plans every change without writing anything (`planImport` in `src/data/imports.ts`), then writes it in batches. Imported logs and lists get ids from the export (a log's Letterboxd link, a list's file name), so importing the same export again finds what's already there instead of adding it twice.

**Security.**

- Pages are served with a strict Content-Security-Policy: scripts only from the site itself and Google's sign-in loader, images only from the TMDB image CDN, and network access only to the API, Firebase and Google sign-in (plus the one-pixel image Google's libraries load to check the connection, and GitHub's API when GitHub sign-in is on).
- The API is rate limited per visitor: in each server instance, and optionally across all instances through Upstash Redis.
- Optional Firebase App Check proves that requests come from the real site.
- Secrets live only in the server's environment and are never committed.
- `overrides` in `package.json` pin patched versions of `@grpc/grpc-js` (used only by Firestore's Node.js build) and of `minimatch` inside Expo's fingerprint tool, because Firebase and Expo still pin older ranges. Remove them once `npm audit --omit=dev` stays clean without them.

## Getting started

Requirements: Node 22.13 or newer (or 24.3+), and Java 21+ for the Firebase emulators.

```bash
npm ci
```

### Run everything locally (no accounts needed)

This uses the Firebase emulators and a mock movie API with sample data. Start each in its own terminal:

```bash
npm run emulators
```

```bash
npm run mock:tmdb
```

```bash
EXPO_PUBLIC_USE_FIREBASE_EMULATORS=true EXPO_PUBLIC_FIREBASE_PROJECT_ID=demo-eyelevel \
EXPO_PUBLIC_AUTH_EMULATOR_PORT=9099 EXPO_PUBLIC_FIRESTORE_EMULATOR_PORT=8080 \
TMDB_API_BASE_URL=http://127.0.0.1:4010/3 TMDB_API_KEY=test-key \
EXPO_PUBLIC_TMDB_IMAGE_BASE_URL=http://127.0.0.1:4010/img npm run web
```

Open <http://localhost:8081>.

### Run against real Firebase and TMDB

Copy `.env.example` to `.env.local` and fill in the values; the comments in the file say where each one comes from. Then:

```bash
npm run web
```

For the iOS or Android app during development, run `npm run ios` or `npm run android` (this builds a development app; it needs Xcode or the Android SDK).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run web` / `npm start` | Development server (web / native) |
| `npm run build:web` | Production build in `dist/`, including its Content-Security-Policy |
| `npm run serve` | Serve the production build with `server/index.js` |
| `npm run verify:deploy -- <url>` | Check a deployed site end to end |
| `node scripts/readme-screenshots.js [url]` | Retake every screenshot in the README: demo members on the Firebase emulators (never the real project), with films from a deployed site |
| `node scripts/make-icons.js` | Write every size of the app icon (the artist's camera, from `assets/icon-source`): iOS and the App Store, Android (foreground, background and themed icon), the launch screen, the favicon (the artist's 16, 32 and 48 px drawings), the home-screen icon for the website, the README's, and the Google Play listing's icon and banner (`store/google-play`) |
| `npm run typecheck` / `npm run lint` | TypeScript / ESLint |
| `npm test` | Unit and API tests |
| `npm run test:rules` | Firestore security rules and data layer tests (starts the Firestore emulator) |
| `npm run test:e2e` | Builds the app, starts the emulators, mock movie API and server, then runs Playwright |
| `npm run deploy:firestore -- --project eyelevel-2025` | Publish the security rules and indexes by hand (GitHub Actions does it after your approval) |
| `bash scripts/setup-rules-deploy.sh` | One-time Google Cloud setup, run in Cloud Shell, that lets GitHub Actions publish the rules and indexes without a stored key |

## Testing

- **Unit and API tests** (`tests/unit`): Watch together's matching, views, filters, ordering, picks and suggestion seeds, and its API routes (film facts, recommendations, filmographies, partial answers and budgets); filters, filmographies, themes, studios (telling namesakes apart), lenses, where to watch, Editor's Choice list editing and the built-in lists, the Discover programme, search ranking, half-star ratings, the diary and friends' activity, the Letterboxd and IMDb parsers and import planning, matching imported films, the keys friends are found by (checked against Node's SHA-256), validation (including cutting text without breaking emoji), round codes typed on other keyboards and in other scripts, avatar letters in any script, the built-ins filled in for older browsers, rate limiting, the Content-Security-Policy, how a tab is reached from any page, the Android build's configuration check, trailers (ranking TMDB's videos and YouTube's search results, titles in any script included; the queue, YouTube's player events and the embed addresses; and the hash of the embed page's script in its own Content-Security-Policy), and the real API routes against a mock TMDB server (the trailers route with a mock YouTube search too).
- **Security rules tests** (`tests/rules`): every Firestore rule, including blocks, sends, their picks and the clean-up of both (`sends.test.ts`, `cleanup.test.ts`), reports (each kind, matching text, who can read, update and delete) and `rulesAccepted`, plus the app's data layer, against the Firestore emulator.
- **End-to-end tests** (`e2e/`): Watch together (the friend it opens on, a group of three and every view, filters and orders, a reload, Pick for us, adding a friend's film, suggestions, recent groups, old comparison links, a phone layout, and the ways in from Discover, the Friends tab, profiles and film pages; signed out and with no friends yet), sign-up and sign-in with email, Google, GitHub and Facebook (through the Auth emulator, including connecting GitHub to an existing account), password reset, the privacy page, search and filters, lenses (and the arrows that scroll them with a mouse), filmographies and credit links, the logo, avatar and other links between pages (including pages opened from a link, Back, new tabs and tapping the current tab), where to watch and streaming services (signed out and signed in), Editor's Choice from its row on Discover and the built-in lists to the editor's desk (signed out and signed in), programming Discover's featured lists, lenses and heading and what everyone then sees, infinite scroll, watchlists, the diary (logging, reviews with spoilers, editing and deleting), friends' activity with likes and comments, importing from Letterboxd and IMDb (and importing again), friends and privacy boundaries, finding friends (choosing whether you can be found, contacts, email addresses, the people you follow on GitHub, invite links, and deleted accounts no longer found), trailers (`trailers.spec.ts`: the layer from a film's page and fullscreen, TMDB's trailer or else the YouTube search's, the next one when a trailer can't play and YouTube outside when none can, an error with Retry, no trailer found, and the app's player page, with a stand-in for YouTube's player), layouts at phone, tablet and desktop sizes (including the top bars hiding while scrolling on phones), and a check that the app never violates its Content-Security-Policy, on desktop and on emulated phones.
  - Send a list (`send.spec.ts`): sending a list and its link, going through it as cards and as a grid, reloading half-way, a link the sender stopped, blocked or removed someone from, finishing, both collections (a sender who opens eyelevel later, the same two people twice, deleting one, the limit of 100) and sending a collection on.
  - Swipe together (`swipe.spec.ts`): joining by the QR code (read the way a phone camera would, with jsQR), by code and by link; swiping by drag, buttons, arrow keys and the side arrows; matches; ten more; taking someone out; NFC tags (with a stand-in for Web NFC); and closed rounds.
  - Browsers, devices and languages (`compat.spec.ts`):
    - browsers without the newest built-ins;
    - page translation;
    - eight screens, from a folding phone's 280 px cover screen to a 2560 px monitor, including where the side arrows appear and how big they are;
    - real touch swipes, including that a swipe ending on an arrow counts once and a tap beside an arrow misses it;
    - a round between a computer set to Japanese and a phone set to Arabic, in other time zones, with a code typed in full-width letters and a name with an emoji.

  They run in Chromium against the production build, the Firebase emulators and the mock movie API. In CI, the smoke and Swipe together tests also run in Safari's engine (WebKit, as an iPhone) and Firefox.

GitHub Actions runs all of these on every push (`.github/workflows/ci.yml`). When `firestore.rules` or `firestore.indexes.json` changes on `master`, `.github/workflows/firestore-rules.yml` runs the rules tests again and, once you approve, publishes both to Firebase. When dependencies or native configuration change, `.github/workflows/android.yml` also generates the Android project and compiles a release APK. For a version tag it publishes that APK as a GitHub release, signed with the release key; every build rehearses that signing with a throwaway key.

## Deployment

The live site, <https://eyelevel-pi.vercel.app>, is deployed by Vercel from `master`.

To deploy your own copy, the quickest route is Vercel, which builds from this repository and redeploys on every push:

1. Publish the Firestore rules and indexes. Here GitHub Actions publishes them whenever they change on `master`, once you approve the run (the one-time setup is in DEPLOYMENT.md, section 1.2); by hand it's `npm run deploy:firestore -- --project eyelevel-2025`. Publish them before the new app goes live: an app that writes a field the published rules don't allow yet (such as `streaming`) gets a permission error. Until the rules with the diary are published, the app keeps working: the diary, friends' activity and importing say they aren't available yet.
2. Import the repository at <https://vercel.com/new>. The build settings come from `vercel.json`.
3. Set the environment variables: the TMDB key, which stays on the server, and the six public Firebase web config values. Then deploy.
4. Check the live site:

   ```bash
   npm run verify:deploy -- https://your-domain.example
   ```

[DEPLOYMENT.md](../DEPLOYMENT.md) covers every step in detail. It also covers Docker and other Node hosts, the full list of environment variables, restricting the Firebase API key, the shared rate limit, rollback, and data migration.

### Native apps

iOS and Android apps are built with EAS Build from the same code: `eas build --profile preview --platform android`, for example. The `android/` and `ios/` folders are generated from `app.json` and are not committed. The app ID is `io.github.jonathanjiwu.eyelevel`; a fork sets its own. See *Native apps* in DEPLOYMENT.md.

The Android app is also published on GitHub: push a tag for the version in `app.json` (`v1.2.0`), and GitHub Actions builds the APK, signs it with the release key and attaches it to a release. See *Android releases on GitHub* in DEPLOYMENT.md, which also covers creating the key.

## Data source

Movie data and images are provided by [TMDB](https://www.themoviedb.org/). This product uses the TMDB API but is not endorsed or certified by TMDB.

Where-to-watch data is provided by [JustWatch](https://www.justwatch.com/) through TMDB. The app credits JustWatch wherever it shows that data, as TMDB's terms require, and links each film to its TMDB watch page for the full list of options.

The TMDB API is free for non-commercial use. Charging for the app, or running ads in it, needs a commercial TMDB licence first.
