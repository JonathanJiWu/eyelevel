# Tap to open, trailers in the app, a bigger poster: decisions and follow-ups

This is the record of building `docs/superpowers/plans/2026-12-22-swipe-cards-trailers.md` (spec: `docs/superpowers/specs/2026-12-22-swipe-cards-trailers-design.md`). It lists every decision taken on the owner's behalf during the build, with what it costs if it was wrong, so any of them can be overruled.
- The branch merged to `master` at bc764c7. The website deployed it.
- Android 1.2.2 waits for the owner.
- The owner's new icon set (ed112ba) went in mid-build and ships in 1.2.2 too.

## Rulings

| # | Decision | Why | Cost if wrong |
| --- | --- | --- | --- |
| R1 | The mock YouTube search answers 403 (quota exceeded) when its key is `quota-exceeded`. | No film title contains "quota", so the planned trigger could never fire. | One mock branch. |
| R2 | The unit test checks the embed page's CSP hash and its key check. The page's behaviour is tested end to end. | The unit tests have no browser page to run the script in. | None. |
| R3 | The title-bar test asserts that the bar is positioned absolute or fixed, that its background is see-through (alpha < 1), and that the lenses start below it at the top of the page. | "Overlaps the page" was too loose to test. | None. |
| R4 | Model choices: Opus for the trailer layer, the big layout, its review and the final review, and the swipe gesture's review. Sonnet elsewhere. | Cost against accuracy. | Cost only. |
| R5 | The branch was pushed after each task (CI only). `master` was updated only after the final review and green CI. Android 1.2.2 waits for the owner. | Fast-forwarding `master` after green CI was pre-approved. | None. |
| R6 | Focused runs: `node scripts/run-e2e.js <spec> --trace off --project=chromium` (with `SKIP_BUILD=1` to reuse a build) and `npx jest <file> --selectProjects unit`. | One way to run them. | None. |
| R7 | The trailer layer closes when the app goes to the background (Android only). The player handshake repeats every 250 ms until YouTube answers, for up to 10 s. | The web view doesn't pause on Home, so the trailer kept playing with sound. YouTube's own player repeats its handshake the same way. | A little more code. |
| R8 | The card works as an accessible button: TalkBack's double-tap in the app, and Enter or Space on the website. Discover opens trailers without a Vimeo fallback. | A button that can't be pressed is worse than none, and Discover doesn't know a film's Vimeo key. | A few lines. |
| R9 | The card's screen-reader label is the old label plus "opens the film". | The spec gave its wording only as an example, and the runtime and genres were what screen readers already read. | One string. |
| R10 | The old test "beside the card the page scrolls" became "a drag from below the buttons scrolls the page". | An edge-to-edge card leaves no "beside". | One test step. |
| R11 | A new test checks that, at the top of a short phone's page, a finger drag on the lens chips scrolls the page. | Every other scroll test scrolled in code first, so a page you couldn't scroll by touch would have passed. | One test. |
| R12 | The privacy page says what the code sends: the film's title and year, from eyelevel's server, only when TMDB has no trailer. | The spec said "only the title", but the code also sends the year. | One sentence. |
| R13 | The final fix round took the four Important findings, the reviewer's three "fix now" items and five cheap minors. Deciding phones by touch instead of width (M6) and a per-visitor YouTube search budget (M8) were left for later. | The minors shared files with the fixes. M6 and M8 need design work. | A larger final round, or two follow-ups. |
| R14 | Clearing a search keeps the grid. | Going back to the cards would pull someone who clears in order to type a new search out of the field. | One behaviour; easy to switch. |
| R15 | Things only a phone can show go on the phone test (below). Escape inside YouTube's player was accepted; Close and Tab still work. The embed page was checked on production after the merge. iPhone Safari is a note for the owner. | They can't be checked here. | An item surfaces in the phone test. |
| R16 | The final round's new minor points were parked as follow-ups (below). | They fail safe or only affect tests. | A missing trailer for a few titles, or one keyboard annoyance. |

## Checked on production after the merge

- `verify:deploy` passed every check.
- The trailers route answers. Films with a TMDB trailer use it: *The Matrix* gives TMDB's trailers. A film without one uses the YouTube search with the server's key: *Ariel* (1988) found "Aki Kaurismäki's ARIEL – Trailer (1988)". Some films find none and show "No trailer found".
- `/trailer-embed.html` is served as the static page, with its own CSP hash, before any rewrite.
- The new favicon (the artist's 16, 32 and 48 px drawings) is served.

## Phone test for 1.2.2

None of these can be checked off an Android device:

- **Trailers:**
  - autoplay with sound;
  - fullscreen inside the layer;
  - Back during YouTube's fullscreen;
  - the system bars and orientation after closing;
  - pressing Home stops the trailer.
- **Cards:**
  - a plain finger tap opens the film, and the card springs back;
  - TalkBack's double-tap opens the film;
  - flicking the page then touching the card opens nothing;
  - swipes that start on the card's outer edge work.
- **Title bar:** the bar's buttons work: theme and sign-in.
- **Search:** scroll down to "Search movies" under the cards and tap it. The grid must open with its search bar and title bar showing, and typing must go into the field.
- **The new icon:** the launcher icon (round and squircle), the themed icon on Android 13 and later, and the launch screen.
- **iPhone Safari (website):** whether the search field's focus raises the keyboard, and YouTube's autoplay rules.

## Follow-ups

- **Trailer search filtering:** Fixed.
  - match excluded words by their start, so "Reviewed", "Breakdowns", "#DuneReaction", "honestly", "concepts" and "full movies" are caught;
  - stop Unicode normalisation gluing ™, ³ and ½ onto words ("Barbie™" finds no trailer);
  - keep re-release trailers that carry the re-release year.
- **Keyboard focus:** Fixed. The cards/grid switch drops keyboard focus to the top of the page when it changes view, because the switch is drawn in both views (WCAG 2.4.3).
- **Switch and Space:** Space doesn't select a cards/grid choice (Enter does): RN Web's Pressable handles Space only for buttons.
- **Phones by touch (M6):** decide "phone" by a touch screen, not only width, as the spec says. A narrow desktop window keeps its arrows, and a short, wide view (568×320) doesn't get a card taller than the window.
- **YouTube quota (M8):** a per-visitor YouTube search budget. One visitor can spend the day's quota today. Searches then fail to TMDB-only, and nothing is billed.
- **Side arrow:** the touch side arrow can be reached by Tab and has no name. This predates this branch.
- **Flaky-test watch:** the flick-then-tap test needs the page still moving about 25 ms after the finger lifts.

## Deferred minors, with the final review's triage

Fixed in the final round:
- Excluded words matched inside other words and the film's own title.
- Non-Latin titles skipped the title check.
- The swipe cards loaded the small (w500) poster.
- The hint-after-reload test couldn't fail.

Resolved: `siteUrl` returning a bare path. The app's web view refuses a bare path.

Can wait:
- **Trailer server:**
  - The "remembers an answer" test can't fail.
  - The "en" language is hard-coded.
  - `new URL` sits outside the try.
  - No de-duplication of requests in flight.
  - Small test gaps.
- **Player building blocks:**
  - The no-innerHTML check is a regex.
  - A pointless capture group in a test regex.
  - A year of 0 would be sent.
- **Trailer layer:**
  - A dialog nested inside a dialog, `as object` casts, and a generic iframe title.
  - Light-theme buttons on the always-dark layer.
  - A failed load of the embed page ends at "can't play" with no Retry.
  - The window listener re-subscribes each render.
  - An unused "message" glyph in the icon font.
  - The background listener depends on `onClose`.
- **Swipe deck:**
  - The drag-and-back step has no logged failure. The final review showed it can fail.
  - `tapProps` is typed `object | null`.
- **Layout:**
  - `settledBox`'s null case. At HEAD, a missing box times out instead.
  - The 80% colour relies on `#RRGGBB` palettes.
  - "Phone" is inferred from the bleed.
  - The card-size unit test covers only the brief's cases.
  - The static see-through-bar setting is guarded only by a screenshot.
  - The cards view has no heading for screen readers.
- **Search and hint:**
  - The row moves up once after the first swipe.
  - Existing users see the hint once more.
  - The flag is written on every swipe.
  - A blur race in the hand-off. The final round's new "Search movies" control removed it.
  - Compat now checks "under the buttons" instead of "under the bar".
- **Docs:**
  - DEPLOYMENT calls the in-memory cache "the server's" when it's per instance.
  - The privacy text leaves out the query's non-personal words.
