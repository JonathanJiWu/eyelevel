<div align="center">

# eyelevel

**Find the film you and your friends all want to watch.**

<a href="https://eyelevel-pi.vercel.app"><img src="https://img.shields.io/badge/Open_eyelevel-eyelevel--pi.vercel.app-E3A53C?style=for-the-badge&labelColor=1A1307" height="40" alt="Open eyelevel at eyelevel-pi.vercel.app"></a>

Add a friend, or a few, and eyelevel lines up your watchlists: the films you all want, narrowed down with the same filters as Discover, one picked for tonight, and new films none of you has found yet. Free in any browser, on a phone or a computer. Browse and search without an account; sign up to keep watchlists, match them with friends and keep a film diary.

<a href="https://eyelevel-pi.vercel.app/together"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/together-dark.jpg"><img src="docs/screenshots/together-light.jpg" width="510" alt="Watch together on a computer: a group of three (you, Priya and Sam; Leo isn't watching tonight), a 43% match, and the six films all three want, from Arrival to The Grand Budapest Hotel, each with its score and length. Tabs switch to the films some of you want, only you want, only your friends want, or you've seen"></picture></a>
<a href="https://eyelevel-pi.vercel.app/together"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/together-phone-dark.jpg"><img src="docs/screenshots/together-phone-light.jpg" width="206" alt="Watch together on a phone: Pick for us has chosen tonight's film from the ones all three of you want, with buttons to open it or pick again"></picture></a>

[![CI](https://github.com/JonathanJiWu/eyelevel/actions/workflows/ci.yml/badge.svg)](https://github.com/JonathanJiWu/eyelevel/actions/workflows/ci.yml)
[![Android build](https://github.com/JonathanJiWu/eyelevel/actions/workflows/android.yml/badge.svg)](https://github.com/JonathanJiWu/eyelevel/actions/workflows/android.yml)

</div>

## What you can do

Open **[eyelevel-pi.vercel.app](https://eyelevel-pi.vercel.app)** and:

- **Watch together.** Pick a friend, or a few, and see the films you all want to watch. Then the ones some of you want, only you want or only they want, and the films two of you have seen, with everyone's ratings. Narrow them down with every Discover filter (genre, decade, length, director, *on my services*…), let eyelevel pick one for tonight, and get suggestions that none of you has saved or seen. One tap adds any of them to your watchlist, and it moves to the films you both want.
- **Find something to watch.** Search by title, even with typos. Try a lens such as *Hidden gems*, *The canon* or *The internet hated it*, or filter by director, cinematographer, decade, country, theme or studio. Pick as many languages, countries, decades or age ratings as you like: *comedies in English, Japanese or Mandarin* is one search.
- **See where it's streaming.** Every film shows where to stream, rent or buy it in your country. Turn on **On my services** to see only what you can watch tonight.
- **Follow Editor's Choice.** Hand-picked watchlists with an order and a reason, from a 69-film history of World War II to *So Bad It's Good*. The editors feature a few on Discover, and the whole shelf is one tap away.
- **Keep watchlists.** Make as many lists as you like, mark films watched and rate them.
- **Keep a film diary.** Log each viewing with the day, a rating in half stars, a heart and a review (with a spoiler warning if needed). Your profile adds up what you've watched and how you rate.
- **Bring your history.** Import your diary, ratings, likes, watchlist and lists from Letterboxd, or your ratings, watchlist and lists from IMDb.
- **Follow your friends.** See what your friends have been watching, like and comment on their reviews, and browse the lists they share. Every film page says which friends want it, with a button to plan it with them.
- **Find friends you know.** Check your phone's contacts or the people you follow on GitHub for friends already here, or send an invite link. Only members who choose *Let friends find me* can be found this way.

<p align="center">
<a href="https://eyelevel-pi.vercel.app"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/discover-dark.jpg"><img src="docs/screenshots/discover-light.jpg" width="560" alt="eyelevel's Discover page on a computer: a search bar, a slim row of three Editor's Choice lists (World War II in Cinema; Lost Money, Won Hearts; The Non-English 25), a row of lenses such as Hidden gems, The canon and Neo-noir, and a grid of films now showing"></picture></a>
<a href="https://eyelevel-pi.vercel.app/movie/27205"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/movie-dark.jpg"><img src="docs/screenshots/movie-light.jpg" width="206" alt="A movie page on a phone: Inception's backdrop, poster, tagline, year, rating, runtime and TMDB score"></picture></a>
</p>

## About

eyelevel is a React Native app built with Expo Router. The same code runs as a website and as iOS and Android apps. Accounts and data live in Firebase; movie data comes from TMDB through the app's own server, so the TMDB key never reaches a browser.

## Features

- **Watch together** (the *Together* tab, `/together`): the heart of eyelevel.
  - **Who's watching.** Pick one friend or up to ten. The tab opens on the group you used last, or else on the friend you share the most films with; your last few groups are one tap away, and *Everyone* picks all your friends at once.
  - **What you all want.** *Both want* (or *All want*) lists the films on everyone's watchlists. Groups of three or more also get *Some want* (two or more of you), and there are *Only you*, *Only Ana* (or *Only friends*) and *Seen*, the films two or more of you have seen, with each person's rating. Films anyone in the group has seen are left out until you show them. A match score says how much of what you want overlaps.
  - **Narrow it down.** The whole Discover filter sheet works here: genres in or out, decades and years, TMDB score and votes, language, country, themes, studios, who made it, length, age rating and *on my services*. Order by most wanted, rating, popularity, year or title. Each card shows the film's score, its length and, if you've chosen your services, where it streams.
  - **Pick for us.** Picks one film at random from what's on screen, favoring films more of you want, with *Pick again* and *Add to watchlist*.
  - **New to all of you.** Suggestions from TMDB's recommendations for the films you share, leaving out anything anyone in the group has saved or seen, and filtered like the rest. *Browse every film* opens Discover with the same filters.
  - **Everywhere it's useful.** The group, the tab you're on and the filters live in the URL (`/together?with=…&view=some&genres=878`), so they survive a reload and can be bookmarked. Watch together is one tap from Discover (its banner, and the row of films your friends want), from each friend on the Friends tab and on their page, and from any film your friends have saved. Before you have friends it helps you find them; signed out it explains itself.
  - **Private by design.** It only uses what everyone shares with friends: lists marked *Friends*, and what they've watched and how they rated it only if they share that. Private lists never count, yours included, so you and your friends see the same matches. Nothing new is stored: the matching happens in your browser or app.
- **Discover**: popular movies, fast search that matches partial titles and tolerates typos (*"interstelar"* finds *Interstellar*), and infinite scroll. Filters work together with a search and live in the URL, so results survive a reload and can be shared.
- **Filters for cinephiles**: browse a filmography by **who made it** (director, cinematographer, composer, writer, editor or cast), and combine up to three people to find the films they made together. Include *or exclude* genres. Pick **themes and movements** (neo-noir, French New Wave, surrealism, black and white…), **studios** (A24, Studio Ghibli, Janus Films…), **country of origin**, decades back to the silent era, TMDB score (at least, or at most for the films voters disliked), vote counts (*under 1k votes* for true obscurities), original language, runtime, US age rating and sort order. Languages, countries, decades, runtimes and age ratings take several choices each: a film matches if it fits any of them, and different filters narrow each other (comedies × English, Japanese or Mandarin).
- **Lenses**: one-tap filter presets in a row you can swipe, or scroll with the arrows at its ends when you use a mouse. The editors choose them; the 15 built-in ones are *Hidden gems*, *The canon*, *The internet hated it* (1,000+ TMDB votes averaging 4.5 or less), *Not-boring arthouse* (A24, Searchlight, Focus and Annapurna films with big audiences and scores of 7+), *Neo-noir*, *Film noir*, *French New Wave*, *Studio Ghibli*, *A24*, *Silent era*, *New Hollywood*, *Korean cinema*, *Midnight movies*, *Under 90 minutes* and *Slow burn*.
- **Movie pages**: poster, CinemaScope backdrop, score, runtime, age rating, genres, overview, trailer and recommendations, with full credits (director, writers, cinematographer, composer, editor and cast), themes and studios. Every name is a link: tap a cinematographer to see everything they shot. The year, age rating, language, country and genres are links too (*2010* shows other films from 2010), as are the lists a film is saved in and the friends who saved it.
- **Getting around**: five tabs: *Discover*, *Together*, *My Lists*, *Friends* and *Profile*. The **eyelevel** logo at the top of every page goes back to Discover and starts it over (no search, no filters, back at the top), and your avatar opens your profile. Pages opened straight from a shared link have the logo too, and Back returns to them. Tapping the tab you're on scrolls it to the top. Cards, names and list rows are real links on the web, so ⌘/Ctrl-click opens them in a new tab. On your profile, the list and friend counts open those tabs and your activity links to each film and list; on a friend's page, the taste match opens Watch together with them.
- **Where to watch**: every movie page shows where the film is streaming, free, for rent or for sale in your country, with your own services first. Pick your country and streaming services once (in your profile, or on the device when signed out) and turn on **On my services** to browse, search and filter only what you can watch tonight. Watchlists show which saved films are on your services and can hide the rest. Availability comes from JustWatch through TMDB.
- **Editor's Choice**: hand-picked watchlists with an order and a reason, on their own shelf (`/editors-choice`), with three of them in a slim row at the top of Discover: the ones the editors feature, or else the first on the shelf. Lists an editor publishes come first. Eleven are built in. Two are long-form histories, divided into chapters, with an editor's note on every film and when and where its story takes place: *World War II in Cinema*, from the interwar years to the aftermath in 69 films, and *The Coming-of-Age Canon* in 34 films. Nine are lists that no filter could find: *Lost Money, Won Hearts* (flops that became favorites), *The Non-English 25* (from *M* to *Parasite*), *Hated on Release*, *Critics Loved It. Crowds Didn't.*, *Japan Loves These* (the biggest hits at Japan's box office), *The Sequel Was Better*, *Only '90s Kids Know*, *Scarred Us as Kids* and *So Bad It's Good*. Viewers can save films and track how many they've seen.
- **Editor's desk** (`/editor`): editors write and publish Editor's Choice lists from the site. They can search TMDB to add films, write notes, arrange chapters and films, set the cover still, preview, publish, unpublish and order the shelf, or start from a copy of a built-in list, which replaces the built-in version once published. Changes save automatically. The site owner decides who is an editor in the Firebase console.
- **Discover programme** (`/editor/programme`): editors also program everything above the films on Discover, the same way: a draft only editors see, a preview, then publish. They choose which Editor's Choice lists Discover features and in what order, and which built-in lists stay on the shelf; they add, rename, reorder and remove lenses, and set each lens's filters with the same filter sheet as Discover, seeing how many films it finds; and they write the heading over the films (*Tonight's programme · Now showing* until they change it) with an optional note under it. Unpublishing puts the built-in programme back.
- **Watchlists**: create, rename, describe, delete and organize several lists; add a movie to more than one list; mark movies watched; rate them from ½ to 5 stars and give them a heart; sort and filter inside a list; undo a removal; see your activity history.
- **Diary**: log a film from its page (*Log or review*) with the day you watched it, a rating in half stars, a heart, whether it was a rewatch, a review with an optional spoiler warning, tags, and who can see it (friends or only you). Each log has its own page, where you can change or delete it. A film's page lists your own logs of it and your friends' reviews. Your diary (`/diary/<you>`) goes month by month, newest first, with a Reviews view, the number of logs in all and this year, and a bar chart of your ratings.
- **Friends' activity**: the Friends tab opens on what your friends have been doing: their logs and reviews, ratings, hearts, films added to shared lists and imports, newest first. Spoilers stay hidden in the feed. Like a friend's log or comment on it; *Likes & comments* shows what came back on yours. Only logs marked *Friends* are shared, and what you share follows your privacy settings.
- **Import from Letterboxd and IMDb** (`/import`, on the web): choose Letterboxd's export `.zip` (no need to unzip it) or IMDb's ratings, watchlist and list `.csv` files. The files are read in your browser and never uploaded; only each film's title, year and IMDb id are sent to find it in TMDB. A preview shows what was found and what will be added, and you choose the parts to bring over (diary, ratings and likes, watchlist, lists) and who can see the logs. Ratings you've already given here stay as they are, IMDb's 1–10 become ½–5 stars, and TV series are left out. Importing the same export again adds nothing twice.
- **Friends**: find people by username or name; send, cancel, accept and decline requests; remove friends. Updates arrive live, with a badge for new requests.
- **Finding friends you know**: on the Friends tab, check your contacts (the Android app reads them after asking; Chrome on Android lets you pick them), the people you follow on GitHub (on the web, once GitHub sign-in is on), or email addresses you type in, and send friend requests from the results. *Invite friends* shares a link (`/invite/<you>`) that welcomes someone new and, once they've signed up, opens your profile. Members are findable only after choosing *Let friends find me*: when they sign up, once on the Friends tab, or in their privacy settings.
- **Friends' films**: every film page says which friends saved or watched it, in which lists and how they rated it, with *Watch together with them* when they want it too. Friends' shared lists open on their own pages.
- **Accounts**: sign up with email and password or continue with Google; GitHub and Facebook sign-in are built in and appear once they are set up (see [DEPLOYMENT.md](DEPLOYMENT.md#15-turn-on-github-and-facebook-sign-in)). A GitHub or Facebook account whose email already has an eyelevel account is connected to it after one usual sign-in. Stay signed in, reset a forgotten password by email, verify your email, change your password, or delete your account and all its data.
- **Profiles**: display name, unique `@username`, bio, avatar color, favorite genres and preferred language. Your profile and your friends' pages show their latest logs and how they rate.
- **Privacy**: each list and each diary log is *Private* or *Friends*. You choose whether friends see your watched history and ratings, and whether people can find you or send you requests. Your email is never shown to anyone. A plain-language [privacy page](https://eyelevel-pi.vercel.app/privacy) explains what is stored, who can see it and how to delete it.
- **An indie-cinema look**: Instrument Serif titles, typewriter metadata, a warm projection-booth dark theme and a matinee-paper light theme, and a faint film grain.
- Layouts for phone, tablet and desktop (on phones, the top bars slide away while you scroll down and come back when you scroll up), accessible labels, and loading, empty and error states throughout.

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
  ├─ Cloud Firestore ......... profiles, streaming services, lists, saved movies, diaries and comments, friends' activity, friendships, Editor's Choice, the Discover programme (checked by firestore.rules)
  └─ /api/* (the app server) . movie data: caching, retries, rate limiting, clean JSON
                                 └─ TMDB API (the key stays on the server)
```

Server routes (all cached and rate limited, and none of them writes anything):

| Route | Returns |
| --- | --- |
| `GET /api/movies/discover` | Browse with filters, using the same parameters as the page URL (`people=525-director`, `exclude=878`, `keywords`, `companies`, `language=en,ja,zh`, `country=JP,KR`, `decades=1970s,1990s`, `certification=G,R`, `runtime=short,long`, `yearFrom`, `ratingMax`, `votesMax`, `providers=8,337` with `watchRegion=US`…); paged, or by cursor when a filter needs per-film details or several TMDB queries are merged in order |
| `GET /api/movies/search?q=` | Text search, with the same filters |
| `GET /api/movie/:id` | Full details, credits, themes, studios, trailer and recommendations |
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
- `src/lib/`: the Watch together engine (`together.ts`), filters, search ranking, comparisons, ratings, the diary and activity feed, the Letterboxd and IMDb parsers, validation, sign-in providers, API client
- `src/hooks/`: data hooks, including Watch together's batched film lookups (`useTogether.ts`)
- `server/`: the Node server and the Content-Security-Policy builder; `api/index.js`: the Vercel function
- `firestore.rules`, `firestore.indexes.json`: database access rules and indexes
- `e2e/`, `tests/`: end-to-end, unit, API and security-rules tests

**Editor's Choice.** An editor works on drafts in `editorsChoiceDrafts/{slug}`, which only editors can read. Publishing copies the draft to `editorsChoice/{slug}`, which anyone can read, signed in or not, in the same batch write. Editors are the accounts listed in `editors/{uid}`. No client can write that collection; the site owner adds documents to it in the Firebase console. The built-in lists are code, in `src/editorial/` (`chronologies.ts` and `collections.ts`, in shelf order in `builtIn.ts`), with each film checked against TMDB. Everyone sees them after the published lists. On the desk an editor can turn one into a draft; publishing it, under the same slug, replaces the built-in version.

**Discover programme.** The top of Discover works the same way, with one document: the draft in `programmeDrafts/discover` (editors only) and the published copy in `programme/discover` (anyone). It holds the heading, the lenses (each a title, a line under it and Discover URL filters, with TMDB ids for themes and studios), the featured Editor's Choice lists and the built-in lists left off the shelf. Without a published programme, Discover shows the built-in heading and the lenses from `/api/lenses` (`src/server/lenses.ts`, resolved against TMDB); a new programme starts as a copy of them. The app cleans the document when it writes it and again when it reads it (`src/lib/programme.ts`), and Discover only shows lenses with a title and filters of their own. If the database is slow, Discover shows the built-in programme after a few seconds and switches when the published one arrives.

**Privacy by design.** Friends never read each other's private data. Each user's app keeps one friends-readable *shared index* document that holds only what that user chose to share, and the security rules let friends read that document and nothing else.

**Watch together.** The Together tab matches the group on the device (`src/lib/together.ts`), with everyone's films as friends see them: your lists marked *Friends*, and each friend's shared index, which the app already keeps in sync for the Friends tab. So everyone in a group sees the same matches. It writes nothing. A shared index keeps only each film's title, poster, year, first three genres, friends-visible lists, and (if shared) whether they watched it and their rating. So filters that need more look the films up through the server in batches of 50: `/api/movies/facts` for genres, scores, length and the rest, `/api/watch/availability` for streaming, and `/api/people/:id/films` for who made them. Answers are kept for half an hour in the app and for hours on the server. A film whose answer hasn't arrived is counted as *checking*, never guessed. Ordering by score or popularity waits for every film's numbers, so cards don't reshuffle as they arrive. Suggestions come from `/api/movies/recommendations`. Its seeds are the films more of the group want, then films two or more of you loved (4★ or more on average), then each person's own wants in turn, so everyone counts. They are fixed while the group stays the same, so saving a suggestion leaves the rest in place.

**Diary and friends' activity.** Each log is a document in `users/{uid}/diary`, with its comments under it. The rules let friends read only the logs marked `friends` (and only with queries that ask for just those), add or remove only their own like, and comment; the owner can delete any comment on their logs. A log's own writes are checked down to each field: half-star ratings, dates, a review of up to 6,000 characters, at most 20 tags. Friends' activity comes from one more friends-readable document per user, `users/{uid}/shared/feed`, holding their 50 latest events in a shape the rules check. So the feed costs one read per friend, not a query across everyone's diaries. The app updates it after each change it describes, leaving out what the user doesn't share; if that update fails, the change itself still stands.

**Finding friends.** Members who choose *Let friends find me* get documents in `findBy/{key}` that point at their account: the key is `email:` plus the SHA-256 of their verified email address in lower case, or `github:` plus their GitHub user id. The rules accept an entry only from the account whose sign-in token proves the key (a verified `email`, or the GitHub id in `firebase.identities`) and only while `privacy.findable` is on. Anyone signed in can read an entry whose key they know, but no one can list the collection. The app hashes contacts' addresses on the device (`src/lib/findKeys.ts`) and reads each key once (`src/data/findFriends.ts`), so contact lists are never uploaded. Who you follow on GitHub comes from GitHub's API in the browser, with the access token GitHub gives when you connect it. Each session, the app brings a findable member's entries up to date: a newly verified email address is added, a GitHub account no longer connected is removed.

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
| `node scripts/readme-screenshots.js [url]` | Retake the Discover and movie page screenshots in this README from a deployed site |
| `node scripts/together-screenshots.js [url]` | Retake the Watch together screenshots: demo members on the Firebase emulators (never the real project), with films from a deployed site |
| `npm run typecheck` / `npm run lint` | TypeScript / ESLint |
| `npm test` | Unit and API tests |
| `npm run test:rules` | Firestore security rules and data layer tests (starts the Firestore emulator) |
| `npm run test:e2e` | Builds the app, starts the emulators, mock movie API and server, then runs Playwright |
| `npm run deploy:firestore -- --project eyelevel-2025` | Publish the security rules and indexes by hand (GitHub Actions does it after your approval) |
| `bash scripts/setup-rules-deploy.sh` | One-time Google Cloud setup, run in Cloud Shell, that lets GitHub Actions publish the rules and indexes without a stored key |

## Testing

- **Unit and API tests** (`tests/unit`): Watch together's matching, views, filters, ordering, picks and suggestion seeds, and its API routes (film facts, recommendations, filmographies, partial answers and budgets); filters, filmographies, themes, studios (telling namesakes apart), lenses, where to watch, Editor's Choice list editing and the built-in lists, the Discover programme, search ranking, half-star ratings, the diary and friends' activity, the Letterboxd and IMDb parsers and import planning, matching imported films, the keys friends are found by (checked against Node's SHA-256), validation, rate limiting, the Content-Security-Policy, how a tab is reached from any page, the Android build's configuration check, and the real API routes against a mock TMDB server.
- **Security rules tests** (`tests/rules`): every Firestore rule, plus the app's data layer, against the Firestore emulator.
- **End-to-end tests** (`e2e/`): Watch together (the friend it opens on, a group of three and every view, filters and orders, a reload, Pick for us, adding a friend's film, suggestions, recent groups, old comparison links, a phone layout, and the ways in from Discover, the Friends tab, profiles and film pages; signed out and with no friends yet), sign-up and sign-in with email, Google, GitHub and Facebook (through the Auth emulator, including connecting GitHub to an existing account), password reset, the privacy page, search and filters, lenses (and the arrows that scroll them with a mouse), filmographies and credit links, the logo, avatar and other links between pages (including pages opened from a link, Back, new tabs and tapping the current tab), where to watch and streaming services (signed out and signed in), Editor's Choice from its row on Discover and the built-in lists to the editor's desk (signed out and signed in), programming Discover's featured lists, lenses and heading and what everyone then sees, infinite scroll, watchlists, the diary (logging, reviews with spoilers, editing and deleting), friends' activity with likes and comments, importing from Letterboxd and IMDb (and importing again), friends and privacy boundaries, finding friends (choosing whether you can be found, contacts, email addresses, the people you follow on GitHub, invite links, and deleted accounts no longer found), layouts at phone, tablet and desktop sizes (including the top bars hiding while scrolling on phones), and a check that the app never violates its Content-Security-Policy, on desktop and on emulated phones. They run in Chromium against the production build, the Firebase emulators and the mock movie API.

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

[DEPLOYMENT.md](DEPLOYMENT.md) covers every step in detail. It also covers Docker and other Node hosts, the full list of environment variables, restricting the Firebase API key, the shared rate limit, rollback, and data migration.

### Native apps

iOS and Android apps are built with EAS Build from the same code: `eas build --profile preview --platform android`, for example. The `android/` and `ios/` folders are generated from `app.json` and are not committed. The app ID is `io.github.jonathanjiwu.eyelevel`; a fork sets its own. See *Native apps* in DEPLOYMENT.md.

The Android app is also published on GitHub: push a tag for the version in `app.json` (`v1.2.0`), and GitHub Actions builds the APK, signs it with the release key and attaches it to a release. See *Android releases on GitHub* in DEPLOYMENT.md, which also covers creating the key.

## Data source

Movie data and images are provided by [TMDB](https://www.themoviedb.org/). This product uses the TMDB API but is not endorsed or certified by TMDB.

Where-to-watch data is provided by [JustWatch](https://www.justwatch.com/) through TMDB. The app credits JustWatch wherever it shows that data, as TMDB's terms require, and links each film to its TMDB watch page for the full list of options.

The TMDB API is free for non-commercial use. Charging for the app, or running ads in it, needs a commercial TMDB licence first.

## License

MIT. See [LICENSE](LICENSE).
