# Swipe cards: tap to open, trailers in the app, a bigger poster

Design, 2026-12-22. The owner approved the approach and design below in conversation: "go with
the YouTube search fallback, run with it". They added the layout of the swipe section, and that
the discovery section under it stays as it is.

## Why

Discover opens on the swipe cards, and the poster should be the focus of the screen. Opening a
film should take one tap. A trailer should play without leaving eyelevel.

## Goals

1. **Tap to open.** A tap on the card (its poster, title or short description) opens the film's
   page. A drag still swipes.
2. **Trailer button.** The "!" button under the card (Details today) becomes a trailer button.
   It plays the film's trailer in a layer over the screen, inside eyelevel, with fullscreen. It
   works on the website and in the Android app.
3. **Finding trailers.** The app builds a ranked queue of the film's YouTube videos from TMDB. When
   TMDB lists none, it searches YouTube. If a video won't play inside the app, the next one plays.
4. **The swipe section's layout** (Discover's cards view), top to bottom:
   - The title bar (wordmark, theme switch, profile or Sign in) floats over the page, half
     transparent.
   - The lens chips sit directly above the poster.
   - On phones, the poster runs the full width of the screen, edge to edge.
   - The buttons under it are undo, pass, like and trailer.
   - Under the buttons, at the bottom of the swipe section, come the search field, the cards and
     grid switch and Filters. These sit at the top today.
   - The discovery section follows (Swipe together, Editor's Choice, Friends are saving and the
     rest). It scrolls, works and is laid out exactly as before.
5. **The film page.** Its "Watch trailer" button uses the same player and looks the trailer up the
   same way, so it shows for every film.

## Non-goals

- Swipe together's round cards get neither tap to open nor a trailer button; nobody asked for
  them there. The shared deck component must keep rounds working as today.
- The grid view stays as it is, with search at the top.
- The other tabs' title bars stay as they are.
- Vimeo trailers keep opening outside the app. The in-app queue holds YouTube videos only.
- No downloading or storing of video.

## Anti-goals: these would make it a failure even if it works

- Swiping gets worse. A tap must never fire during or after a drag. Dragging out and back to the
  middle is still "not yet", and it never opens the film.
- Scraping YouTube's pages. Only the official YouTube Data API is used.
- The YouTube key reaching the browser, the app or the repository.
- Sound playing before the person asks for a trailer.
- Anything breaking without the key: everything works with TMDB alone.
- The discovery section under the swipe section changing.

## Constraints

- **Stack:** Expo SDK 58 and React Native 0.88 with expo-router. The website is the server-rendered
  React Native for Web build on Vercel, with a Content-Security-Policy written by
  `server/csp.js`. The Android app is built in CI (`.github/workflows/android.yml`). TMDB is
  reached only through our server (`src/server/tmdb.ts`, `tmdbGet` with caching).
- **Dependencies:** pinned exactly, and at least about two weeks old. The Android player needs
  `react-native-webview`: the version `npx expo install` picks for SDK 58. It is a native module,
  so the Android part ships in app version 1.2.2. That release waits for the owner, as every
  release does. The website gets everything when `master` is updated.
- **The YouTube key:**
  - It is a server environment variable, `YOUTUBE_API_KEY`, set on Vercel and read only by the
    server. It is never an `EXPO_PUBLIC_` variable.
  - The owner creates it: a Google Cloud API key with the YouTube Data API v3 enabled, restricted
    to that API.
  - The quota is 10,000 units a day, and a search costs 100 units, so about 100 searches a day.
    That's why each film's answer is cached and searches run only when someone presses the
    trailer button.
- **Embeds need an origin.** YouTube's embedded player refuses to play without a referring page
  (error 152 or 153, "video player configuration"). So the Android web view must load the player
  from an `https` page on our site, not from inline HTML with no origin. Embeds use YouTube's
  privacy-enhanced domain, `www.youtube-nocookie.com`.
- **Security policy:** the CSP allows frames from `https://www.youtube-nocookie.com`, and only
  what else the chosen player approach needs.
- **Tests without the internet.** The end-to-end tests run against a mock TMDB
  (`scripts/mock-tmdb.js`), which already returns videos for even-numbered film ids.
  - Add a mock YouTube search beside it, and point the server at it with a `YOUTUBE_API_BASE`
    variable. The default is `https://www.googleapis.com/youtube/v3`.
  - Tests check the queue, the layer and the embed address, not actual playback.
- **The deck already takes every touch.** Since commit 3838ebe, a touch that starts on the card is
  the card's from the start. Tap versus drag is decided in `SwipeDeck`.
- **Old app versions** are unaffected: the trailer endpoint is new, and the movie API doesn't
  change.

## Approaches considered

**Where trailers come from:**

| Option | Trade-off | Decision |
| --- | --- | --- |
| (a) TMDB's video list only | No setup, but misses some films | Rejected |
| (b) TMDB first, then the YouTube Data API search | Needs the owner's free key and has a daily quota | **Chosen by the owner** |
| (c) Scraping YouTube's search pages without a key | Against YouTube's terms, and breaks often | Rejected |

**How trailers play:**

| Option | Trade-off | Decision |
| --- | --- | --- |
| (1) Open YouTube outside the app (today) | Simple, but not "in the app" | Rejected |
| (2) YouTube's embedded player: an iframe on the website, a web view in the Android app | One player everywhere, fullscreen included | **Chosen** |
| (3) A native YouTube SDK | Google deprecated the Android Player API | Rejected |

**Layout:** as the owner specified (Goals 4).

## Design

### Tap to open

- **What counts as a tap.** In `src/components/swipe/SwipeDeck.tsx`, a touch is a tap when it
  lifts having moved less than 10 px in each direction, within 400 ms. A tap calls a new prop,
  `onTap(film)`. Discover passes "open this film's page"; rounds pass nothing, so nothing
  changes there.
- **Drags never count**, including a drag out and back to the middle.
- **Mouse.** On the website a mouse click works the same way.
- **Screen readers.** When `onTap` is set, the card is announced as a button (for example
  "Dune: Part Two, 2024, opens the film") and activates on the screen reader's tap.

### The trailer button

- It replaces the "!" (Details) button in Discover's deck: a play icon labelled "Trailer",
  test id `explore-trailer`.
- Pressing it opens the trailer layer for the top card's film.
- It is always enabled. The queue is fetched when it's pressed, not for every card, so swiping
  through cards spends no YouTube searches.

### Finding trailers (server)

New endpoint, `GET /api/movie/[id]/trailers?lang=<language>`. It returns
`{ trailers: [{ key, name, type, official, language, publishedAt, source }] }`, best first, at
most 8. `source` is `"tmdb"` or `"youtube"`.

1. **TMDB.** Call `/movie/{id}/videos` with `include_video_language=<lang>,en,null`, through
   `tmdbGet` and its caching.
   - Keep YouTube videos whose key matches `^[\w-]{11}$`.
   - Score them: a Trailer above a Teaser above a Clip, and other types left out. Rank higher an
     official video, the person's language (then English), and a name with "official trailer".
     Rank lower a name that says "TV spot", "reaction", "review", "trailer 2" or later.
   - Among equals, the newest first. Drop duplicates.
2. **YouTube, only when TMDB has none and `YOUTUBE_API_KEY` is set.** Call `search.list`:
   - Parameters: `part=snippet`, `type=video`, `videoEmbeddable=true`, `maxResults=8`,
     `relevanceLanguage=<lang>`, and `q` = "<title> <year> official trailer". The title and year
     come from TMDB's details, which are cached.
   - **Parse each result.** Decode HTML entities in the title. Require "trailer" or "teaser".
     Require most of the film's title words (lowercased, accents and punctuation stripped, small
     words like "the" ignored).
   - **Rank them.** Prefer the release year in the title, or a publish date within a year of the
     release. Prefer "official", and channels named like studios or trailer channels ("Pictures",
     "Studios", "Films", "Entertainment", "Trailers").
   - **Leave out** anything that says reaction, review, explained, breakdown, fan made, concept,
     parody, full movie, ending, scene or honest.
   - Keep the best few that pass a minimum score.
3. **Caching and limits.**
   - Answers are kept in the server's memory and sent with
     `Cache-Control: public, s-maxage=604800, stale-while-revalidate=86400` when trailers were
     found, or `s-maxage=86400` when none were. Errors aren't cached.
   - The route is rate-limited like the other API routes.
   - Only the film's title and year go to YouTube, never anything about the person.
4. **Without the key**, step 2 is skipped and the answer is TMDB's alone.

### The trailer layer (client)

A new `TrailerPlayer` in `src/components/trailers/`.

- **Layout:** a layer over the whole screen (a React Native `Modal` on a dark background) with the
  film's title, Close, the player at 16:9 across the width (centred, up to about 960 px wide on
  big screens), "Watch on YouTube" and Fullscreen.
- **Loading:** a `useTrailers(movieId)` hook fetches the queue, with a spinner while it loads.
  - With an empty queue, it says "No trailer found" and offers "Search YouTube", which opens
    YouTube's search for the film outside the app.
- **Playing:** the first video plays as soon as the layer opens, since the tap on the button is
  the person asking for it.
  - On a player error (YouTube codes 2, 5, 100, 101, 150, 152, 153), the next video in the queue
    plays.
  - When all of them fail, the layer says "This trailer can't play in eyelevel" and offers
    "Watch on YouTube" for the best one.
- **On the website:** an iframe of
  `https://www.youtube-nocookie.com/embed/<key>?autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=<site>`.
  - It has `allow="autoplay; encrypted-media; picture-in-picture; fullscreen"` and
    `allowFullScreen`.
  - Player events (errors, ended) are read from the iframe's `postMessage` messages, without
    loading YouTube's script into our page. If the builder needs YouTube's IFrame API script
    instead, the CSP's `script-src` gains what it needs.
- **In the Android app:**
  - `react-native-webview` opens a small embed page that the website serves (a route such as
    `/trailer-embed?v=<key>`). It holds the YouTube iframe and passes its events to the app
    through `window.ReactNativeWebView.postMessage`. That gives the player the `https` origin
    YouTube requires.
  - The web view sets `allowsFullscreenVideo`, `allowsInlineMediaPlayback` and
    `mediaPlaybackRequiresUserAction={false}`.
  - The app already allows any screen orientation, so fullscreen can turn sideways.
- **Closing:** Close, Android's back button or Escape on the website closes the layer. Closing
  stops the video.
- **Used by** Discover's trailer button and the film page's "Watch trailer".
- **The film page's "Watch trailer"** shows for every film and looks the trailer up when pressed
  (TMDB, then the YouTube search), the same as the deck.
  - When nothing is found and TMDB's details list a Vimeo trailer, the empty state offers
    "Watch on Vimeo".
  - My call after the builder check: otherwise a film could have a trailer in the deck but none on
    its own page. Looking a trailer up whenever a page loads would spend the 100-a-day search
    quota.

### The swipe section's layout (Discover, cards view)

Top to bottom, for phones. Bigger screens are noted where they differ.

1. **Title bar.**
   - It floats over the page instead of taking space, on the theme's background colour at about
     80% opacity, with a blur behind it on the website and a hairline under it.
   - It still slides away while scrolling down, as it does now.
   - At rest the page starts just under it, so nothing is hidden. Content passes under it when
     you scroll.
   - This is on Discover's cards view only.
2. **Lens chips** (`LensRow`), directly above the poster. In the cards view, the heading that
   bigger screens show between the chips and the deck goes, as on phones; the active chip shows
   the lens.
3. **The deck.**
   - On phones (a touch screen narrower than 600 px), the card is the screen's full width, with no
     side margins, no side arrows and no rounded corners.
   - Its height is the width × 1.5, made shorter if needed so the buttons stay on screen. It is
     never shorter than the width × 1.25; on very short screens the buttons go below the fold
     instead. A shorter card crops the poster (cover) rather than narrowing.
   - On bigger screens and with a mouse, the card is as today but up to 520 px wide instead of
     420, and keeps its side arrows.
4. **Buttons:** undo, pass, like, trailer.
5. **The line about what the swipes do** ("Right keeps a film on this device until you sign in.
   Left skips it." and its signed-in versions) shows until this device's first swipe on Discover,
   then goes.
   - Only that explaining line goes. The messages that follow a swipe stay as they are today:
     signed out, "1 film kept on this device…" with its Sign in button; signed in, the My lists
     button.
   - My call after the builder check: those messages carry information people need, such as their
     saves being only on this device.
6. **Search and filters.**
   - The search field, the cards and grid switch and Filters (the row that's at the top today)
     sit here, under the buttons, in the cards view. They don't slide away here.
   - A search still shows the grid, as today (`docs/FEATURES.md`: "A search always shows the
     grid"; `e2e/explore.spec.ts` tests it).
   - So that typing never loses the field, tapping the search field in the cards view switches to
     the grid at once. The search bar is then back at the top, as the grid has it, with the field
     focused and the keyboard up.
   - Filters and the switch work from their new place as they do today.
   - My call after the builder check: today any search switches to the grid
     (`showGrid = searching || view === "grid"`). A field inside the cards view would vanish
     mid-typing when the grid replaced the cards.
7. **The discovery section** (Swipe together, Editor's Choice, Friends are saving and the rest)
   follows, laid out and working exactly as before.

### Privacy and documentation

- **Privacy page:** a short "Trailers" section. Trailers play in YouTube's privacy-enhanced player.
  When you play one, YouTube (Google) receives your device's IP address and may store data under
  Google's privacy policy. Finding a trailer sends only the film's title to YouTube.
- **Documentation:** `docs/FEATURES.md` and `docs/DEVELOPMENT.md` describe the changes.
  `DEPLOYMENT.md` says how to create the YouTube key and add `YOUTUBE_API_KEY` on Vercel.

### Release

The Android app needs version 1.2.2 for the new native module, with release notes. Publishing it
waits for the owner. The website gets everything when `master` is updated, after green CI.

## Left to the builder

- The exact scoring weights and thresholds, unit-tested with realistic titles and video lists.
- Reading the web player's events through `postMessage`, or through YouTube's IFrame API script.
- The embed page's route and how the app's web view loads it.
- Visual details within the layout above: sizes, the blur, spacing.
- How the layer looks on wide screens.

## Owner action

Create the YouTube Data API key and add it as `YOUTUBE_API_KEY` on Vercel, following
`DEPLOYMENT.md`. Until then, trailers come from TMDB alone.
