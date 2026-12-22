# Swipe cards: tap to open, trailers in the app, a bigger poster — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On Discover's swipe cards a tap opens the film, a trailer button plays the film's trailer inside eyelevel (found through TMDB, then a YouTube search), and the swipe section is laid out around a big poster; the film page uses the same player.

**Architecture:** A new server module and route rank TMDB's videos and fall back to the YouTube Data API search (cached, key only on the server). A client `TrailerPlayer` layer plays a queue of YouTube embeds — an iframe on the web, a `react-native-webview` showing a small static embed page in the Android app — and skips videos that refuse to play. `SwipeDeck` learns taps and a trailer button; Discover's cards view gets a floating title bar, chips above an edge-to-edge poster, and the search row under the deck.

**Tech Stack:** Expo SDK 58, React Native 0.88, expo-router (API routes), React Native for Web, `react-native-webview` 14.0.1, Jest (unit, mock TMDB server), Playwright (`scripts/run-e2e.js`).

**Spec:** `docs/superpowers/specs/2026-12-22-swipe-cards-trailers-design.md`

## Global Constraints

- `YOUTUBE_API_KEY` is a server environment variable, read only on the server; never an `EXPO_PUBLIC_` variable, never in the repository.
- `YOUTUBE_API_BASE` defaults to `https://www.googleapis.com/youtube/v3`; e2e points it at the mock server.
- Without a key everything works from TMDB alone.
- Embeds use `https://www.youtube-nocookie.com`; the app's web view loads the player from an `https` page on our site (YouTube refuses embeds without a referrer: errors 152/153).
- `react-native-webview` pinned exactly at `14.0.1` (Expo SDK 58's version, published 2026-06-20).
- Trailer queue: YouTube only, keys matching `^[\w-]{11}$`, at most 8, best first.
- Cache-Control: trailers found `public, s-maxage=604800, stale-while-revalidate=86400`; none found `public, s-maxage=86400`; a failed YouTube search is not cached (`no-store`).
- YouTube player error codes that move to the next trailer: 2, 5, 100, 101, 150, 152, 153.
- A tap: moved less than 10 px in each direction, lifted within 400 ms; never during or after a drag.
- Phone layout (`useResponsive().isPhone`, width < 600): card = the window's full width, no side arrows, no rounded corners; height = width × 1.5, shortened so the buttons stay on screen, never below width × 1.25. Bigger screens: up to 520 px wide (was 420), arrows kept.
- Title bar on Discover's cards view: floats over the page, theme background at about 80% opacity, blur behind it on the web, hairline under it; still slides away on scroll.
- A search always shows the grid; tapping the search field in the cards view switches to the grid with the field focused at the top.
- The discovery section under the swipe section (Swipe together hero, Editor's Choice, Friends are saving…) is unchanged.
- Copy: "Trailer" (deck button), "Watch trailer" (film page), "No trailer found", "Search YouTube", "This trailer can't play in eyelevel", "Watch on YouTube", "Watch on Vimeo".
- Android ships in app 1.2.2; publishing waits for the owner. Dependencies pinned exactly, at least two weeks old.

## Review Focus

- Tapping a card while it flies off (or right after a swipe) must not open a film page — test in Task 4.
- Pressing the trailer button with no connection or a server error shows the layer's error state with Retry, never a blank layer — test in Task 3.
- YouTube quota exhausted (HTTP 403) answers TMDB's list (or none) uncached, so the next press can try again — test in Task 1.
- A short phone screen (iPhone SE, 375×667) keeps the card at least width × 1.25, with the page still scrollable from below the card — test in Task 5.
- A `/?q=…` link still opens the grid with the search bar at the top — test in Task 6.

---

### Task 1: Finding trailers on the server

**Files:**
- Create: `src/server/trailers.ts`, `app/api/movie/[id]/trailers+api.ts`
- Modify: `src/types/movies.ts`, `src/server/http.ts` (`CACHE.trailersFound`, `CACHE.trailersNone`), `scripts/mock-tmdb.js`, `scripts/run-e2e.js`
- Test: `tests/unit/trailers.test.ts`

**Interfaces:**
- Produces, in `src/types/movies.ts`: `interface TrailerCandidate { key: string; name: string; type: "Trailer" | "Teaser" | "Clip"; official: boolean; language: string | null; publishedAt: string | null; source: "tmdb" | "youtube" }`; `interface TrailerList { trailers: TrailerCandidate[] }`.
- Produces, in `src/server/trailers.ts`: `rankTmdbVideos(videos: unknown, languages: readonly string[]): TrailerCandidate[]`; `rankYoutubeResults(items: unknown, film: { title: string; year: number | null }): TrailerCandidate[]`; `getTrailers(id: number): Promise<{ trailers: TrailerCandidate[]; cacheable: boolean }>`; `__resetTrailerCache(): void`.
- Produces: `GET /api/movie/:id/trailers` → `TrailerList`. It takes no language parameter: the app's language is English (the server's `TMDB_LANGUAGE`), so "your language and English" means English plus the film's original language.

- [ ] **Step 1: Write the failing tests** in `tests/unit/trailers.test.ts` (route tests start the mock TMDB server as `tests/unit/watch.test.ts` does):
  - `rankTmdbVideos`: an official English "Official Trailer" ranks above a non-official trailer, a teaser and a clip; a "TV Spot", a featurette and a Vimeo video are left out; a key of 10 or 12 characters is left out; with `["ja","en"]` a Japanese official trailer ranks above an English one; among equals the newer `published_at` comes first; at most 8.
  - `rankYoutubeResults` with film `{ title: "Dune: Part Two", year: 2024 }`: keeps "Dune: Part Two | Official Trailer 3" (channel "Warner Bros. Pictures"); drops "Dune Part Two REACTION", "Dune 2 trailer explained", "Dune: Part Two Full Movie", a result without "trailer"/"teaser", and one titled "Wonka | Official Trailer"; decodes `&amp;` and `&#39;` in titles.
  - Route: an even-numbered mock film answers its TMDB trailer first with `Cache-Control: public, s-maxage=604800, stale-while-revalidate=86400`; an odd-numbered film (no TMDB videos) answers the mock YouTube result with `source: "youtube"`; with `YOUTUBE_API_KEY` unset the odd film answers `{ trailers: [] }` with `public, s-maxage=86400`; when the mock search answers 403 the response is `{ trailers: [] }` with `no-store`; a non-numeric id answers 400.
- [ ] **Step 2: Run** `npx jest tests/unit/trailers.test.ts --selectProjects unit`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement.**
  - `getTrailers`: TMDB `/movie/{id}/videos` with `include_video_language=en,<original language>,null` through `tmdbGet` (`TTL.details`); title, year and original language from `getMovieDetails(id)`.
  - When TMDB's list ranks empty and `YOUTUBE_API_KEY` is set: `fetch(${YOUTUBE_API_BASE}/search?part=snippet&type=video&videoEmbeddable=true&maxResults=8&relevanceLanguage=en&q=<title> <year> official trailer&key=…)` with an 8 s timeout. Remember each film's answer in a small in-memory LRU. `cacheable` is false only when that search failed.
  - Route: `handle` + `parseMovieId`, then `json({ trailers }, { cache: trailers.length ? CACHE.trailersFound : cacheable ? CACHE.trailersNone : CACHE.none })`.
  - Mock (`scripts/mock-tmdb.js`):
    - `/3/movie/:id/videos` returns, for even ids, an official "Official Trailer" and a "Teaser" with 11-character keys (e.g. `t` + the id padded to 10 digits, and `s` + the same). Change the `append_to_response=videos` keys the same way.
    - `/youtube/v3/search` (checked before the `/3/` guard) requires `key=test-youtube-key` and returns two items: one "<title> (<year>) Official Trailer" from "Mock Pictures" with an 11-character id, and one "<title> REACTION". `?q=` containing `quota` answers 403.
  - `scripts/run-e2e.js`: the app server gets `YOUTUBE_API_BASE=http://127.0.0.1:4010/youtube/v3` and `YOUTUBE_API_KEY=test-youtube-key`.
- [ ] **Step 4: Run** the Step 2 command, then `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Trailers: TMDB's videos ranked, then a YouTube search, cached"`

### Task 2: The player's building blocks

**Files:**
- Create: `src/lib/trailers.ts`, `src/hooks/useTrailers.ts`, `public/trailer-embed.html`
- Modify: `src/lib/api.ts` (`moviesApi.trailers`, export `siteUrl`), `server/csp.js` (frame-src), `package.json` and `package-lock.json` (`react-native-webview` 14.0.1)
- Test: `tests/unit/trailerQueue.test.ts`, `tests/unit/csp.test.ts`

**Interfaces:**
- Consumes: `TrailerList`, `TrailerCandidate` (Task 1).
- Produces, in `src/lib/trailers.ts`:
  - `ADVANCE_ERRORS: readonly number[]`
  - `nextTrailer(queue: readonly TrailerCandidate[], failed: ReadonlySet<string>): TrailerCandidate | null`
  - `parsePlayerMessage(data: unknown): { kind: "ready" } | { kind: "ended" } | { kind: "error"; code: number } | null`
  - `embedUrl(key: string, origin: string): string`
  - `watchUrl(key: string): string`
  - `youtubeSearchUrl(title: string, year: number | null): string`
  - `vimeoUrl(key: string): string`
- Produces, in `src/lib/api.ts`: `moviesApi.trailers(id: number, signal?: AbortSignal): Promise<TrailerList>` (30-minute client cache, only for non-empty lists); `siteUrl(path: string): string`.
- Produces, in `src/hooks/useTrailers.ts`: `useTrailers(movieId: number | null): { status: "idle" | "loading" | "ready" | "error"; trailers: TrailerCandidate[]; retry: () => void }`.
- Produces: `public/trailer-embed.html?v=<key>`, a page that embeds the key and relays player events to `window.ReactNativeWebView.postMessage` as `{ kind, code? }` JSON.

- [ ] **Step 1: Write the failing tests:**
  - `nextTrailer` returns the first key not in `failed`, then `null`.
  - `parsePlayerMessage` reads YouTube's `{"event":"onError","info":150}` as `{ kind: "error", code: 150 }`, `onStateChange` info 0 as `ended`, `onReady` as `ready`, and anything else (including non-JSON and other origins' shapes) as `null`.
  - `embedUrl("abcdefghijk", "https://eyelevel-pi.vercel.app")` equals `https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=https%3A%2F%2Feyelevel-pi.vercel.app`.
  - `ADVANCE_ERRORS` equals `[2, 5, 100, 101, 150, 152, 153]`.
  - `public/trailer-embed.html`: its meta CSP's `script-src` hash equals the sha256 of its inline script. It creates the iframe only for a `v` matching `^[\w-]{11}$`.
  - `csp.test.ts`: `frame-src` includes `https://www.youtube-nocookie.com`.
- [ ] **Step 2: Run** `npx jest tests/unit/trailerQueue.test.ts tests/unit/csp.test.ts --selectProjects unit`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The player events come from the iframe's `postMessage` messages, after the page posts YouTube's handshake `{"event":"listening","id":1,"channel":"widget"}` to the iframe on its load event. Only messages whose origin is `https://www.youtube-nocookie.com` count. No YouTube script loads in our pages.
  - `trailer-embed.html` has a meta CSP of `default-src 'none'; frame-src https://www.youtube-nocookie.com; script-src 'sha256-…'; style-src 'unsafe-inline'`. It's served as a static file, outside the CSP hook.
  - Install the web view with `npm install --save-exact react-native-webview@14.0.1`.
- [ ] **Step 4: Run** the Step 2 command, then `npm test`, `npm run typecheck` and `npm run lint`. Expected: PASS. CI's Android build, which runs because `package.json` changed, then compiles the new native module.
- [ ] **Step 5: Commit** `git commit -m "Trailers: the queue, player events, the embed page and the app's web view"`

### Task 3: The trailer layer, and the film page's Watch trailer

**Files:**
- Create: `src/components/trailers/TrailerPlayer.tsx`, `src/components/trailers/TrailerFrame.tsx` (web: iframe), `src/components/trailers/TrailerFrame.native.tsx` (`WebView` of `siteUrl("/trailer-embed.html?v=<key>")`)
- Modify: `app/movie/[id].tsx` ("Watch trailer" opens the layer for every film)
- Test: `e2e/trailers.spec.ts` (new)

**Interfaces:**
- Consumes: Task 2's `src/lib/trailers.ts` functions, `useTrailers`, `siteUrl`.
- Produces:
  - `TrailerPlayer({ film, onClose }: { film: { id: number; title: string; year: number | null; vimeoKey?: string | null } | null; onClose: () => void })`. It is visible when `film` is set.
  - `TrailerFrame({ videoKey, onError, onEnded }: { videoKey: string; onError: (code: number) => void; onEnded?: () => void })`.
- testIDs: `trailer-layer`, `trailer-frame`, `trailer-close`, `trailer-fullscreen`, `trailer-watch-youtube`, `trailer-empty`, `trailer-search-youtube`, `trailer-watch-vimeo`, `trailer-error`, `trailer-retry`, `trailer-failed`.

- [ ] **Step 1: Write the failing browser tests** in `e2e/trailers.spec.ts`:
  - On an even-numbered film's page, "Watch trailer" opens `trailer-layer`. `trailer-frame`'s iframe `src` starts with `https://www.youtube-nocookie.com/embed/<the mock's 11-character trailer key>?autoplay=1`.
  - Escape closes the layer, and so does `trailer-close`.
  - On an odd-numbered film's page, the frame plays the mock YouTube result's key.
  - A simulated player error moves to the next key. To simulate it, dispatch on `window` a `MessageEvent` with `origin` `https://www.youtube-nocookie.com`, `source` the iframe's `contentWindow` and `data` `{"event":"onError","info":150}`. When the queue runs out, `trailer-failed` shows with `trailer-watch-youtube`.
  - With the trailers route failing (`page.route` answering 500), `trailer-error` and `trailer-retry` show, and Retry with the route restored plays.
  - `/trailer-embed.html?v=abcdefghijk` holds an iframe whose src is that key's embed URL. `?v=<script>` holds none.
- [ ] **Step 2: Run** `node scripts/run-e2e.js e2e/trailers.spec.ts --trace off`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The layer is a React Native `Modal`. The player is 16:9 across the width, up to 960 px.
  - Fullscreen: on the web, `requestFullscreen` on the frame's container; in the app, the web view's own fullscreen (`allowsFullscreenVideo`).
  - Closing unmounts the frame, so the video stops. Android's back button closes the layer (`Modal` `onRequestClose`).
  - The app's `WebView` sets `allowsFullscreenVideo`, `allowsInlineMediaPlayback` and `mediaPlaybackRequiresUserAction={false}`, and reads the embed page's events in `onMessage`.
  - "Watch on YouTube" and "Search YouTube" open outside with `Linking.openURL`. So does "Watch on Vimeo", which shows when the queue is empty and the details list a Vimeo trailer.
- [ ] **Step 4: Run** the Step 2 command and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Trailers play in a layer inside eyelevel, on the film page too"`

### Task 4: Tap the card to open the film; the trailer button

**Files:**
- Modify: `src/components/swipe/SwipeDeck.tsx`, `src/components/movies/ExploreDeck.tsx`, `src/lib/swipeGesture.ts` (`isTap`)
- Test: `tests/unit/swipeGesture.test.ts`, `e2e/explore.spec.ts`, `e2e/compat.spec.ts`

**Interfaces:**
- Consumes: `TrailerPlayer` (Task 3).
- Produces:
  - `isTap(dx: number, dy: number, ms: number): boolean` in `swipeGesture.ts`.
  - `SwipeDeck` props: `onTap?: (film: RoundFilm) => void` and `onTrailer?: (film: RoundFilm) => void`. These replace `onOpen` and its "Details" button; rounds pass neither.
  - The trailer button has the label "Trailer", the icon `play-circle-outline` and testID `${id}-trailer`. Discover's is `explore-trailer`.

- [ ] **Step 1: Write the failing tests:**
  - `isTap`:
    - `(0,0,120)` and `(9,-9,399)` are taps;
    - `(10,0,100)`, `(0,10,100)` and `(3,3,400)` are not.
  - `explore.spec.ts` (desktop mouse):
    - a click on the card's middle opens `/movie/<top film id>`;
    - a drag of 60 px and back doesn't;
    - `explore-trailer` opens `trailer-layer` for the top film.
  - `compat.spec.ts` (Pixel 7 touch):
    - a touch tap on the card opens the film;
    - a tap 100 ms after a left swipe's touchEnd doesn't open the next film's page (Review Focus).
- [ ] **Step 2: Run** `npx jest tests/unit/swipeGesture.test.ts --selectProjects unit`, then `node scripts/run-e2e.js e2e/explore.spec.ts e2e/compat.spec.ts --trace off --project=chromium`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `Deck` records the grant time. On release, a non-swipe that `isTap` accepts calls `onTap` (read from `latest`); never while `busy` or `!dragging`.
  - The card becomes an accessible button ("<title>, <year>, opens the film") when `onTap` is set.
  - Discover passes `onTap` = open the film's page and `onTrailer` = show `TrailerPlayer` for it.
- [ ] **Step 4: Run** the Step 2 commands and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Swipe cards: a tap opens the film; the trailer button replaces Details"`

### Task 5: The swipe section around a big poster

**Files:**
- Modify: `src/components/AppChrome.tsx` (`TabHeader` floating), `app/(tabs)/_layout.tsx` (pass the option through), `app/(tabs)/index.tsx` (header option, chips above the deck, no heading in the cards view, full-bleed deck on phones), `src/components/movies/ExploreDeck.tsx` (`exploreCardSize`), `src/components/swipe/SwipeDeck.tsx` (no arrows and square corners on phones)
- Test: `tests/unit/exploreCardSize.test.ts`, `e2e/compat.spec.ts`

**Interfaces:**
- Produces:
  - `exploreCardSize(width: number, maxHeight: number, fine: boolean, phone: boolean): { width: number; height: number }`.
  - `TabHeader({ floating }: { floating?: boolean })`.
  - `SwipeDeck` prop `fullBleed?: boolean`: no side arrows and no rounded corners.
  - Discover sets `navigation.setOptions({ headerTransparent: view === "cards" && !searching })`. The layout passes `header: (props) => <TabHeader floating={props.options.headerTransparent} />`.

- [ ] **Step 1: Write the failing tests:**
  - `exploreCardSize`, phones:
    - `(412, 900, false, true)` → `{ width: 412, height: 618 }`;
    - `(412, 560, false, true)` → `{ width: 412, height: 560 }`;
    - `(375, 400, false, true)` → `{ width: 375, height: 469 }`, never below width × 1.25.
  - `exploreCardSize`, bigger screens: `(1000, 900, true, false)` → width 520, height 780.
  - `compat.spec.ts`, Pixel 7:
    - `explore-card`'s box spans x 0 to the viewport width;
    - the lens row's bottom is within 16 px above the card's top;
    - the title bar (`role=banner`) has a background alpha below 1 and overlaps the page (the page starts under it at scroll 0);
    - `explore-arrow-left` isn't shown.
  - `compat.spec.ts`, iPhone SE (375×667): the card's height is at least 1.25 × its width, and a drag up from below the buttons scrolls the page (Review Focus).
- [ ] **Step 2: Run** `npx jest tests/unit/exploreCardSize.test.ts --selectProjects unit` and `node scripts/run-e2e.js e2e/compat.spec.ts --trace off --project=chromium`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Floating `TabHeader`: absolutely positioned, theme background at about 80% opacity (a `backdropFilter: blur(12px)` style on the web), hairline under it, still inside `AutoHideBar`.
  - The cards view's content gets top padding = header height + top inset.
  - On phones the deck takes the window width, breaking out of the content padding. The chips and everything else keep their padding.
- [ ] **Step 4: Run** the Step 2 commands, then the existing Discover e2e (`e2e/discover.spec.ts`, `e2e/explore.spec.ts`, `e2e/smoke.spec.ts`). Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Discover: a floating title bar, chips over an edge-to-edge poster"`

### Task 6: Search under the deck; the explaining line after the first swipe

**Files:**
- Modify: `app/(tabs)/index.tsx` (search row placement), `src/components/movies/ExploreDeck.tsx` (note), `src/hooks/useExplore.ts` and `src/lib/exploreStore.ts` (`hasSwiped`)
- Test: `e2e/explore.spec.ts`, `e2e/discover.spec.ts`

**Interfaces:**
- Produces:
  - `useExplore().hasSwiped: boolean`. It is persisted under `eyelevel.explore.swiped`, set on the first `like` or `pass`, and loaded with the rest.
  - `loadHasSwiped(): Promise<boolean>` and `saveHasSwiped(): Promise<void>` in `exploreStore.ts`.

- [ ] **Step 1: Write the failing tests:**
  - `explore.spec.ts`, cards view:
    - the search field (`TextField` "Search movies") and Filters sit below `explore-pass` and above the Swipe together hero;
    - tapping the field shows `movie-grid`, with the field at the top and focused;
    - typing "inception" shows its results there.
  - `explore.spec.ts`, the line:
    - "Right keeps a film on this device…" shows before the first swipe and is gone after it, also after a reload;
    - signed out, after a right swipe "1 film kept on this device" and `explore-sign-in` still show;
    - signed in, `explore-my-lists` still shows after a swipe.
  - `discover.spec.ts`: `/?q=inception` opens the grid with the search bar at the top (Review Focus).
- [ ] **Step 2: Run** `node scripts/run-e2e.js e2e/explore.spec.ts e2e/discover.spec.ts --trace off --project=chromium`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - In the cards view, the existing search row (field, `ViewSwitch`, Filters) renders under the deck, outside `AutoHideBar`, before the hero.
  - The field's `onFocus` there calls `chooseView("grid")` without clearing the input. A layout effect focuses the top field once the grid shows.
  - The grid view keeps the row at the top as today.
- [ ] **Step 4: Run** the Step 2 command and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Discover: search and filters under the cards; the swipe hint goes after a first swipe"`

### Task 7: Privacy text, documentation, version 1.2.2 and the whole branch

**Files:**
- Modify: `app/privacy.tsx`, `docs/FEATURES.md`, `docs/DEVELOPMENT.md`, `DEPLOYMENT.md`, `app.json` (`version` 1.2.2), the Android version code (wherever 10201 is set), `e2e/smoke.spec.ts`
- Create: `release-notes/1.2.2.md`

- [ ] **Step 1: Write the failing test:** `smoke.spec.ts` checks that `/privacy` has a "Trailers" section containing "YouTube" and "privacy-enhanced".
- [ ] **Step 2: Run** `node scripts/run-e2e.js e2e/smoke.spec.ts --trace off --project=chromium`. Expected: FAIL.
- [ ] **Step 3: Write.**
  - The privacy section, in the spec's words.
  - Docs in each file's style. `DEPLOYMENT.md`'s steps for the YouTube key: enable the YouTube Data API v3, create a key restricted to it, add `YOUTUBE_API_KEY` on Vercel for Production and Preview.
  - `release-notes/1.2.2.md` in the 1.2.1 file's style, with bullets for tap to open, trailers and the bigger poster, plus today's swipe fix: "a swipe on a card no longer scrolls the page".
  - Bump the version to 1.2.2 (code 10202).
- [ ] **Step 4: Run everything:** `npm run typecheck && npm run lint && npm test && npm run test:rules && npm run test:e2e`. Expected: all pass.
- [ ] **Step 5: Commit** `git commit -m "Trailers and the bigger poster: privacy text, docs, version 1.2.2"`
