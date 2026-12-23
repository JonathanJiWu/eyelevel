# Declutter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every screen of eyelevel gets calmer and more obvious, exactly as the spec's change list says, with four bottom tabs and the profile opened from the top bar, while the card-swiping parts stay pixel-identical.

**Architecture:**
- A pixel guard comes first: Playwright screenshots of the three frozen regions, compared at zero tolerance with baselines from today's build. Every later task runs it.
- Navigation changes next. Profile moves from the tab group to the root stack at the same route, `/profile`. One About block serves the sign-in pages and the profile page. The streaming-services choice moves into Discover's Filters.
- Then the shared parts: one button set, one card, three heading kinds and one spacing scale.
  - Today's variant names become aliases of the new looks, so the restyle reaches all 221 `<Button>`s without touching their call sites.
  - Frozen regions are pinned by a `FrozenLook` provider: inside it, Button and Chip render their pre-declutter look. So no frozen file changes at all.
- Then the screens, in the order a person meets them. Then verification and the owner's A–E report.

**Tech Stack:** Expo SDK 58 / React Native 0.88, expo-router (root `Stack` and a `Tabs` group), React Native for Web (server-rendered), Firestore, Jest (unit and emulator rules), Playwright 1.63 e2e through `scripts/run-e2e.js`.

**Spec:** `docs/superpowers/specs/2026-12-23-declutter-design.md`. Its last section, "The change list", is binding, with the controller's rulings D1–D4 in its section 7. Owner's request: `.superpowers/sdd/2026-12-23-declutter/owner-request.md`. Carry-ins: `.superpowers/sdd/2026-12-23-declutter/carry-in.md`.

## Global Constraints

- **Frozen regions (D1–D4).** No visual change in them, and no change to code that only they use:
  - Discover's cards view, from the lens pills down through the deck, its buttons, the line under it, the search row (search, view switch, Filters) and On my services;
  - Swipe together's round screen while swiping, whole: the round's header row (code, source, Invite/Hide), the people, the deck and its controls, and the invite panel;
  - the pick page's cards view: the deck and its controls.
- **Frozen files show no diff** from the commit Task 1 records:
  - `src/components/swipe/SwipeDeck.tsx`, `src/components/movies/ExploreDeck.tsx`, `src/components/movies/LensRow.tsx`, `src/components/ViewSwitch.tsx`, `src/components/movies/ActiveFilters.tsx`;
  - `src/components/swipe/RoundPeople.tsx`, `src/components/swipe/ShareRound.tsx`, `src/components/share/ShareLinkPanel.tsx`, `src/components/swipe/NfcInvite.tsx`, `src/components/swipe/QrCode.tsx`;
  - `src/hooks/useExplore.ts`, `src/lib/exploreStore.ts`, `src/lib/swipeGesture.ts`.
- **Mixed files.** In `app/(tabs)/index.tsx`, `app/swipe/[code].tsx` and `app/pick/[code].tsx`, the frozen JSX, `SearchButton` and its styles, and the deck-sizing code stay as they are. Only `<FrozenLook>` wrappers are added around them (Task 3), and they render no element.
- **How the decks size themselves, which is why the bars keep their heights:**
  - Discover's card: `maxHeight = cardsViewport − headerRoom − aboveDeck − DECK_CHROME (150)`. Here `cardsViewport` is the cards ScrollView's measured height (the window less the tab bar, `64 + insets.bottom`), `headerRoom` is `insets.top + TAB_HEADER_HEIGHT` (64 + hairline), and `aboveDeck` is the lens row's height. The card's width comes from `useResponsive().contentWidth = min(width, 1200) − 32`. The height limit binds on wide screens, so a taller tab bar shrinks the card there.
  - The round's deck: `windowHeight − (wide ? 350 : 300)` and `contentWidth`.
  - The pick deck: `windowHeight − (fine ? 340 : 300)` and `min(contentWidth, 760)`.
  - So the tab bar stays `64 + insets.bottom`, the title bar `BAR_HEIGHT` 64, and `contentWidth` keeps its formula. Those three sizing blocks don't change.
- **The frozen guard runs before every commit from Task 2 on:** `E2E_AUDIT=1 node scripts/run-e2e.js e2e/audit/frozen.audit.ts --project=audit --trace off`. Expected: `1 passed`. Add `SKIP_BUILD=1` only when no app file changed since the last build.
- **Bottom navigation.** Exactly four tabs: Discover, Together, My Lists, Friends.
  - Together is written "Watch together" from 600 px, as today, and always read out as "Watch together".
  - No Profile tab, no empty slot, no dead route, and no stale reference (`tab-profile`, a `"/profile"` `TabPath`, "five tabs" in docs).
- **Profile.**
  - Route `/profile`, file `app/profile.tsx`, a root `Stack.Screen` titled "Profile".
  - Back is in the header: the native header on Android, and the same `AutoHideStackHeader` other pages use on the web.
  - It opens from `header-profile`.
  - It keeps profile details, privacy settings, blocked people, streaming services, About, Check for updates, sign out and delete account.
- **Signed out.**
  - The top bar keeps Sign in.
  - Streaming services are chosen in Discover's Filters: saved on the device signed out, on the account signed in.
  - About is at the bottom of Sign in and Create account (and Reset password, which shares `AuthLayout`), and of the profile page. It holds the developer, Community rules, Privacy, the TMDB credit, Appearance, and, in the Android app, Check for updates.
  - `/profile` shows the sign-in prompt above About.
- **Tests.**
  - They keep passing. A removed or moved element's tests move with it and stay as strong. No test is deleted to make room.
  - These testIDs are kept: `header-profile`, `sign-out`, `profile-screen`, `profile-*`, `toggle-*`, `blocked-people`, `delete-account`, `change-password`, `open-diary`, `open-import`, `privacy-link`, `about-*`, `theme-mode`, `streaming-settings`, `save-movie`, `choose-lists`, `saved-in-*`, `toggle-watched`, `log-film`, `friends-who-saved`, `friend-reviews`, `my-film-logs`, `send-list`, `edit-list`, `delete-list`, `list-visibility`, `list-sends`, `together-*`, `pick-*`, `swipe-hero-*`, `editors-choice-*`, `friends-saving*`, `lens-*`, `discover-*`, `people-search`, `find-friends`, `in-person`, `incoming-requests`, `friends-list`, `outgoing-requests`, `user-*`.
  - The only exceptions are elements the change list cuts outright: `saved-in`, `together-headline`, `swipe-hero-together`, `register-confirm`, `register-findable`, `auth-privacy-link`. Their tests move to what replaces them.
- **Accessibility.**
  - Touch targets are at least 44×44 outside the frozen regions, except inline text links. On the web the drawn box is the target, because react-native-web ignores `hitSlop`.
  - Control edges have at least 3:1 contrast (`borderStrong`). White on the danger button has at least 4.5:1. Light-theme tab labels use `textMuted`.
  - Keyboard navigation and screen-reader labels and roles are kept or improved.
  - The new menus (a list row's "⋯", "More" on a profile, Sort) and the save button's list picker work by keyboard and screen reader.
- **Tokens.** The palette and fonts stay (the dark cinema look and the light "matinee paper" theme). Only these change:
  - added: `borderStrong` (dark `#6B6257`, light `#8C8172`), `dangerStrong` (dark `#B4442F`, light `#B3261E`), `spacing.xxxl = 48`;
  - changed: light `tabInactive` becomes `#6C6356` (the light `textMuted`).
  - The change list's dark `#6A6156` measures 2.9998:1 on `surface`, where sheets and cards hold controls. So it is one step lighter: 3.05:1 on `surface`, 3.25:1 on the page.
- **Android.** Every change works in the Android app.
  - No web-only API is used outside a `Platform.OS === "web"` branch.
  - Menus and pickers are `Sheet`s (RN `Modal`): Back closes them and TalkBack focus moves into them.
- **The privacy page stays true:** where Delete account is now; that sign-up no longer asks "Let friends find me"; and (carry-in P26) that sends and picks last "about 30 days" and "about 90 days".
- **No new dependencies.** `package.json` and `package-lock.json` stay unchanged.
- **Copy.** Short and plain.
  - Mono (Courier Prime) is for metadata only (credit roles, chapter numbers, counts, dates). It is never used for sentences, and never as or above a heading.
  - One Main button per screen; the top bar is chrome and doesn't count.
- **Releases.**
  - The website gets the change at merge.
  - Android 1.2.3 (version code 10203, not yet released, already holding Send a list) carries it, so there is no version bump. `release-notes/1.2.3.md` gets the simpler design.
- **The audit capture keeps working.** A task that moves something `e2e/audit/screens.audit.ts` drives or waits for updates the capture in the same commit. Task 11 runs it.
- **A known flake (carry-in).** If `send.spec.ts`'s setup shows a blank `/lists` again, capture the browser console (`trackErrors`) and put it in the task's report.
- **Commits.** Commit by path, each message ending with the trailers:

```bash
git add -- <paths> && git commit -F - -- <paths> <<'EOF'
<subject>

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01S9ahe2Dc2jq5D4mpoa85RG
EOF
```

## Review Focus

- **A shared part or a layout height leaking into a frozen region.** For example, a Button or Chip restyle, a snapped value in a component a frozen region draws, or a tab bar, title bar or `contentWidth` change that resizes the card. The frozen regions must stay pixel-identical at every viewport, in both themes. Pinned by:
  - the guard (Task 1, run by every task);
  - `FrozenLook` (Task 3);
  - the bar-height test (Task 2).
- **Back from the profile page.** Android's Back, the header's back arrow and the browser's Back all return to the tab you came from, as you left it: My Lists, or Friends on its people view. Test in Task 2.
- **Old ways in:**
  - `/profile` from a link, signed in: no back arrow; the wordmark and the stats lead on; Back returns to it.
  - `/profile` signed out: the sign-in prompt and About.
  - `/user/<your uid>` lands on `/profile`.
  - Tapping the current tab still scrolls up on My Lists and Friends; it was Profile's check.
  - Test in Task 2.
- **The smallest phone (320 px) and a wide screen (1280 px).** No sideways scrolling. The four tab labels are uncut at 320. The film's save button truncates a long list name instead of pushing the buttons after it. Row titles don't break mid-word. Tests:
  - Task 2 (tabs);
  - each screen task's 320 px check (`expectFits`);
  - Task 11's sweep of every screen.
- **Keyboard and screen reader on the new menus and the list picker.** Enter or Space opens; focus moves in; items are announced with their role and name; Escape closes; focus returns to the trigger. Tests in Task 5 (list picker), Task 7 (row "⋯", Sort) and Task 8 (More on a profile).

---

### Task 1: The frozen guard

**Files:**
- Create:
  - `e2e/audit/camera.ts`: the shot machinery, moved out of `screens.audit.ts`;
  - `e2e/audit/frozen.ts`: the frozen files and regions;
  - `e2e/audit/frozen.audit.ts`: the guard.
- Modify:
  - `e2e/audit/screens.audit.ts`: imports the moved pieces; its behaviour is unchanged;
  - `playwright.config.ts`: the `audit` project's `snapshotPathTemplate`.
- Baselines (git-ignored, made once here): `.superpowers/sdd/2026-12-23-declutter/audit/frozen/<viewport>/<scheme>/<region>.png` and `baseline.json`.

**Interfaces:**
- **Produces `e2e/audit/camera.ts`** (same code as today):
  - `VIEWPORTS` (pixel-7, iphone-se, desktop 1280×860 at 2×), `settle(page)`, `shown(page, testId)`, and the page functions `growOnce` and `undoGrow`.
  - `growPage(page: Page, mode: "grow" | "overflow", cap: number): Promise<void>`: the rounds loop from `Camera.shoot`.
  - `shootBox(page: Page, stitcher: Page, box: { x: number; y: number; width: number; height: number }): Promise<Buffer>`.
    - It returns a PNG of exactly `box` (CSS px, page coordinates) of the grown page.
    - Edges are at `floor(x·dpr)`, `floor(y·dpr)`, `ceil((x+width)·dpr)` and `ceil((y+height)·dpr)`.
    - It is built from window-sized screenshots, as `saveTall` does (`animations: "disabled"`, `caret: "hide"`).
- **Produces `e2e/audit/frozen.ts`:**
  - `FROZEN_FILES: readonly string[]`: the list in Global Constraints.
  - `type FrozenRegion = "discover" | "round" | "pick"`.
  - `frozenParts(page: Page, region: FrozenRegion): { anchor: Locator; parts: Locator[] }`. The parts' union box is the region; the anchor is the element shifted for alignment.
    - discover: `lens-row`, `explore`, `open-search`, `discover-view`, `open-filters`, and `active-filters` when present. Anchor: the first child of `discover-cards`.
    - round: the header line (the text `/^Round /` inside `round-screen`), `round-invite-toggle` (phones), `round-people`, `swipe-progress`, `swipe-deck`, and `share-round` when visible. Anchor: the first child of `round-screen`.
    - pick: `pick-deck` is both the only part and the anchor.
  - Task 11's sweep reuses `frozenParts`.
- **Commands:**
  - check: see Global Constraints;
  - make baselines: `FROZEN_BASELINE=1 E2E_AUDIT=1 node scripts/run-e2e.js e2e/audit/frozen.audit.ts --project=audit --trace off --update-snapshots`;
  - `FROZEN_DIR` overrides the baseline folder.

- [ ] **Step 1: Move the shared pieces into `e2e/audit/camera.ts`.** `screens.audit.ts` imports them; `Camera` keeps `saveTall` for its full-page shots.
  - Run `npm run typecheck`, then `E2E_AUDIT=1 npx playwright test --list --project=audit`.
  - Expected: no type errors, and the list shows "audit: every screen, signed out and signed in, at three sizes".
- [ ] **Step 2: Point the audit project's snapshots at the baseline folder.** `snapshotPathTemplate: \`${process.env.FROZEN_DIR ?? ".superpowers/sdd/2026-12-23-declutter/audit/frozen"}/{arg}{ext}\``. Checked in a scratch run: the array name `["pixel-7", "x.png"]` writes `<folder>/pixel-7/x.png`.
- [ ] **Step 3: Write `frozen.ts` and the guard.** Test: "the frozen card-swiping regions are pixel-identical to the pre-declutter build, and their files are unchanged".
  - **Refusals, before any work:**
    - no `baseline.json` without `FROZEN_BASELINE=1`;
    - `testInfo.config.updateSnapshots` other than `"missing"` or `"none"` without `FROZEN_BASELINE=1` (Playwright 1.63 reports a bare `--update-snapshots` as `"changed"`);
    - `FROZEN_BASELINE=1` without `--update-snapshots`;
    - a missing baseline PNG. Without this check, Playwright fails once, writes the missing snapshot, and passes the next run: a silent re-baseline from a changed build.
  - **Files:** `git diff --name-only <baseline.commit> -- ...FROZEN_FILES` prints nothing. When making baselines, write `{ commit: git rev-parse HEAD, takenAt }` to `baseline.json` instead.
  - **Data, made once per run.** Every value is fixed, so pixels match from run to run (the round's films are shuffled with crypto randomness, and avatar colours hash the uid):
    1. Register Alex ("Alex Rivera") and Lee ("Lee Morgan") with `register()`.
    2. As an admin on the emulator (REST with `Authorization: Bearer owner`, as `makeEditor` does), set `profiles/{alex}.avatarColor = "#6D4C41"` and `users/{alex}.streaming = { region: "US", services: [8, 258] }`, with update masks.
    3. Alex makes the private list "Noir" with 27205, 157336, 603 and 155, in that order (`createList`, `addToLists`). Alex sends it (`send-list`, `send-create`, read `send-link`, `send-done`). Lee opens the link, presses `pick-start`, then `pick-like` once, until `pick-progress` reads "1 of 4".
    4. The round `GUARDS`: delete `swipes/GUARDS` and its `swipers` if present, then write `swipes/GUARDS` with:
       - `createdBy` alex, `hostName` "Alex Rivera", `pool` "Popular right now", `query` "", `seen` [];
       - `films`: ten RoundFilms for 27205, 157336, 603, 155, 496243, 194, 129, 372058, 680 and 843, built from the mock's `GET ${TMDB}/3/movie/<id>?api_key=test-key`: id, title, `poster_path`, year, runtime, `vote_average`, the first three genre names, overview;
       - `filmIds`, `number` 1, `prev` null, `createdAt` now, `expiresAt` now + 24 h.
       - Swipers: `{alex}` = { name "Alex Rivera", color "#6D4C41", account true, likes [27205], passes [157336] }, and `sam-guard` = { name "Sam", color "#43A047", account false, likes [], passes [], `joinedAt` 1 s later }. Both get `joinedAt`, `updatedAt` and `expiresAt`.
       - Alex then sees "3 of 10", with a × beside Sam.
  - **Regions,** for each viewport and each `colorScheme` ("dark", "light"):
    - `discover-signed-out`: a fresh context, `/`;
    - `discover-signed-in`: Alex, `/`, with `toggle-my-services` visible;
    - `round`: Alex, `/swipe/GUARDS`;
    - `round-invite`: phones only, after `round-invite-toggle`;
    - `pick-deck`: Lee, on the pick link.
    - That makes 28 baselines.
  - **Each shot:**
    1. Wait for the region's own ready signals (discover: `explore-card`, `lens-row` and no `lenses-loading`); `settle`; move the mouse to (width/2, 2).
    2. Hide what isn't the region with `visibility: hidden`, which changes no layout: the `[role="tablist"]` that contains `tab-discover`, toasts, and the film grain (`body::after { display: none }`). The grain is a fixed 180 px noise tile, so it would differ under any region that moved.
    3. `growPage` ("overflow" for discover, "grow" otherwise; cap `floor(16000/dpr)`), then `settle`.
    4. Align: set the anchor's `position: relative`, with `top` and `left` of minus the fractional device-pixel part of the region's top and left, divided by dpr. The region then starts on a whole device pixel, whatever moved above it (D4: "aligned to their own top").
    5. `shootBox(page, stitcher, union of the parts' boxes)`.
  - **Compare:** `expect.soft(png).toMatchSnapshot([viewport, scheme, \`${region}.png\`], { threshold: 0, maxDiffPixels: 0 })`. Checked in a scratch run: one pixel off by one step in one channel fails this.
- [ ] **Step 4: Make the baselines from today's build.** Run the baseline command with a fresh build (no `SKIP_BUILD`). Expected: `1 passed`; 28 PNGs, plus `baseline.json` naming the current HEAD.
- [ ] **Step 5: Check it's deterministic.** Run the check with `SKIP_BUILD=1`, then again with a fresh build. Expected: `1 passed` both times.
- [ ] **Step 6: Check it catches a shared-part change and a layout-height change.**
  - (a) In `src/components/ui/Button.tsx`, set the md height to 43. A fresh-build check fails, naming the `discover-*` and `round*` regions.
  - (b) Revert. In `app/(tabs)/_layout.tsx`, set the tab bar to `65 + insets.bottom`. The check fails on desktop `discover-*`, where the height limit binds.
  - Revert; `git status` shows only Task 1's files.
- [ ] **Step 7: Run `npm run typecheck && npm run lint`, then commit** `e2e/audit/camera.ts`, `e2e/audit/frozen.ts`, `e2e/audit/frozen.audit.ts`, `e2e/audit/screens.audit.ts` and `playwright.config.ts`. Subject: "Declutter: a pixel guard for the frozen card-swiping regions".

### Task 2: Four tabs, the profile from the top bar, About, and services in Filters

**Files:**
- Move: `app/(tabs)/profile.tsx` to `app/profile.tsx` (`git mv`).
- Create: `src/components/About.tsx`.
- Modify:
  - navigation: `app/(tabs)/_layout.tsx`, `app/_layout.tsx`, `src/components/AppChrome.tsx`, `src/lib/navigation.ts`;
  - services in Filters: `app/(tabs)/index.tsx` (only Discover's subscription and the FilterSheet props), `src/components/movies/FilterSheet.tsx`, `src/components/movies/StreamingSettingsCard.tsx`, `src/components/movies/WhereToWatch.tsx`, `src/components/ui/Sheet.tsx`;
  - About on the sign-in pages: `src/components/auth/AuthLayout.tsx`;
  - text that names the old layout: `app/privacy.tsx`, `app/rules.tsx`;
  - tests: `e2e/helpers.ts`, `e2e/compat.spec.ts`, `e2e/audit/screens.audit.ts` (shot 16).
- Test: `tests/unit/navigation.test.ts`, `e2e/navigation.spec.ts`, `e2e/responsive.spec.ts`, `e2e/streaming.spec.ts`, `e2e/smoke.spec.ts`, `e2e/auth.spec.ts`.

**Interfaces:**
- **Produces, in `src/lib/navigation.ts`:**
  - `type TabPath = "/" | "/together" | "/lists" | "/friends"` and `TAB_PATHS: readonly TabPath[]`;
  - `isTabPath(pathname: string): pathname is TabPath`;
  - `requestDiscoverFilters(section: "streaming"): void` and `onDiscoverFilters(listener: (section: "streaming") => void): () => void`. A request made before Discover subscribed is delivered once, on subscribe.
- **Produces `src/components/About.tsx`: `AboutBlock({ appearance = true }: { appearance?: boolean })`**, testID `about-card`, holding:
  - a `SectionHeader` "About";
  - the developer's own words, verbatim, all three paragraphs as `AboutCard` has them today ("Hi, I'm Jonathan. I built eyelevel mostly for my wife.", "We love spending time together watching movies. …", "eyelevel is my engineering answer to that: less time picking, more time with my wife."). Ruling D5 (controller): they are the owner's voice, so the declutter changes their layout, never their words;
  - "Questions or problems? Email me at" with `about-contact`;
  - Quiet links: Community rules (`about-rules`, `/rules`), Privacy (`about-privacy`, `/privacy`), Website, LinkedIn and GitHub (`about-website`, `about-linkedin`, `about-github`);
  - Buy me a coffee (`about-coffee`) as Secondary. It shows only with `TIP_URL`, and not on iOS.
  - The TMDB credit (`credits-card`): `TmdbLogoLink` and the muted line "Film details and posters come from TMDB, and where-to-watch information from JustWatch through TMDB. {TMDB_NOTICE}";
  - Appearance (`theme-mode`: System / Light / Dark) when `appearance`;
  - with `offersUpdates`, `app-version` and Check for updates (`check-updates`).
  - It replaces `ThemeCard`, `AboutCard`, `CreditsCard` and `AppVersionRow`.
- **Produces, in `StreamingSettingsCard.tsx`:**
  - `StreamingServicesPicker()`: today's card body, with testID `streaming-settings` and the "Saved on this device" line;
  - `StreamingSettingsCard()`: a Card around the picker. The profile uses it until Task 9.
  - `ServicesSheet({ visible, onClose }: { visible: boolean; onClose: () => void })`: a `Sheet` titled "My services", testID `services-sheet`.
- **Produces, elsewhere:**
  - `FilterSheet`'s new prop `startAt?: "streaming"`;
  - `Sheet`'s new prop `scrollRef?: React.Ref<ScrollViewInstance>`;
  - the testID `choose-services`;
  - in `e2e/helpers.ts`, `expectFits(page)`: no sideways scroll at the current viewport (moved from `compat.spec.ts`'s `expectNoSidewaysScroll`; compat imports it).

- [ ] **Step 1: Write the failing unit tests** in `tests/unit/navigation.test.ts`.
  - The fixture's tab names become `["index", "together", "lists", "friends"]`, and `tabs("profile")` becomes `tabs("lists")`.
  - New cases:
    - "is 'below' on the profile page opened over a tab": `stack(tabs("lists"), page("profile"))`;
    - "is 'none' on the profile page opened straight from a link": `stack(page("profile"))`;
    - `isTabPath`: true for `/`, `/together`, `/lists` and `/friends`; false for `/profile`, `/movie/1` and `/list/x`;
    - "a filters request made before Discover listens is delivered once when it subscribes, later ones live, and unsubscribing stops them".
- [ ] **Step 2: Write the failing e2e tests.**
  - In `e2e/navigation.spec.ts`:
    - "four tabs, evenly spaced; the title bar and tab bar keep their 64 px":
      - at 1280×860: the tablist holding `tab-discover` has exactly four `role="tab"` (Discover, Watch together, My Lists, Friends); there is no `tab-profile`; tab widths are equal within 1 px; the tablist is 64 px tall; the `banner` is 64–65 px tall;
      - at 320×568: every label is uncut (`scrollWidth ≤ clientWidth`), and the Together tab reads "Together";
      - at 600: it reads "Watch together".
    - Rewrite "the avatar opens your profile from every page; profile stats open their tabs" without `tab-profile`. On `/profile` the header has a back button (`getByRole('button'|'link', { name: /back$/i })`) and the tablist isn't visible.
    - **Review Focus:** "Back from your profile returns to the tab you came from, as you left it":
      - from `/lists`, `header-profile`, then the header's back button: `/lists`, with `tab-lists` `aria-selected` and `list-card-Watchlist` visible;
      - from `/friends?view=people`, `header-profile`, then `page.goBack()`: `/friends?view=people`, with the people view;
      - on `/profile`, the avatar adds no history (one `goBack()` leaves the profile).
    - **Review Focus:** "old ways in":
      - `/profile` straight from a link, signed in: `profile-name` visible, no back button, `header-home` present; `profile-stat-lists` opens `/lists` and `goBack()` returns to `/profile`;
      - `/user/<own uid>` ends on `/profile`;
      - signed out, `/profile` shows `sign-in-prompt` and `about-card`, and no `streaming-settings`.
    - **Review Focus:** "tapping the current tab scrolls back to the top on My Lists and Friends": at 390×520, signed in, with three lists made by `createList`. For each of `/lists` and `/friends?view=people`, wheel until `scrollTop` is over 200, click the tab, and expect `scrollTop` 0. This replaces the Profile tab's check.
    - "signed out, privacy and the community rules are two taps from any tab":
      - from `/`, `header-sign-in`, then on `/login` `about-card`, then `about-privacy`, gives `/privacy` with the heading Privacy;
      - back, then `about-rules`, gives `/rules`;
      - `/register` shows `about-card` with both links;
      - on `/login`, `theme-mode` "Light" turns `theme-toggle`'s label to "Switch to dark mode".
  - In `e2e/responsive.spec.ts`, the "other tabs start with their bars in view…" step uses `tab-together` at 390×420 instead of `tab-profile`. Its assertions are unchanged.
  - In `e2e/streaming.spec.ts`:
    - signed out, services come from Discover's Filters: on `/?view=grid`, `open-filters`, then `choose-services`, then in `services-sheet` the `streaming-settings` reads "Saved on this device". `service-search` "criterion", `service-258` and `my-service-258` follow; a reload keeps it when reopened. The rest of the test is unchanged.
    - signed in: the service is chosen before sign-up in the same sheet, then after `register` `/profile`'s `streaming-settings` shows it.
    - New: "Add my services on a film page":
      - signed out, `edit-services` lands on Discover with `filter-sheet` open and `choose-services` in the viewport;
      - signed in, it lands on `/profile` with `streaming-settings`.
  - In `e2e/smoke.spec.ts`, the two Profile-tab tests run on `/login` against `about-card`:
    - the same links, contact, community rules and TMDB logo and notice assertions;
    - the heading is now "About", not "About the developer";
    - `/register` has the same block.
  - In `e2e/auth.spec.ts`, the privacy-link test clicks `about-card`'s `about-privacy` instead of `auth-privacy-link`.
- [ ] **Step 3: Run the tests and see them fail.**
  - Run `npx jest tests/unit/navigation.test.ts --selectProjects unit`.
  - Run `node scripts/run-e2e.js e2e/navigation.spec.ts e2e/responsive.spec.ts e2e/streaming.spec.ts e2e/smoke.spec.ts e2e/auth.spec.ts --trace off --project=chromium`.
  - Expected: FAIL.
- [ ] **Step 4: Implement.**
  - `app/(tabs)/_layout.tsx`: drop the profile screen. The comment on the Together label says phones get the short label.
  - `app/_layout.tsx`: add `<Stack.Screen name="profile" options={{ title: "Profile" }} />`.
  - `app/profile.tsx`:
    - `AboutBlock` replaces the four cards at the bottom, for everyone;
    - the signed-out `StreamingSettingsCard` goes;
    - `showTab` calls stay; they close the page back to the tab.
  - `HeaderActions`:
    - `header-profile` is a 44×44 `LinkPressable` (avatar still 32), with `onPress={() => pathname !== "/profile" && router.push("/profile")}`;
    - its `href` stays `/profile`.
  - `Wordmark`: `header-home`'s pressable is at least 44 high. The bar stays 64.
  - `StreamingSection` in Filters:
    - "All my services" (`streaming-mine`) as today;
    - a Quiet "Choose my services" (`choose-services`) that opens `ServicesSheet` over the Filters sheet;
    - the "Save the services you have in your profile…" note goes.
    - With `startAt="streaming"`, the sheet scrolls the Streaming section to its top, using `scrollRef` and the section's `onLayout` y.
  - Discover subscribes with `onDiscoverFilters` and opens the Filters sheet with `startAt="streaming"`. It doesn't touch the frozen JSX.
  - `WhereToWatch`'s `edit-services`:
    - signed in: `router.push("/profile")`;
    - signed out: `showTab("/")`, then `requestDiscoverFilters("streaming")`.
  - `AuthLayout`: `<AboutBlock />` replaces the lone Privacy link, under the form.
  - `app/privacy.tsx`, the Delete account item: "Sign in, then open your profile (the picture at the top right) → Account → **Delete account**." "your profile" stays a link to `/profile`.
  - `app/rules.tsx:57`: "…on their profile, or in your profile → Privacy → Blocked people."
  - `screens.audit.ts` shot 16 waits for `sign-in-prompt` and `about-card`.
- [ ] **Step 5: Run everything.**
  - Run the Step 3 commands, then `npm run typecheck && npm run lint && npm test`, the full `npm run test:e2e`, and the frozen guard.
  - Expected: all pass. The full run is needed because many specs open `/profile`.
- [ ] **Step 6: Commit.** Subject: "Declutter: four tabs; the profile opens from the top bar; About on the sign-in pages; services in Filters".

### Task 3: Shared parts

**Files:**
- Create:
  - `src/components/ui/FrozenLook.tsx`;
  - `src/components/ui/legacyLook.ts`: today's Button and Chip styles, verbatim, read only inside `FrozenLook`;
  - `src/theme/blend.ts`;
  - `tests/unit/contrast.test.ts`;
  - `e2e/design.spec.ts`.
- Modify:
  - theme: `src/theme/colors.ts`, `src/hooks/useResponsive.ts`;
  - shared components: `src/components/ui/Button.tsx`, `src/components/ui/Chip.tsx`, `src/components/ui/Layout.tsx`, `src/components/ui/TextField.tsx`, `src/components/ui/States.tsx`, `src/components/movies/MovieCard.tsx`;
  - frozen-region wrappers: `app/(tabs)/index.tsx`, `app/swipe/[code].tsx`, `app/pick/[code].tsx`, `src/components/trailers/TrailerPlayer.tsx`;
  - pages that size from `pageWidth`: `app/(tabs)/lists.tsx`, `app/(tabs)/together.tsx`, `app/movie/[id].tsx`, `app/shared/[uid]/[listId].tsx`, `src/components/social/InPerson.tsx`.

**Interfaces:**
- **Decision: today's variant names alias the new looks,** so this task changes no Button call site. `primary` → Main, `secondary` and `outline` → Secondary, `ghost` → Quiet, `danger` → Main with the danger tone.
  - Screen tasks write the new names, drop `size`, and keep one Main per screen as they go. Task 11 converts any leftovers outside the frozen files.
  - Why: changing all 221 call sites here would be a diff without a design decision. The aliases make the whole app consistent at once, and no call site renders a look that doesn't exist.
- **Decision: frozen regions are pinned by region, not by copies.**
  - `FrozenLook({ children, off }: { children: React.ReactNode; off?: boolean })` provides a flag, and `useFrozenLook(): boolean` reads it. Inside it, `Button` (and so `ExternalLinkButton`) and `Chip` draw `legacyLook`'s pre-declutter styles for the variant and size they're given.
  - Copies would have meant import changes in `ExploreDeck`, `ShareRound` and `ActiveFilters`, which are frozen files, plus copies of `ShareLinkPanel`, `NfcInvite` and `ActiveFilters`. Pinning by region leaves every frozen file untouched, and the guard proves it is complete.
  - `ExploreDeck`, `ShareRound`, `ShareLinkPanel`, `NfcInvite`, `ActiveFilters`, `RoundPeople`, `SwipeDeck`, `LensRow` and `ViewSwitch` stay untouched.
  - Rule for every later change: a shared component drawn inside a frozen region, on any platform, either reads `useFrozenLook()` or keeps its styles.
    - Today these keep their styles: `AppText`, `LiveText`, `EmptyState`, `ErrorState` and `Skeleton` (all in `ExploreDeck`), and `Notice`.
    - `Notice` is drawn by `NfcInvite` in the Android invite panel, where the web guard can't see it.
- **`FrozenLook` wraps exactly:**
  - in `index.tsx`: the lens row, `ExploreDeck` and `searchRow(true)` in the cards view.
    - The grid's search bar isn't frozen (D1 covers the cards view), so it gets the new parts: Filters, chips and the field are 44 px or more there.
    - The view switch is the exception: it is a frozen file, and stays the same in both views.
  - in `swipe/[code].tsx`: the header row with `RoundPeople`, the swiping block with `swipe-progress` and `SwipeDeck`, and both placements of the invite panel. The join view, `RoundResults` and "Change my last answer" stay outside.
  - in `pick/[code].tsx`: the `SwipeDeck`.
  - `TrailerPlayer`'s modal content uses `<FrozenLook off>`, so the trailer layer looks the same wherever it opens. Its Close stays before the YouTube iframe, because Escape doesn't leave the iframe.
- **The top bar's Sign in becomes Main (48 high) through the alias;** the bar stays 64. This is chrome, so it doesn't count against a page's one Main.
- **`Button`:**
  - `variant?: "main" | "secondary" | "quiet" | "primary" | "outline" | "ghost" | "danger"` and `tone?: "default" | "danger"`. `size` is marked `@deprecated`: it is only read inside `FrozenLook`.
  - Main: 48 high, padding 20, radius 5, `primary` fill, `primaryText`, 16 `sansSemiBold`, 18 icon. Danger tone: `dangerStrong` fill and `#FFFFFF` text.
  - Secondary: 44 high, padding 16, transparent, 1 px `borderStrong`, `textStrong`, 15 semibold. Danger tone: `danger` border and text.
  - Quiet: 44 high, padding 12, no border, `primary` text, 15 semibold. Danger tone: `danger` text.
  - Disabled, pressed and hovered opacity as today (0.55, 0.85, 0.92).
- **`IconButton`:** the box is `Math.max(44, size + 16)` square, with a 22 default icon in `text`.
- **`Chip`:**
  - min height 44, padding 12, radius 5, 1 px `borderStrong`, 13 semibold label;
  - selected: fill `over(primarySoft, surface)`, `primary` border and text, and a leading `check` icon that replaces the chip's own icon;
  - exclude tone as today;
  - `ChipRow`'s gap stays 8.
- **`Segmented`:** segments look like chips (44 high, 8 apart, selected the same way, with the check), with no track behind them. They keep `flexGrow`, the `tablist`/`tab` roles and `scrollable`.
- **`over(top: string, bottom: string): string`** in `src/theme/blend.ts` composites an `rgba()` or `#RRGGBB` colour over a `#RRGGBB` one and returns `#RRGGBB`. Composited over `surface`, a selected chip's amber text has 4.84:1 in light; over the transparent page it would have 4.46:1.
- **In `Layout.tsx`:**
  - `Card`: `surface`, 1 px `border`, radius 8, padding 16 (24 when `isDesktop`), no shadow.
  - `RowCard({ children, testID })`: a Card with no vertical padding, a hairline between children.
  - `Row({ title, subtitle, subtitleTestID, left, right, onPress, href, chevron, testID, accessibilityLabel, accessibilityRole })`: min height 56, padding 12 top and bottom; pressable when it has `onPress` or `href`.
  - `PageTitle({ children, testID })`: display 36/40 under 600 px, 40/44 wider, role header.
  - `SectionHeader({ title, subtitle, subtitleTestID, action, testID })`: serif 24/28, an optional muted line, the action on the right.
  - `GroupLabel({ children, testID })`: 13/18 `sansSemiBold` in `textMuted`, role header.
  - `Container`'s `column` prop gives a 760 px column, and `ScrollScreen` passes `column` through as it passes `narrow`.
  - `Container`'s edge is 16, or 24 when `isDesktop`. An `edge?: number` prop overrides it: Discover's grid search bar passes 16, so it lines up with the grid.
  - `ToggleRow`: the switch's off track is `borderStrong`; the row is at least 48 high.
- **`useResponsive().pageWidth` = `contentWidth − (isDesktop ? 16 : 0)`:** the width inside a `Container`. Pages inside one size from it. Discover, the round and the pick page keep `contentWidth`, so Discover keeps its 16 px edge on desktop (a decision: its frozen cards view sizes itself from `contentWidth`).
- **`TextField`:**
  - border `borderStrong` (focus `primary`, error `danger`);
  - helper and error text in `muted` sans, no longer mono `caption`;
  - the password eye and the clear button are 44×44 Pressables.
- **`EmptyState`'s new prop `actionTestID?: string`.**
- **`MovieCard`:** quick-add is 44×44; the footnote is `muted` sans on one line.
- **Tokens** as in Global Constraints.

- [ ] **Step 1: Write the failing unit test** `tests/unit/contrast.test.ts`. It computes WCAG ratios from `palettes`, in both themes:
  - `borderStrong` against `background` and `surface` ≥ 3;
  - `#FFFFFF` on `dangerStrong` ≥ 4.5;
  - `primary` on `over(primarySoft, surface)` ≥ 4.5;
  - `tabInactive` on `tabBar` ≥ 4.5;
  - `textMuted` on `background` and `surface` ≥ 4.5;
  - `primaryText` on `primary` ≥ 4.5;
  - `over("rgba(255,255,255,0.5)", "#000000")` is `"#808080"`.
- [ ] **Step 2: Write the failing e2e test** `e2e/design.spec.ts`: "shared parts: Main 48, Secondary 44, icon buttons and chips 44 with a check when selected, inputs with a 3:1 edge":
  - on `/login`: `login-submit` is 48 high; `login-email`'s field border colour is `rgb(107, 98, 87)` in dark; `theme-toggle` is 44×44;
  - in the grid's `open-filters` sheet: `filters-apply` is 48 high and `filters-reset` 44; `sort-relevance` is at least 44 high, `aria-checked="true"`, with a check icon; the sheet's Close is 44×44.
- [ ] **Step 3: Run the tests and see them fail.** Run `npx jest tests/unit/contrast.test.ts --selectProjects unit` and `node scripts/run-e2e.js e2e/design.spec.ts --trace off --project=chromium`. Expected: FAIL.
- [ ] **Step 4: Implement in this order:**
  1. tokens and `blend.ts`;
  2. `FrozenLook` and `legacyLook` (Button and Chip), then wrap the frozen regions;
  3. run the frozen guard and see it pass with nothing restyled yet;
  4. restyle Button, IconButton, Chip, Segmented, the `Layout.tsx` parts, TextField, `EmptyState.actionTestID` and MovieCard;
  5. move pages to `pageWidth`; Discover's grid search bar passes `edge={16}`.
- [ ] **Step 5: Run everything.** Run the Step 3 commands, `npm run typecheck && npm run lint && npm test`, the full `npm run test:e2e`, and the frozen guard. Expected: all pass. Test changes are only for measured sizes, and each says why.
- [ ] **Step 6: Commit.** Subject: "Declutter: one button set, one card, three heading kinds, one spacing scale; frozen regions keep their look".

### Task 4: Discover outside the frozen part, its Filters, and Editor's Choice

**Files:**
- Modify:
  - `app/(tabs)/index.tsx`: below the frozen band, the grid header, and the heading tuples;
  - `src/components/swipe/SwipeHero.tsx`, `src/components/editorial/EditorsChoiceStrip.tsx`, `src/lib/programme.ts`, `src/components/movies/FilterSheet.tsx`;
  - `app/editors-choice/index.tsx`, `src/components/editorial/EditorialCard.tsx`, `src/components/editorial/EditorialListView.tsx`;
  - `e2e/helpers.ts`, `e2e/audit/screens.audit.ts` (shot 03).
- Test: `e2e/editors-choice.spec.ts`, `e2e/editorial.spec.ts`, `e2e/together.spec.ts`, `e2e/navigation.spec.ts`, `e2e/lenses.spec.ts`, `e2e/discover.spec.ts`, `e2e/cinephile.spec.ts`, `e2e/compat.spec.ts`, `e2e/responsive.spec.ts`, `tests/unit/programme.test.ts`.

**Interfaces:**
- Consumes Task 3's parts.
- Produces:
  - `DEFAULT_HEADING.eyebrow = ""`;
  - `SwipeHero()` with no `posters` prop;
  - FilterSheet's More filters toggle `filters-more` (`aria-expanded`);
  - in `e2e/helpers.ts`, `openMoreFilters(sheet: Locator)`: it clicks `filters-more` when it's collapsed.

- [ ] **Step 1: Write the failing tests and move the ones that follow cut elements.**
  - `editors-choice.spec.ts:13-74`: the strip tests run on `/` (the cards view). The loading height still equals the loaded height. The desktop bound is now 130 px, because the head is now a 44 px section heading row with its link; the phone bound and layout assertions stay. Add: `/?view=grid` has no `editors-choice-strip` and no `swipe-hero`.
  - `editorial.spec.ts:271-283`: with no programme there is no `discover-eyebrow`, and the strip is checked on `/`. Lines 369-399: an editor's own eyebrow "This week" still shows, with the strip checked on `/`.
  - `together.spec.ts:41-46`: reach Together by `tab-together`. The hero has no `swipe-hero-together`.
  - `navigation.spec.ts:145` and `:210`: wait for `result-count` and `lens-row` instead of `editors-choice-picks`. "Doesn't jump" keeps its 2.5 s check.
  - `lenses.spec.ts`: in the grid, lenses are one-line pills of `LensRow`'s compact height; there is no "No. 01", no "Lenses" eyebrow and no `discover-eyebrow` "Lens". The `discover-title` is the lens title.
  - The specs that press chips moved under More filters call `openMoreFilters` first: `discover.spec.ts`, `cinephile.spec.ts`, `compat.spec.ts`, `editorial.spec.ts`, `responsive.spec.ts`.
  - New, in `discover.spec.ts`:
    - "Filters opens on Sort, Streaming, Genres, Era and Who made it; More filters holds Themes, Studios, Country, Language, Reception, Runtime and Age rating, and opens by itself when one of them is set";
    - "the 'Choose one or more' and 'Choose any number' hints are gone";
    - "the grid opens on films: at 390×844 a `movie-card-*` is in the first viewport".
  - New in `discover.spec.ts`: the 320 px check, `expectFits` on `/?view=grid` with Filters open.
  - `tests/unit/programme.test.ts:39`: the built-in eyebrow is "".
- [ ] **Step 2: Run the tests and see them fail.** Run those specs with `node scripts/run-e2e.js <specs> --trace off --project=chromium` (add `--project=editorial` for `editorial.spec.ts`), and `npx jest tests/unit/programme.test.ts --selectProjects unit`. Expected: FAIL.
- [ ] **Step 3: Implement**, following the change list's sections "Discover — the cards view", "grid, lens, search", "Filters" and "Editor's Choice".
  - `SwipeHero`: a `Card` with the title "Swipe together", one line (the `PITCH`), Start swiping as Main and Join as Secondary.
    - The "Tonight" eyebrow, the poster fan and `swipe-hero-together` go.
    - Rows keep fixed heights so nothing below jumps.
  - The strip's head is a `SectionHeader` "Editor’s Choice", with its "All N lists" Quiet link (`editors-choice-all`, a 44 px target).
  - The strip's picks and the shelf's `EditorialCard`s take the one card look: radius 8, a 1 px `border`, no shadow. Covers keep their own frame.
  - `FriendsAreSaving`: `SectionHeader` "Your friends want to watch"; "Find films you all want" is Quiet. The eyebrow and the caption go.
  - The grid `header` drops the hero and the strip and passes `compact` to `LensRow`. The heading tuples for Search and Lens get `""`.
  - FilterSheet:
    - sections are `GroupLabel`s, in the order Sort, Streaming, Genres, Era, Who made it, then `filters-more` revealing the seven;
    - More filters starts open when the draft has any of those filters set;
    - the hints at `FilterSheet.tsx:430, 457, 529, 548` go.
  - Editor's Choice: the shelf's head is a `PageTitle` "Editor’s Choice" with "Programmed, not recommended" under it; the icon eyebrow goes. The list page's All / To watch / Seen, On my services and chapter chips are the shared `Chip` and `Segmented`.
  - `screens.audit.ts` shot 03 waits for `discover-title` to read the lens's title.
- [ ] **Step 4: Run the Step 2 commands, `npm run typecheck && npm run lint`, and the frozen guard.** Expected: all pass.
- [ ] **Step 5: Commit.** Subject: "Declutter: Discover below the cards, the grid, Filters and Editor's Choice".

### Task 5: The film page

**Files:**
- Create: `src/components/movies/SaveButton.tsx`, `e2e/movie.spec.ts`.
- Modify: `app/movie/[id].tsx`, `src/context/SaveMovieContext.tsx`, `src/components/diary/FilmDiary.tsx`, `src/components/movies/WhereToWatch.tsx`.
- Test: `e2e/movie.spec.ts`, `e2e/watchlists.spec.ts`, `e2e/navigation.spec.ts`, `e2e/discover.spec.ts`, `e2e/trailers.spec.ts`, `e2e/diary.spec.ts`.

**Interfaces:**
- **`SaveButton({ snapshot, lists, onQuickSave, onOpenPicker, loading }: { snapshot: MovieSnapshot; lists: ListSummary[]; onQuickSave: () => void; onOpenPicker: () => void; loading: boolean })`.** One control in two parts:
  - The main part, `save-movie`:
    - unsaved, it reads "Add to watchlist" and quick-saves;
    - in one list, it reads "In <name>";
    - in several lists, it reads "In N lists";
    - saved, it opens the picker.
    - It is Main when unsaved and Secondary when saved.
    - Its width is fixed: the width "Add to watchlist" needs as Main (measure it; about 210 px), set as a constant. A long name truncates on one line, so `choose-lists` never moves.
  - The chevron part, `choose-lists`: 44×44, label "Choose lists", `aria-haspopup="dialog"` and `aria-expanded`. It opens the list picker, saved or not.
- **`FilmDiary` splits into `MyFilmLogs({ movieId })`** (`my-film-logs`, `SectionHeader` "Your diary") **and `FriendReviews({ movieId })`** (`friend-reviews`). The page puts friend reviews in the Friends section.
- **List picker:** each checked list's row gets a Quiet "Open" (`saved-in-<listId>`), which closes the picker and opens the list.
- **Details:** the disclosure `movie-details-toggle` (`aria-expanded`) shows `movie-details`.

- [ ] **Step 1: Write the failing tests.**
  - `e2e/movie.spec.ts`:
    - "on a phone the poster sits beside the title, and the title, facts and save button are on the first screen": at 390×844, the poster is about 120 wide and its right edge is ≤ `movie-title`'s left. `movie-title`, `movie-facts` and `save-movie` are in the viewport.
    - "one save button: Add to watchlist, then In Watchlist, then In 2 lists; the chevron opens the picker, saved or not";
    - "Saved in is gone; the picker's checked lists each have Open, which opens the list";
    - "Watch trailer is in the action row; IMDb is a link inside Details, which starts collapsed (`movie-details-toggle` `aria-expanded="false"`) and holds Released, Status, Languages, Countries, Budget and Box office";
    - "the headings read About, Cast, More like this and Your diary, with no Synopsis, Ensemble or If you liked this";
    - "friends who saved the film and friends' reviews are one Friends section, not a card";
    - "Where to watch puts Add my services under the country at 320 px";
    - the 320 px `expectFits` check.
    - **Review Focus:** "the list picker works by keyboard and screen reader":
      - focus `choose-lists` and press Enter: a dialog named "Save to lists" appears;
      - Tab reaches the `list-option-*` items (role checkbox, with the list's name), and Space toggles one;
      - Escape closes it, with `choose-lists` focused.
  - `navigation.spec.ts:250-260` and `watchlists.spec.ts`:
    - "Saved in: …" becomes `save-movie` reading "In Watchlist" or "In 2 lists", plus the picker's `aria-checked` options and `saved-in-<id>` links;
    - "stays put" keeps its `CONTROLS` and its 1 px bound.
- [ ] **Step 2: Run the tests and see them fail.** Run `node scripts/run-e2e.js e2e/movie.spec.ts e2e/watchlists.spec.ts e2e/navigation.spec.ts e2e/trailers.spec.ts --trace off --project=chromium`. Expected: FAIL.
- [ ] **Step 3: Implement** the change list's "Film page" section.
  - Below 900 px, the hero is a row: a 120 px poster beside the title block. At 900 px and up, the 300 px column stays.
  - The action row: `SaveButton`, Mark watched, and Watch trailer (Secondary).
  - `SectionHeader`s replace the eyebrows.
  - The Details disclosure goes where the facts grid was.
  - The Friends section holds `friends-who-saved` (rows, no Card) and `FriendReviews`.
  - `WhereToWatch`'s header stacks below 600 px.
  - `JustWatchCredit` ("Where-to-watch data from JustWatch") is muted sans, not mono. Filters and the list page use it too.
- [ ] **Step 4: Run the Step 2 commands plus `e2e/discover.spec.ts`, `e2e/diary.spec.ts` and `e2e/streaming.spec.ts`; `npm run typecheck && npm run lint`; and the frozen guard.** Expected: all pass.
- [ ] **Step 5: Commit.** Subject: "Declutter: the film page".

### Task 6: Sign in, Create account, Reset password, sign-in prompts, Invite, and Watch together

**Files:**
- Modify:
  - auth: `src/components/auth/AuthLayout.tsx`, `app/login.tsx`, `app/register.tsx`, `app/forgot-password.tsx`;
  - sign-in prompts: `src/components/AppChrome.tsx` (`RequireAccount`) and every caller's `message`;
  - Invite: `app/invite/[uid].tsx`;
  - Watch together: `src/components/together/TogetherPitch.tsx`, `src/components/together/PickCard.tsx`, `app/(tabs)/together.tsx`;
  - text and tests: `app/privacy.tsx`, `e2e/helpers.ts` (`register`), `e2e/audit/screens.audit.ts` (shot 38).
- Test: `e2e/auth.spec.ts`, `e2e/confirm-email.spec.ts`, `e2e/find-friends.spec.ts`, `e2e/together.spec.ts`, `e2e/responsive.spec.ts`, `e2e/smoke.spec.ts`.

**Interfaces:**
- **Consumes** `AboutBlock`, `PageTitle` and the shared parts.
- **`register` (the e2e helper)** no longer fills `register-confirm`.
- **Sign-up** calls `signUp({ email, password, displayName, username })` and `SocialSignIn` without `findable`. So a new account is undecided, and `FindFriends` asks it (`findable-prompt`) on its first visit to Friends.

- [ ] **Step 1: Write the failing tests and move the ones for removed fields.**
  - `auth.spec.ts:65-80`: the "Passwords don't match" check becomes "the password field shows what you typed". Type into `register-password`, press "Show password", and the input's `type` is `text` with the typed value. The rest is unchanged.
  - Remove `register-confirm` fills from `auth.spec.ts`, `confirm-email.spec.ts`, `find-friends.spec.ts` and `helpers.register`.
  - `find-friends.spec.ts`:
    - `googleMember` no longer presses `register-findable`. Bea answers `findable-yes` on her first Friends visit; Cal answers `findable-no`. The entry assertions and "not asked again" stay.
    - Line 162: signed up with the form, Ann is asked on Friends (`findable-prompt` visible), answers `findable-no`, and isn't asked again.
    - Gus answers `findable-yes` after confirming his address; both entries are checked as before.
  - New, in `auth.spec.ts`:
    - "Sign in and Create account have no second eyelevel and no box, About at the bottom, and Create account has no Confirm password or Let friends find me";
    - "every sign-in prompt is a title and one line" (`/lists`, `/friends`, `/import`, `/diary/x`: `sign-in-prompt`'s message is one line at 1280).
  - `together.spec.ts`:
    - the pitch has the three lines "Add your friends", "See what you all want" and "Narrow it down, or let us pick", no step cards, and no "Browse films first";
    - no friends: one empty state "Who are you watching with?" with `together-find-people` (Main, "Find friends") and no `find-friends` card below it;
    - with friends: there is no "Watch together" eyebrow, no explainer and no group box;
    - `together-headline`'s "3 films you both want" becomes the `together-views` tab's count "(3)";
    - `together-count` is hidden while it equals the tab's count;
    - `toggle-hide-seen` reads "Hide seen";
    - `pick-for-us` is the only filled button;
    - suggestions are one line: "Like <titles>, and new to all of you".
  - `responsive.spec.ts`: the sign-up header test (line 183) and the Together tab step use a viewport short enough that the shorter pages still scroll, with the same assertions.
  - The 320 px `expectFits` checks: `/login`, `/register`, `/together` signed out and signed in.
  - `smoke.spec.ts`: the privacy text asserts "the first time you open Friends".
- [ ] **Step 2: Run the tests and see them fail.** Run `node scripts/run-e2e.js e2e/auth.spec.ts e2e/confirm-email.spec.ts e2e/find-friends.spec.ts e2e/together.spec.ts e2e/responsive.spec.ts e2e/smoke.spec.ts --trace off --project=chromium`. Expected: FAIL.
- [ ] **Step 3: Implement** the change list's sections "Sign in, Create account, Confirm email, Reset password", "Sign-in prompts", "Invite" and "Watch together".
  - `AuthLayout`: the 40 px brand and the Card go; the title is a `PageTitle` in the 440 px column; About stays at the bottom.
  - The create-account agreement (`SignUpAgreement`) keeps its Community rules and Privacy links, right under Create account.
  - Together's pick card (`PickCard`) is a plain `Card`, without the amber border. Its close is the 44 px `IconButton`.
  - `RequireAccount`: the title, one line (each caller's `message` at most about 50 characters), and Main "Sign in or create an account".
  - Invite: the eyebrow goes; one line; Create account as Main and Sign in as Secondary.
  - Together: the Filters button is always Secondary, with its count.
  - Privacy (`privacy.tsx:150`): "is off until you turn it on (on the Friends tab, the first time you open it, or in your profile’s privacy settings)".
  - `screens.audit.ts` shot 38 drops the `register-confirm` fill.
- [ ] **Step 4: Run everything.** Run the Step 2 command, `npm run typecheck && npm run lint && npm test`, the full `npm run test:e2e` (every spec registers through the helper), and the frozen guard. Expected: all pass.
- [ ] **Step 5: Commit.** Subject: "Declutter: the sign-in pages, sign-in prompts, Invite and Watch together".

### Task 7: My Lists, a list, a collection, the Send sheet, and a sent list's page

**Files:**
- Create: `src/components/ui/Menu.tsx`.
- Modify:
  - lists: `app/(tabs)/lists.tsx` (also tidy its imports: carry-in), `app/list/[id].tsx`, `src/components/movies/ListEditorSheet.tsx`;
  - sends: `src/components/send/SentSection.tsx`, `src/components/send/SendSheet.tsx`, `src/components/send/SendStatus.tsx`, `src/components/send/PickGrid.tsx`;
  - the pick page: `app/pick/[code].tsx`, outside the cards view and without touching `Picking`'s deck-size code. Ruling D7 (controller): the cards view stays as it is above and below the deck (its header text, switch row, progress and the line under it), because anything above a frozen region must keep its height (Task 3 found a 10 px move fails the guard's pick-deck shots);
  - the capture: `e2e/audit/screens.audit.ts` (shot 66).
- Test: `e2e/watchlists.spec.ts`, `e2e/send.spec.ts`, `e2e/streaming.spec.ts`, `e2e/social.spec.ts`.

**Interfaces:**
- **`Menu({ visible, onClose, title, items, testID }: { visible: boolean; onClose: () => void; title: string; items: MenuItem[]; testID?: string })`.**
  - `MenuItem = { key: string; label: string; icon?: IconName; onPress: () => void; tone?: "default" | "danger"; selected?: boolean; testID?: string }`.
  - It is a `Sheet` (max width 400) whose items sit in a `role="menu"` View. Each item is a 48 px row with `accessibilityRole="menuitem"`; `selected` adds a check. An item closes the menu, then runs `onPress`.
  - `menuTriggerProps(open: boolean): object` returns `{ "aria-haspopup": "menu", "aria-expanded": open }`.
  - react-native-web's Modal already closes on Escape, traps focus, and returns focus to the element that opened it (checked in `node_modules/react-native-web/dist/exports/Modal`).
- **`ListEditorSheet`'s new prop `onDelete?: () => void`.** It shows "Delete list" (`delete-list`) as Quiet danger at the bottom of the Edit sheet. Pressing it closes the sheet, then opens today's confirmation, whose button is Main danger.
- **testIDs:**
  - `list-sort` (the "Sort: <label>" trigger), whose items keep `list-sort-<key>`;
  - `row-menu-<movieId>` (the "⋯" trigger), whose items keep `move-<id>` and `remove-<id>`;
  - `send-list` stays; `list-send-<code>` is now a row.

- [ ] **Step 1: Write the failing tests and move the ones for moved elements.**
  - `watchlists.spec.ts` and `send.spec.ts` (4 tests): press `edit-list`, then `delete-list` inside `list-editor`, then the same `confirm-dialog`.
  - `remove-<id>` (`send.spec.ts:929`, `watchlists.spec.ts:82`): open `row-menu-<id>` first, then remove. Undo is unchanged.
  - `list-sort-title` (`watchlists.spec.ts:77`): open `list-sort`, then pick the item. The order assertion is unchanged.
  - New:
    - "the list header has Send and Edit; Send is hidden on an empty list; there's no 'Back to my lists' and no 'N movies · M watched'; Private reads 'Private'";
    - "All / To watch / Watched, Sort and On my services share one row";
    - "Sent is one card with a row per send; the whole row opens it, and Stop sharing stays";
    - "on desktop the list page is a 760 px column";
    - "My Lists: '3 lists' (`my-lists-count`), cards without 'Friends can see' or 'Private' text, Collections reads 'From lists you sent or were sent'";
    - carry-in: "someone with only collections sees one line, not 'No lists yet', above Collections". In `send.spec.ts`, after Sam finishes, Sam deletes Watchlist.
    - "a sent list's page: no eyebrows in the preview, intro, grid and done views (the cards view keeps its own, D7), no boxes around the intro or the done message, no caption under Sign in to pick; Report is a muted Quiet link at the end; the grid's Skip/Keep is one two-way choice 44 px high; the sender sees people as rows in one card and the QR panel not in a second card";
    - the 320 px `expectFits` checks: a list with titles like "Interstellar" (no mid-word break: the title's box is one word wide or wider), a collection, the Send sheet, and the pick page's preview, grid and done views.
    - **Review Focus:** "a row's ⋯ menu and Sort work by keyboard and screen reader":
      - Enter on `row-menu-<id>` opens a dialog named after the film, with items "Move or copy" and "Remove from <list>" (role menuitem);
      - Escape returns focus to the trigger;
      - Sort's items show the current one checked.
- [ ] **Step 2: Run the tests and see them fail.** Run `node scripts/run-e2e.js e2e/watchlists.spec.ts e2e/send.spec.ts --trace off --project=chromium`. Expected: FAIL.
- [ ] **Step 3: Implement** the change list's sections "My Lists", "A list, a collection" and "A sent list's page".
  - Rows: `RowCard`, with a neutral "⋯".
  - The list's title is a `PageTitle` and "Sent" is a `SectionHeader`, so both get the heading role they lack today.
  - The Send sheet gets one line of explanation. `ShareLinkPanel` is used as it is.
  - On the pick page, "Finish whenever you like…" under the deck stays as it is (ruling D6, controller: like Discover's line under the deck, it belongs to the cards view, which is frozen).
  - `screens.audit.ts` shot 66 opens `edit-list`, then `delete-list`.
- [ ] **Step 4: Run the Step 2 command plus `e2e/streaming.spec.ts` and `e2e/social.spec.ts`; `npm run typecheck && npm run lint`; and the frozen guard.** Expected: all pass, `pick-deck` included.
- [ ] **Step 5: Commit.** Subject: "Declutter: My Lists, a list, a collection, Send, and a sent list's page".

### Task 8: Swipe together's setup, join and results; Friends; someone's profile; a shared list

**Files:**
- Modify:
  - Swipe together: `app/swipe/index.tsx`; `app/swipe/[code].tsx` (the join view and the results' "Change my last answer" only; the swiping and invite parts stay untouched); `src/components/swipe/RoundResults.tsx`;
  - Friends: `app/(tabs)/friends.tsx`, `src/components/social/FindFriends.tsx`, `src/components/social/InPerson.tsx`, `src/components/social/UserRow.tsx`, `src/components/diary/FriendFeed.tsx`, `src/lib/feed.ts`;
  - profiles and shared lists: `app/user/[uid].tsx`, `app/shared/[uid]/[listId].tsx`;
  - tests: `e2e/helpers.ts`, `e2e/audit/screens.audit.ts` (seed and shot 72).
- Test: `tests/unit/feed.test.ts` (new), `e2e/swipe.spec.ts`, `e2e/social.spec.ts`, `e2e/safety.spec.ts`, `e2e/send.spec.ts`, `e2e/find-friends.spec.ts`, `e2e/in-person.spec.ts`, `e2e/diary.spec.ts`.

**Interfaces:**
- **Consumes** `Menu` and `menuTriggerProps` (Task 7).
- **Swipe together's setup** shows the first five sources in today's order, then a "More…" chip (`swipe-sources-more`) that shows the rest. A chosen source past the fifth stays shown.
- **In `src/lib/feed.ts`:**
  - `FeedRow = { kind: "event"; item: FeedItem } | { kind: "listed"; uid: string; listId: string; listName: string; events: FeedEvent[] }`;
  - `groupListedRuns(items: readonly FeedItem[], now?: number): FeedRow[]`. Two or more consecutive `listed` events by the same person into the same list, on the same `feedDay`, become one row.
- **The Add friends card** keeps `find-friends`. Inside it:
  - `people-search` and `people-results`;
  - the Quiet options `invite-friends`, `my-code`, `nearby-open`, `find-from-github`, and `find-by-email` ("Email or contacts"). `find-by-email` opens the email field and, where contacts work, `find-from-contacts`;
  - `in-person` on the group holding My QR code and People nearby;
  - `findable-prompt` at the top while undecided.
- **Someone's profile:** the trigger `user-more` ("More") opens a Menu with `user-report`, and `user-block` or `user-unblock`.
- **`openUserMenu(page)` in `e2e/helpers.ts`.**

- [ ] **Step 1: Write the failing tests.**
  - `tests/unit/feed.test.ts`:
    - three `listed` events by Sam into Favourites in a row give one row with 3 events;
    - another person's event between them gives two rows;
    - different lists stay separate;
    - one event stays an event row;
    - a run never crosses a day.
  - E2E:
    - "the people view starts with Friend requests, then Friends, then one Add friends card, then Sent requests"; "No friends yet" is a title only;
    - "the view tabs scroll sideways on a 320 px phone instead of wrapping";
    - "on desktop Friends is a 760 px column";
    - "a friend's run of adds reads 'Sam added 3 films to Favourites'";
    - "Report and Block are in More on a profile; 'You and Sam', the diary and shared lists are sections without boxes";
    - "Swipe together's setup: title and one line, no eyebrow, five sources and More…, no boxes; Got a code? and Your rounds today are sections";
    - "joining: no eyebrow, one line";
    - "results: no 'It's a match' above the heading".
    - The 320 px `expectFits` checks: Friends (all three views), a profile, `/swipe`, and a round's join and results.
    - **Review Focus:** "More on a profile works by keyboard and screen reader": Enter on `user-more`, items with role menuitem named Report and Block, Escape returns focus.
  - Moved: `send.spec.ts:593-650`, `safety.spec.ts` and the capture's seed and shot 72 call `openUserMenu` before `user-report` or `user-block`. `find-friends.spec.ts` contacts: `find-by-email`, then `find-from-contacts`.
  - Ruling PF8 (controller): `swipe.spec.ts:108`'s out-and-back drag (`drag(page, card, 60, -50)`) releases only after the finger is still. Add a pause of at least 150 ms (past `STILL_MS` 80) between the back move and `mouse.up`, through an option on `drag` in `e2e/swipe-helpers.ts` that only this step uses, so pending moves are delivered and the release velocity is 0. In CI's iPhone Safari engine the release was sometimes handled before the back moves, which counted a like. The test's comment already describes a still release. Test only: the swipe code stays frozen. Its assertion (still "1 of 10") is unchanged.
- [ ] **Step 2: Run the tests and see them fail.** Run `npx jest tests/unit/feed.test.ts --selectProjects unit` and `node scripts/run-e2e.js e2e/swipe.spec.ts e2e/social.spec.ts e2e/safety.spec.ts e2e/send.spec.ts e2e/find-friends.spec.ts e2e/in-person.spec.ts --trace off --project=chromium`. Expected: FAIL.
- [ ] **Step 3: Implement** the change list's sections "Swipe together", "Friends", "Someone's profile" and "Shared list".
  - Names and titles in the feed are underlined only on hover and focus.
  - `NfcInvite` and `QrCode` are used as they are.
- [ ] **Step 4: Run the Step 2 commands plus `e2e/diary.spec.ts`; `npm run typecheck && npm run lint`; and the frozen guard.** Expected: all pass, `round` and `round-invite` included.
- [ ] **Step 5: Commit.** Subject: "Declutter: Swipe together's setup and results, Friends, profiles and shared lists".

### Task 9: Your profile page

**Files:**
- Modify:
  - the page: `app/profile.tsx`. Its sheets and cards may move to `src/components/profile/*.tsx` if the file stays over about 600 lines;
  - About: `src/components/About.tsx` (its `appearance={false}` use);
  - helpers and scripts: `e2e/helpers.ts`, `scripts/readme-screenshots.js` (`setServices`, `setColor`), `e2e/audit/screens.audit.ts` (seed services; shots 45, 77, 79, 80).
- Test: `e2e/navigation.spec.ts`, `e2e/diary.spec.ts`, `e2e/find-friends.spec.ts`, `e2e/social.spec.ts`, `e2e/safety.spec.ts`, `e2e/auth.spec.ts`, `e2e/streaming.spec.ts`, `e2e/watchlists.spec.ts`, `e2e/editorial.spec.ts`.

**Interfaces:**
- **The page, top to bottom:**
  1. the header: avatar, name (`profile-name`), `@username`, bio, the four stats (`profile-stat-*`, each a 44 px target), and Edit profile (Main, `edit-profile`);
  2. one Settings `RowCard`:
     - Diary (`open-diary`): it opens the diary, with subtitle `diary-card-counts` ("3 logs · 2 in 2026");
     - Privacy (`settings-privacy`): it expands in place, with `aria-expanded`, to the `toggle-*` switches and `blocked-people`;
     - Streaming services (`settings-streaming`): it opens `ServicesSheet`;
     - Movie preferences (`settings-preferences`): it opens a sheet with `fav-genre-*`, the language chips, `save-preferences` and `browse-my-genres`;
     - Appearance: `theme-mode`, inline;
     - Account (`settings-account`): it expands to the sign-in methods, `profile-email` ("only you can see your email"), `change-password`, `delete-account` (Quiet danger), and the deletion line in muted sans with `privacy-link`.
     - Privacy and Account expand in place, so they never open a sheet over a sheet.
  3. editors only: an Editor group, `editor-desk-card`, with two rows: `open-editor-desk-profile`, and the reports row (`reports-card` around `reports-link`);
  4. Recent activity (`activity`), the last 5, with `activity-show-all`;
  5. `<AboutBlock appearance={false} />`;
  6. Sign out (Secondary, `sign-out`), last.
- **Cut:** the ratings chart, the recent logs, and Import on the profile. Import lives on the diary page (Task 10).
- **Avatar swatches** are 44×44 radios named after their colours ("Indigo", "Blue", "Teal", "Green", "Orange", "Purple", "Pink", "Brown", "Navy", "Cyan", in `AVATAR_COLORS` order), with testIDs `avatar-color-<hex without #>`.
- **`openProfileSection(page: Page, section: "privacy" | "account" | "streaming" | "preferences"): Promise<void>` in `e2e/helpers.ts`:** it goes to `/profile`, then expands the row or opens its sheet.

- [ ] **Step 1: Write the failing tests and move the ones for moved sections.**
  - New:
    - "the profile is a header with Edit profile, then one Settings card, Recent activity, About and Sign out; Diary, Privacy, Streaming services, Movie preferences, Appearance and Account are rows";
    - "no ratings chart, recent logs or Import on the profile; the email is inside Account";
    - "Recent activity shows 5 and Show all";
    - "an editor sees one Editor group with two rows";
    - "avatar colours have names" (`getByRole("radio", { name: "Indigo" })`);
    - at 320 and at 1280, `expectFits`, and the page height at 412×915 is under 2 screens before anything is opened.
  - Moved:
    - `toggle-*` in `social.spec.ts` and `find-friends.spec.ts`, and `blocked-people` in `safety.spec.ts`: call `openProfileSection(page, "privacy")` first;
    - `change-password`, `delete-account` and `profile-email` in `auth.spec.ts` and `find-friends.spec.ts`: call `openProfileSection(page, "account")` first;
    - the signed-in services in `streaming.spec.ts`: "streaming";
    - `fav-genre-35`, `save-preferences` and `browse-my-genres` in `navigation.spec.ts`: "preferences";
    - activity older than 5 items (`watchlists.spec.ts:121-122`): press `activity-show-all` first;
    - `diary.spec.ts:94-97` checks "Interstellar" on `diary-page`, not `diary-card`; `:309` reads `diary-card-counts` on the row;
    - `:237` reaches Import through the diary page (Task 10 owns that control).
- [ ] **Step 2: Run the tests and see them fail.** Run `node scripts/run-e2e.js e2e/navigation.spec.ts e2e/social.spec.ts e2e/safety.spec.ts e2e/auth.spec.ts e2e/find-friends.spec.ts e2e/streaming.spec.ts e2e/watchlists.spec.ts --trace off --project=chromium`. Expected: FAIL.
- [ ] **Step 3: Implement** the change list's "Your profile" section.
  - `scripts/readme-screenshots.js`: `setServices` opens `settings-streaming`; `setColor` clicks `avatar-color-<hex>`.
  - `screens.audit.ts`:
    - the seed's services go through `settings-streaming`;
    - shot 45 waits for `open-diary` and `activity`;
    - shot 77 waits for `settings-privacy` instead of `blocked-people`;
    - shot 79 expands Privacy first;
    - shot 80 expands Account first.
- [ ] **Step 4: Run everything.** Run the Step 2 command, the full `npm run test:e2e`, `npm run typecheck && npm run lint`, and the frozen guard. Expected: all pass.
- [ ] **Step 5: Commit.** Subject: "Declutter: your profile page".

### Task 10: The diary and a log, Import, the editor's tools, toasts, privacy and rules, docs, release notes

**Files:**
- Modify:
  - the diary, log and Import: `app/diary/[uid].tsx`, `app/log/[uid]/[id].tsx`, `app/import.tsx`;
  - the editor's tools: `app/editor/index.tsx`, `app/editor/[slug].tsx`, `app/editor/programme.tsx`, `app/reports.tsx`;
  - toasts: `src/context/FeedbackContext.tsx`;
  - privacy and rules: `app/privacy.tsx`, `app/rules.tsx`;
  - docs and release notes: `docs/FEATURES.md`, `docs/DEVELOPMENT.md`, `DEPLOYMENT.md`, `README.md` (where any of them names the Profile tab or the old layout), `release-notes/1.2.3.md`.
- Test: `e2e/diary.spec.ts`, `e2e/editorial.spec.ts`, `e2e/safety.spec.ts`, `e2e/smoke.spec.ts`, `e2e/watchlists.spec.ts`.

**Interfaces:**
- **Consumes** `isTabPath` (Task 2).
- **The diary page's Import control has testID `open-import`** (today `diary-import`).
  - A non-empty diary shows it in the header. An empty diary shows it as the empty state's action, "Import your history", via `actionTestID`.
  - An empty diary shows no counts, ratings or tabs.
  - The diary's title is a `PageTitle`, so it gets the heading role it lacks today.
- **Toasts** sit at `bottom = insets.bottom + (isTabPath(pathname) ? (web ? 72 : 88) : 16)`.

- [ ] **Step 1: Write the failing tests.**
  - `diary.spec.ts`:
    - "an empty diary shows only its empty state, with Import your history (`open-import`)";
    - `:237`: Import via `/diary/<uid>` and `open-import`.
  - "a log's Report review and comment flag are muted Quiet, 44 px".
  - "Import's privacy note is muted sans".
  - "the editor's desk: New list is the one Main, each built-in list's Create draft is Secondary, View the shelf is Quiet".
  - "Reports: Delete comment is Quiet danger, Mark handled is Secondary".
  - "toasts sit 16 px above the bottom on pages without a tab bar and above the tab bar on tabs".
    - Signed in, on `/movie/157336`, after `save-movie`, the toast's bottom is the viewport height minus 16 (±2), and it doesn't cover `save-movie`.
    - On `/?view=grid`, after a `quick-add-<id>`, it's 72 up.
  - The privacy page (`smoke.spec.ts`), carry-in P26:
    - `privacy-send` says "about 30 days" and "about 90 days";
    - `privacy-delete` names "your profile (the picture at the top right)";
    - `privacy-find-friends` says "on the Friends tab, the first time you open it" (the words Task 6 wrote);
    - "Updated <the date of this change>". Keep the smoke assertions in step.
  - The 320 px `expectFits` checks: the diary, a log, Import, the editor's desk and Reports.
- [ ] **Step 2: Run the tests and see them fail.** Run `node scripts/run-e2e.js e2e/diary.spec.ts e2e/safety.spec.ts e2e/smoke.spec.ts --trace off --project=chromium` and `--project=editorial` for `e2e/editorial.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the change list's sections "Diary, a log", "Import", "Editor's desk…", "Toasts and confirmations" and "Privacy, Community rules".
  - Privacy and rules keep every word except the ones above. Their headings become `SectionHeader`s.
  - Docs: four tabs, the profile from the top bar, services in Filters, About on the sign-in pages. Edit in each file's style.
  - `release-notes/1.2.3.md` gets a third bullet, in the file's style: "**A simpler eyelevel.** Four tabs: your profile opens from your picture at the top. One kind of button, card and heading everywhere, fewer boxes and shorter text on every screen, streaming services in *Filters*, and *About*, the community rules and privacy on the sign-in page. The swipe cards are as they were."
- [ ] **Step 4: Run the Step 2 commands, `npm run typecheck && npm run lint && npm test`, and the frozen guard.** Expected: all pass.
- [ ] **Step 5: Commit.** Subject: "Declutter: the diary, Import, the editor's tools, toasts, privacy, docs and release notes".

### Task 11: Verification, the second audit, and the owner's report

**Files:**
- Create:
  - `tests/unit/spacingScale.test.ts`;
  - `docs/superpowers/decisions/2026-12-23-declutter.md`: decisions made while building, and the remaining issues;
  - `.superpowers/sdd/2026-12-23-declutter/report.md` (git-ignored): the owner's A–E report.
- Modify:
  - `e2e/audit/screens.audit.ts`: the layout checks;
  - any file the checks flag;
  - files still using legacy Button names outside the frozen files.

**Interfaces:**
- **Consumes** `frozenParts` and `FROZEN_FILES` (Task 1).
- **The layout checks in `screens.audit.ts`.** Every shot also records, in `manifest.json`'s `layout`:
  1. horizontal overflow: `scrollWidth > innerWidth + 1`, or a visible element past the right edge that isn't inside a horizontal scroller;
  2. interactive elements under 44×44: `a`, `button`, `input`, and `[role=button|link|tab|checkbox|radio|switch|menuitem]`.
  - The target check skips:
    - inline text links (an `a` whose computed `display` is `inline`);
    - anything inside a `frozenParts` box;
    - anything inside `lens-row` or `discover-view` wherever they appear. They're frozen files, whose 36 and 34 px targets go to E.
  - With `AUDIT_STRICT=1` the test fails on any entry.
- **`tests/unit/spacingScale.test.ts`** scans `app/**` and `src/**` `.tsx` style literals for `gap`, `rowGap`, `columnGap`, `padding*` and `margin*`. It skips `FROZEN_FILES`, `legacyLook.ts`, and lines marked `// spacing-ok: <why>`.
  - It passes only for 0, 4, 8, 12, 16, 24, 32 and 48.
  - Off-scale values snap: 2→4, 6→8, 10→12, 14→16.
  - Exception: a component a frozen region draws keeps its values, marked `// spacing-ok: drawn in a frozen region`, unless it reads `useFrozenLook()`. These are `AppText`, `LiveText`, `EmptyState`, `ErrorState`, `Skeleton` and `Notice`, plus the frozen JSX in the three mixed files.

- [ ] **Step 1: Write the spacing test and the layout checks.**
  - Run `npx jest tests/unit/spacingScale.test.ts --selectProjects unit`. Expected: it lists the off-scale values left.
  - Snap them; run again. Expected: PASS.
- [ ] **Step 2: Convert any `variant="primary|outline|ghost|danger"` and any Button `size=` left outside the frozen files** to `main`, `secondary`, `quiet`, or `tone="danger"`.
  - Run `grep -rnE 'variant="(primary|outline|ghost|danger)"|size="(sm|md|lg)"' app src | grep -vE "ExploreDeck|ActiveFilters|ShareLinkPanel|NfcInvite|legacyLook"`.
  - Expected: only the round's Invite toggle in `app/swipe/[code].tsx`, which is inside `FrozenLook`.
- [ ] **Step 3: Take the after shots with the checks on.** Run `E2E_AUDIT=1 AUDIT_STRICT=1 SKIP_BUILD=0 AUDIT_OUT=.superpowers/sdd/2026-12-23-declutter/audit/after node scripts/run-e2e.js e2e/audit/screens.audit.ts --project=audit --trace off`.
  - Expected: `1 passed`, with `manifest.json` showing no missed shots and an empty `layout` everywhere.
  - Fix and re-run until it does. A layout entry that can't be fixed without touching a frozen region goes to E, with the reason.
- [ ] **Step 4: Run everything.** Run `npm run typecheck && npm run lint && npm test && npm run test:rules && npm run test:e2e`, then the frozen guard with a fresh build. Expected: all pass, and the guard reports 28 identical regions and an empty frozen-file diff.
- [ ] **Step 5: The second audit pass.**
  - For every bullet of the change list's section 4, and for sections 2, 3 and 5, compare the before and after shots, and the screen at 320 and 1280.
  - Mark each bullet done, done differently (and why), or not done (and why).
  - Check one Main per screen against the change list's named main actions.
  - Fix what's undone and in scope, then re-run Step 4.
- [ ] **Step 6: Write the owner's report** at `.superpowers/sdd/2026-12-23-declutter/report.md`, citing before and after pairs by file name. The controller presents it to the owner as a review page, as with the change list.
  - **A. Audit coverage:**
    - the 97 screens and states × 3 viewports (306 before shots, and the after count);
    - the components examined (buttons, cards, headings, spacing, type and colour, navigation, accessibility);
    - the areas excluded: D1–D4's regions.
  - **B. Changes:** per screen, what was cut, merged, moved and simplified, from Step 5's marks; the shared parts and tokens; the typography and text; navigation.
  - **C. Bottom navigation:**
    - exactly four tabs, with the 320 and 1280 shots;
    - the Profile tab is removed;
    - how every profile feature is reached from `header-profile`, and where the signed-out parts went (Filters, About on the sign-in pages).
  - **D. Testing:**
    - every command run, with its counts;
    - the frozen guard (28 regions, both themes, the file diff);
    - the layout checks;
    - responsive verification at 320, 412 and 1280;
    - keyboard and screen-reader checks;
    - Android: what was covered by code paths and tests, and that no device or emulator ran here.
  - **E. Remaining issues:**
    - the lens pills' `aria-selected` and their 36 px targets (D3). They're in the grid too, because it uses the same `LensRow`;
    - the view switch's 34 px height, in both views;
    - the search field cut to "S…" on the iPhone SE, and the search stand-in's 1.3:1 edge (D1);
    - `borderStrong`'s dark value nudged from `#6A6156` to `#6B6257`;
    - anything Step 3 or Step 5 couldn't fix;
    - decisions the owner may want to revisit:
      - the header's Sign in as Main;
      - Discover's 16 px desktop edge;
      - the grid's search bar now drawn with the new buttons and chips, while the frozen row over the cards keeps the old ones.
- [ ] **Step 7: Write the decisions doc** in the style of `docs/superpowers/decisions/2026-12-23-send-a-list.md`: the decisions in this plan and any made while building, and E. Then commit `tests/unit/spacingScale.test.ts`, `e2e/audit/screens.audit.ts`, `docs/superpowers/decisions/2026-12-23-declutter.md`, and every file Steps 1–5 changed. Subject: "Declutter: verification, spacing scale and the second audit".
