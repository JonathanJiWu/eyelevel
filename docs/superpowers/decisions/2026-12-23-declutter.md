# The declutter: decisions and remaining issues

This is the record of building `docs/superpowers/plans/2026-12-23-declutter.md` (spec: `docs/superpowers/specs/2026-12-23-declutter-design.md`, whose last section, "The change list", the owner approved). It lists every decision taken on the owner's behalf during the build, with what it costs if it was wrong, so any of them can be overruled. Then the issues that remain, the phone test for Android 1.2.3, and the small follow-ups the reviews left.
- Built in eleven tasks on the branch. The card-swiping parts (Discover's cards view, Swipe together's round while swiping, the pick page's deck) are pixel-identical to the build before the declutter: the frozen guard compares 28 regions, every channel of every pixel, on a Pixel 7, an iPhone SE and a computer, in both themes, and the files only they use show no diff.
- Exactly four bottom tabs: Discover, Together ("Watch together" from 600 px), My Lists, Friends. The profile opens from the picture at the top right.
- The website gets the change at merge. Android 1.2.3 (not yet released) carries it, with no version bump.

## Rulings

Before and during the build. D1–D4 are also in the spec's change list (its section 7).

| # | Decision | Why | Cost if wrong |
| --- | --- | --- | --- |
| D1 | On Discover's cards view, the frozen frame runs from the lens pills down to and including the search row (search, view switch, Filters) and On my services. The audit's "Filters as an icon button on phones" was dropped. | The row was built with the swipe section, and the owner's exclusion is "do not modify, redesign, refactor, or otherwise alter". | On the smallest phones the search field over the cards stays cut to "S…". |
| D2 | Swipe together's round while swiping is frozen whole: its header row, the people, the deck and its controls, and the invite panel. | The same exclusion. | One heading ("Get everyone in") stays. |
| D3 | Frozen code isn't changed, even invisibly. | The same exclusion. | The lens pills keep `aria-selected` (a pressed state wants `aria-pressed`) and their 36 px targets until the owner says. |
| D4 | Shared parts keep their exact look in frozen regions, proved by comparing the regions with shots of the old build, pixel by pixel. | So the restyle can't leak into what the owner excluded. | Some duplicated styling: the old looks live on in one file for the frozen regions. |
| D5 | The About block keeps the developer's own three paragraphs, word for word (the plan had condensed them into two rewritten sentences). | They're the owner's voice: the declutter changes their layout, never their words. | A longer About block at the bottom of the sign-in pages and the profile. |
| D6 | The pick page's "Finish whenever you like…" line under the deck stays as it is. | Like Discover's line under its deck, it belongs to the frozen cards view. | One mono sentence stays there. |
| D7 | The pick page's cards view stays as it is above and below the deck: its header text, the row with the view switch and Finish, the progress and the line under it. | The guard showed anything above a frozen region must keep its height: a 10 px taller Finish moved the deck and failed six shots. | Over the pick cards, the "sent you" eyebrow stays, and Finish stays 34 px high with a ~1.4:1 edge (it's 48 px Main in the other views). |
| D7a | Covered by D7: the Finish over the pick cards keeps its 34 px look and goes on the remaining issues. | A 44 px Finish moves the deck (the guard proves it). | Finish over the pick cards stays under 44 px and 3:1 until the owner says. |
| PF1 | Task 2 wrote Quiet and Secondary under the old variant names (`ghost`, `outline`), which Task 3's aliases then drew in the new looks. | Task 2 ran before the new names existed. | None. Task 11 renamed what was left. |
| PF2 | Between Tasks 9 and 10, the diary page's Import control kept its old test id; Task 10 renamed it `open-import` and moved the test with it. | The tasks ran in that order. | None. |
| P1 | Model choices: Opus for the guard, navigation, shared parts, verification and the final review; Sonnet for the screens. | Cost against accuracy. | Cost only. |
| P2 | The owner could answer the review page's "Yours to decide" list at any time: tasks not yet run would be edited first, finished work changed in a follow-up commit. | The owner had seen the change list once. | A follow-up commit, if an answer came late. |
| P3 | The branch was pushed after each task (CI). `master` is fast-forwarded only after the final review and green CI. | Pre-approved by the owner. | None. |
| T1-a | The guard compares every channel of every pixel itself, beside Playwright's comparison (kept for its diff image). | Playwright's comparison leaves out pixels it takes for anti-aliasing, which a fraction-of-a-pixel move touches first; the spec says pixel by pixel. | A little more guard code. |
| T1-b | The guard sets up its data through the app's own flows; a task that broke them would fix the guard in the same commit. | Test ids and flows are kept by the plan anyway. | A later task might need to touch the guard (none did). |
| PF3 | The end-to-end helpers print page and console errors as they happen, not only when a test ends. | A blank-page flake had come back twice with no evidence. | A few lines in the shared helpers. |
| PF4 | TMDB's logo link is a 44 × 44 target. | It's on the sign-in pages now, and the 44 px rule covers image links. | One shared component outside its task's list. |
| T3-a | The filter chips under the search row keep their × and show no check when chosen. | They're "remove this filter" actions; a check in place of the × would hide the action. | None. |
| PF5 | The page edge, the card's padding and a page title's size take one value at every width (16, 16, 36/40), dropping the 24 px desktop values. | The server draws pages before it knows the window's width, so width-based values drew desktop sizes on phones and jumped after load. Discover already kept 16 on desktop. | Desktop pages keep 16 px edges and card padding, where the change list said 24. |
| PF6 | For one task, the film page's save button had a fixed width of 210, until the new save button replaced it. | CI's fonts made the button change width as it went from "Add to watchlist" to "In 1 list", which moved the buttons after it. | A film-page line in one task's diff. |
| T4-a | The Editor's Choice shelf's descriptive paragraph under its tagline was cut. | The change list says the tagline is "its line", and the owner saw exactly that. | The shelf's longer description is gone. |
| PF7 | A sheet's first focus lands inside it (its title or first control), never on the invisible backdrop. | Every sheet and the new menus depend on it for keyboard and screen-reader use. | None known. |
| PF8 | The swipe test's out-and-back drag lets go only once the finger is still (a pause past the deck's 80 ms "still" time). The swipe code is unchanged. | In CI's iPhone Safari engine, a release handled before the back moves counted as a like. The test's own comment describes a still release. | The test no longer covers letting go immediately after a fast return, which the deck's momentum rules may fairly count as a flick. |
| PF9 | The tests ignore WebKit's message for Firestore's long-poll requests being cut off between pages, but only when both the address and the wording match. | Known noise, not something a person sees; CI must be green. | A few lines in the shared helpers. |
| PF10 | An uncaught page error is ignored only for that Firestore message; console errors keep the wider noise list. | So a real exception that mentions a failed load still fails its test. | None. |
| PF11 | On wide screens (from 1024 px) toasts sit in the bottom-right corner, 24 px in, up to 360 px wide. Phones and tablets keep them bottom-centre. | At 1280 × 860 a toast covered the bottom of the button it confirmed. | A desktop-only position rule. |
| PF12 | The editor's desk lost its mono "Editor's desk" eyebrow over its title. | Headings are among the shared parts the editor's tools take; only their structure stays. | None. |
| PF13 | An open lens's "Done" in the programme editor is Secondary. | Two Mains on screen while a lens is open broke "one Main per screen". | None. |
| PF14 | On the web, the rating slider ignores a click whose `detail` is 0. | A screen reader's double-tap arrives as such a click, at the control's middle, which set 3 stars. | A script or tool that clicks with detail 0 can't rate; a mouse, a finger and the keyboard can. |
| PF15 | A settings switch ignores a held key's repeats. | Holding Space flipped it again and again. | None. |
| PF16 | The report and this record say more for the owner: the rating slider on TalkBack in the phone test, the "Suggestions" heading over Watch together's suggestions (V14), the film's countries line among what's yours to decide, and that the pick page draws the same 34 px view switch. | Each was a decision or a frozen part the owner hadn't been told. | None. |

### Decisions in the plan

| # | Decision | Why | Cost if wrong |
| --- | --- | --- | --- |
| Q1 | The old variant names (`primary`, `outline`, `ghost`, `danger`) became aliases of the new looks (Main, Secondary, Quiet, the danger tone), so the restyle reached every button without touching its call. | 221 buttons; one change in one place. | Two names per look until the last sweep (done in Task 11). |
| Q2 | Frozen regions are pinned by a `FrozenLook` provider: inside it, Button and Chip draw their pre-declutter look. In the three files that mix frozen and other code, only the provider was added around the frozen part. | No frozen file changes at all, and the guard can prove it. | Old button and chip styles kept in one file. |
| Q3 | The new control-edge colour `borderStrong` is `#6B6257` in the dark theme, one step lighter than the change list's `#6A6156`. | `#6A6156` measures 2.9998:1 on a card's surface, just under the 3:1 a control's edge needs. | A hair lighter edge than the owner saw. |
| Q4 | The profile keeps its address, `/profile`, as a page in the root stack titled "Profile", with Back in the header. Old links keep working, and `/user/<your id>` still lands there. | No dead route. | None. |
| Q5 | The streaming-services choice lives in Discover's Filters (saved on the device signed out, on the account signed in), and About at the bottom of Sign in, Create account, Reset password and the profile. | Where they're used, and the privacy page and community rules stay reachable without an account. | None known. |

### Decided in the last task (verification)

| # | Decision | Why | Cost if wrong |
| --- | --- | --- | --- |
| V1 | The screen capture checks every shot as it's shown: nothing may run past the window's right edge (outside a sideways scroller), and nothing you press may be under 44 × 44. Left out: links inside a sentence, the frozen regions, the lens pills and the view switch wherever they appear, and the pick page's Finish over the cards (D7). With a sheet open, only the sheet is checked. | The plan's layout checks, run strict: every finding is fixed or listed below. | A cut-off on a screen the capture doesn't visit would go unseen. |
| V2 | One spacing scale: 0, 4, 8, 12, 16, 24, 32, 48. A unit test reads every gap, padding and margin written as a number. 96 values snapped (2→4, 6→8, 10→12, 14→16, and 3→4, 5→4, 9→8, 56→48, 80→48). A few keep theirs, each marked with why: what's drawn in a frozen region (the empty and error states, notices, the round's header row), fanned posters overlapping, the pick grid's Keep sharing Skip's edge, and the film page's wide title column clearing its backdrop. Numbers inside a calculation aren't read. | The change list's spacing scale. | A computed gap could still land off the scale. |
| V3 | Every settings switch is its whole row: one target at least 48 high, read as a switch with its state and described by its line, toggled by a tap, Space or Enter. The switch is drawn (as the website drew it before), on Android too. | A switch alone is 40 × 20. | Android shows the website's switch instead of its native one. |
| V4 | A rating's five stars are one control, 44 high: a press sets the half star under it (the left half of a star half of it, as before), and tapping the rating you gave clears it. To a screen reader it's a slider named by the label over it ("Your rating"), its value the stars ("4½ stars", "No rating"): swipe up or down in the app; the arrow keys, Home and End on the web. Enter and a screen reader's double-tap don't rate (PF14). | Each half star was a 14 px button. | On the web, ten tab stops became one slider, so keyboard users press arrows instead of tabbing to a half star. |
| V5 | A text field takes a press anywhere in its box (its icon is drawn over it). A field narrower than 120 px leaves out its icon and its clear button. | On the iPhone SE, Discover's grid search was 80 px wide, and with its 44 px clear button what you typed didn't show. Its row is the frozen row's code (D1), so the field had to make the room. | The grid's search on the smallest phones has no search icon or clear button. |
| V6 | Other targets made 44 px: the web's back button (react-navigation draws 30 × 30), the like heart, the film's credits and studios, the where-to-watch services, "All options on TMDB", "Forgot password?", the toast's action and close, the date field, the editor pages' "← Editor's desk", and the Swipe together card's "Back to your round" link. That card's bottom row grew to 44 px and now serves as its bottom padding. | The 44 px rule. | The Swipe together card is 10 px taller, with a little more empty room under its buttons. |
| V7 | Mono stays for metadata (dates, counts, credit roles, chapter numbers). Twenty-three texts that were still mono became sans: notes, statuses and helper lines (muted), the TMDB notice on a film's page, a round's "No account needed…", the streaming footnotes ("On Netflix"), a date field's error, and "All options on TMDB". The where-to-watch services' edge became `borderStrong`, and the date field's too. | The change list's type rule; a control's edge needs 3:1. | None known. |
| V8 | No eyebrow over a heading, outside the frozen parts: cut from Watch together's pick card, a round's picked film, the trailer layer and the "isn't an editor yet" page. Kept, as data or content rather than labels: the film's countries over its title (each a link), the editorial kickers (the change list keeps them), an editor's own programme eyebrow, and the frozen round header. | The heading rule, and PF12's reading of it. | The film page keeps one metadata line over its title. |
| V9 | "Let friends find you?" asks with two Secondary buttons. | It's a setting asked once, inside the Add friends card, not the screen's main action. | None. |
| V10 | People nearby opens inside the Add friends card, with no box of its own. | Never a card in a card. | None. |
| V11 | On the smallest phones, the fanned posters (a round's join page, a sent list's intro and done page) narrow to fit, and My QR code and People nearby wrap within the Add friends card. | They ran 3 and 7 px past the edge at 320 px. | None. |
| V12 | The icon font's scan of the code skips a line marked `icon-scan-ignore`, so the code can say "menu" (a role), "event" (a kind) and "desk" (a key) plainly. Menu keys that share a line with real icon names keep their longer names. The font itself is unchanged: built before and after, it's byte for byte the same. | The scan took any quoted icon name for an icon. | A real icon written on a marked line wouldn't be found by the scan (the comment in the build script says to keep them off). |
| V13 | The last legacy button names were renamed, except three in frozen code: the round's Invite toggle, the pick page's Finish over the cards (D7) and Discover's Filters button in the frozen search row. | Frozen code isn't changed. | None. |
| V14 | Watch together's suggestions have a "Suggestions" heading, with their one line under it (the change list asked for one line and no eyebrow). | Without a heading the suggestions ran on from the films you all want, under the same title. | One more heading on the screen. |

### Decided in the final fixes

After the final review of the whole branch (its findings I1, I2 and M3–M10), then its re-review and CI (FW8–FW10).

| # | Decision | Why | Cost if wrong |
| --- | --- | --- | --- |
| FW1 | The list picker's Open is offered only for a list the film is in: saved there and still ticked. A tick waiting for Save has none. Open still leaves without saving the other ticks, as Cancel does. | Open followed a tick that wasn't saved: it opened a list without the film and threw the tick away (I1). | Someone who ticks one list and opens another loses that tick, as with Cancel. |
| FW2 | The "nothing runs past the side" check, in the tests (`expectFits`, and four tests that measured the page by hand) and in the screen capture, also fails on what's cut off at the side of a box that scrolls up and down, and on what's wholly past the edge. The frozen deck at 280 px is left out of the one test that opens that size (below). | Screens scroll in react-native-web's vertical scroll views, which cut off what's too wide, so the page's own width never showed it (I2). | A screen state neither the tests nor the capture visit stays unchecked. |
| FW3 | In a list of people (search results, waiting requests, people nearby), Add friend and Accept are Secondary; on a person's page they're the Main. | Several filled buttons on one screen (M3). | The people view's rows have no filled button; its one filled button is People nearby's Look for people nearby, once that's open. |
| FW4 | On the web, a menu's arrow keys, Home and End move between its items, round at the ends (from its title, Down goes to the first), and Space or Enter picks one; the items stay in the tab order. The avatar colours are one radio group, "Avatar color", with one tab stop, the chosen colour: the four arrow keys move the choice, Home and End go to the ends, Space chooses. Android's behaviour is unchanged; the colours' group role is on Android too, as the pick grid's Skip and Keep. | ARIA's menu and radio group patterns (M8). | Tab still walks a menu's items, which ARIA leaves to the arrow keys. |
| FW5 | The Filters labels say what they mean again: Themes & movements, Country of origin, Original language, Age rating (US). Sort stays Sort. | "Country", "Language" and "Age rating" lost whose country, which language and whose ratings; the theme chips include movements (French New Wave, Surrealism) (M9). | Longer labels. |
| FW6 | The privacy page's way to People nearby reads Friends → Add friends → People nearby, and the page is dated December 24, 2026, the day this reaches the website. The docs use the Friends tab's names, and FEATURES no longer says sign-up asks Let friends find me. | The privacy page had the same stale name as the docs, and it must stay true (M6, M7). | None. |
| FW7 | The way into a delete is Quiet in the danger tone, also for a log's Delete, Delete programme and the editor's Delete list; Main danger only in the confirmation. | The change list's rule (M10). | None. |
| FW8 | A sheet's footer wraps when its buttons don't fit, still to the right: on a phone narrower than about 400 px, the Edit log sheet has Delete and Cancel on one line and Save changes under them. | On one line, Delete ran 61 px off the left edge at 320 px and 21 px at 360 (the re-review of the final fixes). | Two lines of buttons there on narrow phones. |
| FW9 | A list's All / To watch / Watched tabs scroll sideways when they don't fit, as the Friends and Watch together tabs do. The row is 8 px taller for it, room for the focus ring a scroller would cut off. | In CI's fonts the row was 3–5 px too wide for a 320 px phone and cut off; wider type or longer counts need more. | On the narrowest phones the last tab can sit partly out of view until scrolled. |
| FW10 | The overflow check (FW2) also looks at the left edges, the window's and a scrolling box's. | The footer in FW8 ran off the left, where nothing looked. | As FW2. |

## Remaining issues

What couldn't be simplified safely, and what the owner may want to decide.

- **Frozen, so left as they were (D1–D4, D7):**
  - the lens pills' `aria-selected` (should be `aria-pressed`) and their 36 px targets, over the cards and in the grid, which uses the same lens row;
  - the view switch's 34 px height, in both views, and on the pick page, which draws the same switch;
  - over the cards on an iPhone SE, the search field is cut to "S…", and the search stand-in's edge is 1.3:1;
  - on the pick page over the cards, Finish is 34 px high with a ~1.4:1 edge;
  - on a folding phone's 280 px cover screen, the card-swiping deck with its buttons is 304 px wide, so 12 px of it are cut off at each side (the undo button's edge too), on Discover's cards and in a round. The stronger overflow check (FW2) found it; the deck is frozen (`SwipeDeck.tsx`), so it stays.
- **Decided while building, worth a look:**
  - `borderStrong`'s dark value moved from `#6A6156` to `#6B6257` (Q3);
  - desktop pages keep 16 px edges and card padding instead of 24, so nothing jumps on phones after load (PF5);
  - on wide screens toasts sit in the bottom-right corner (PF11);
  - on phones the film's tagline moved below its facts, and its title is 30 px beside the 120 px poster;
  - on touch screens, names and titles in the feed show no underline: it's on hover and focus only, as the change list asked;
  - the swipe test's out-and-back step lets go only once the finger is still (PF8): in CI's iPhone Safari engine, a release handled before the back moves was counted as a like; the swipe code is unchanged;
  - settings switches are drawn the same on Android as on the website (V3);
  - a rating is one slider for the keyboard and screen readers (V4);
  - Discover's grid search on the smallest phones has no icon or clear button (V5).
- **Decisions the owner may want to revisit:**
  - the header's Sign in is a Main button (the top bar is chrome, so it doesn't count against one Main per screen);
  - Discover keeps its 16 px edge on desktop;
  - the grid's search bar is drawn with the new buttons and chips, while the frozen row over the cards keeps the old ones;
  - a film's countries stay in a mono line over its title (V8);
  - the trailer layer draws the new buttons and has no "Trailer" label over the film's title (V8), also when it opens from the Trailer button on a swipe card over Discover's cards, though the change list said to keep it as it was. It sits over the cards but isn't part of them (`FrozenLook off` in `TrailerPlayer.tsx`), so it took the shared parts; if the owner counts it as the card swiping they excluded, its old look comes back.
- **Small things kept:** the icon font holds one glyph nothing uses any more (`work-outline`, since About lost its icon); the next font build drops it.

## Phone test for 1.2.3

No Android device or emulator ran in the build, and no test runs on Android: the unit tests are logic only, and the end-to-end tests run in browsers. Android is covered by the code alone (no web-only code outside web branches; menus and pickers are sheets; the native header's Back on the profile page). These run only in the app:
- **Back from the profile:** the header's back arrow and the phone's Back button both return to the tab as you left it (My Lists, or Friends on its people view).
- **Sheets over sheets:** with a sheet open over another (Choose my services over Filters), Back closes only the top one.
- **The rating on TalkBack:** swiping up or down on a film's stars changes the rating; a double-tap doesn't.
- **TalkBack:** focus moves into a sheet or menu when it opens (a list row's "⋯", More on a profile, Sort, the save button's list picker), and the switches read as switches with their state.
- **Sheets and menus generally:** they open, scroll and close by Back, a tap outside and their close button.
- **On an iPhone:** drag a card a little way out and back to the middle, and let go: it settles back with no decision.

## Follow-ups

Small points the reviews found and left for later. None blocks the merge.

- **The guard:** re-making baselines isn't refused when they already exist, and isn't logged; `--ignore-snapshots` would compare nothing (the exact check still fails then); shadows past a region's boxes aren't compared; a part that never matches shrinks its region silently; the invite QR code ties six shots to port 3200; a difference only the exact check sees leaves no image to look at.
- **Tests:** "as you left it" is checked through the address and content, not typing or scrolling; the profile's sign-in prompt is checked above About by presence, not order; no test adds services from a film opened from Discover; the save button's truncation test can't see an unclipped label; some Escape-until-closed loops want a comment, and one waits a fixed 500 ms; a few design measurements are missing (the danger tone; a sheet's eye and clear buttons).
- **Behaviour polish:** the feed groups runs of adds after cutting to 40 items, so a run across the boundary can read "2 films" then "5 films"; a run shows at most five posters; Recent activity's "Show all" stops at 15; the saved state of the film's save button sits 2 px lower than unsaved; the film's Details toggle has no `aria-controls`; the Suggestions line lost its "and more" cue.
- **Code tidying:** an internal-link button copies the plain-click handling a third time; a row with neither `onPress` nor `href` puts its label on a plain view; Card's longhand paddings beat a caller's shorthand; Menu has an `as object`; the where-to-watch section pulls itself up with a negative margin.
- **Pre-existing:** writing a feed event reads and rewrites the sender's cached feed, so three quick adds can drop one (a likely cause of one "added 3 films" test that read "2 films" once); the unit tests print "A worker process has failed to exit gracefully".
- **Also open (smaller still):**
  - Tests: the filters hand-off's unit test can't catch a live delivery that also stores a waiting copy; the four-tabs test doesn't track page errors; a design test dereferences a box that may be missing (a TypeError instead of an assertion) and leaves the trailer test's context open on failure; the live error lines name the test that made the page, not the one running; a responsive test's 200 px window is tied to a scroll rule only by a comment; the sign-in prompt test allows 55 characters where the plan says about 50; two "Sent to you" checks only catch that exact line; the settings-card count check is trivial; a muted-link check reads the icon's colour, not the label's.
  - Code: the Filters section type is private, so "streaming" is written out three times; the icon-font build script's header doesn't explain the quoted-glyph scan and its opt-out.
  - Looks and behaviour: "Your friends want to watch" and its link sit a little off a common centre line; the log's Report review has no focus style of its own (the browser's ring shows); on a 320 px phone the grid search's field draws its icon and clear button for a moment after loading, then drops them; each rating's ten half-star zones take pointer events on the web only so tests can click them.
- **Found and fixed later in the build:** the stale "About card on the Profile tab" comments; the Filters footer and every sheet footer (centred, then wrapping on narrow phones); the film's save-button width; the Swipe together card's rejoin link (now 44 px); "Tonight's pick" over the pick card; the iPhone Safari swipe-test flake (a still release); the audit's blind spot past the edges (one overflow check now looks left and right, inside scrollers too).
- **Found after the merge:** a menu's pick opened its sheet while the menu was still fading out (the More menu's Report, a list row's Move or copy). On the web the closing menu held the keyboard focus for the fade, then the new sheet's title took it, wherever it had been moved; for a moment it could sit on the menu's Block. When that sheet closed, the focus was lost. A picked item now runs once the menu has closed (web only; at once if the menu is opened again before it has), so the sheet takes the focus from the menu's button and gives it back there. A sheet's title also no longer takes the focus from a control in the sheet that already has it. Both showed up as flaky tests in CI.
