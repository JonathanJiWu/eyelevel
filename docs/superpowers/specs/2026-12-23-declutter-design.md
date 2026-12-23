# A simpler eyelevel: decluttering the whole app

Design, 2026-12-23. Approved by the owner ("Go").

The owner's request is a comprehensive UI declutter, UX audit and simplification, implemented and verified, not just recommended. In their words:
> "Transform the application into a cleaner, simpler, more intuitive, and visually cohesive product. Every screen should feel intentional. Every visual element should serve a purpose."

Their mandatory conditions:
> "Exactly four bottom navigation tabs, with the Profile tab removed and profile functionality retained through the existing top profile/user section. The car-swapping portion must remain untouched."

## Reading of the request

- **"Car-swapping" means the card-swiping part.** The owner has called it the "card swapping stage" before. It covers:
  - Discover's cards view: the swipe deck, the lens chips right above it, and the buttons and line under it;
  - Swipe together's swiping screens.

  These stay exactly as they are. Everything else is in scope, including the rest of Discover (the grid and the sections below the cards).
- **Simplify, don't rebuild:**
  - every feature, data flow and setting keeps working;
  - the dark cinema look, the fonts and the colours stay.
- **Why:** an app that feels calm and obvious to a first-time visitor, without losing anything it can do.

## The approach (approved)

1. **Audit every screen.**
   - About 30 screens, signed out and signed in, on a phone (Pixel 7, iPhone SE) and on a desktop, with screenshots.
   - For each screen, list what to cut, merge or move, and why. The guiding principles are the owner's: minimalism, less to think about, clear hierarchy, consistency, progressive disclosure, accessibility.
   - The list is added to this document as "The change list", with the before shots.
2. **Show the owner the change list once,** since how it looks is theirs to judge. Then plan and build it.
3. **Shared parts first, then screens.** Shared parts:
   - one set of buttons (main, secondary, quiet);
   - one card style;
   - one kind of section heading;
   - one spacing scale.

   Then each screen: one obvious main action, fewer boxes inside boxes, and shorter, plainer text.
4. **Prove it:**
   - before and after screenshots at the same sizes;
   - the full test suite;
   - a second audit pass;
   - the owner's report (A–E: coverage, changes, bottom navigation, testing, remaining issues).

**Order:** after Send a list lands. The cleanup touches the same screens (My Lists, list pages), and the audit should cover the new Send, Collections and link pages too.

## Decided

- **Bottom navigation:** four evenly spaced tabs: Discover, Watch together, My Lists, Friends.
  - **Profile leaves the tab bar.** It opens from the top bar's profile button as a full page with a back button, and keeps everything it has today:
    - profile details;
    - privacy settings;
    - blocked people;
    - streaming services;
    - About;
    - Check for updates;
    - sign out;
    - delete account.
  - No empty fifth slot, dead route or stale reference remains.
- **Signed out:**
  - The top bar keeps **Sign in**.
  - The streaming-services choice moves into Discover's **Filters**, where it's used.
  - About moves to the bottom of the sign-in page as well as the profile page: the developer, community rules, privacy, the TMDB credit, and Check for updates in the app. That way the privacy policy and community rules stay reachable in the app without an account, as the app stores require.

## Constraints

- **Tests:** they keep passing. Where an element is removed or moved, its tests move with it and stay as strong. No test is deleted to make room.
- **Accessibility:** contrast, touch targets of at least 44 points, keyboard navigation and screen-reader labels are kept or improved.
- **Privacy page:** what it says about the app stays true.
- **Releases:** the website gets it at merge, and the Android app in its next version.

## Left to the audit and the builder

- **The per-screen change list:** the audit writes it, and the owner sees it once before building.
- Exact spacing values, component names and file layout, following the codebase's patterns.

## The change list

Written by the audit on December 23, 2026, with the controller's rulings D1–D4 (section 7). Shown to the owner once as a review page with the before shots: https://claude.ai/artifact/CsTmSo2jNjKhuKYZxTM7Zv (private to the owner). The full set of 306 before shots is in the git-ignored audit folder, `.superpowers/sdd/2026-12-23-declutter/audit/before/`, and can be taken again with `e2e/audit/screens.audit.ts`.

Audit for the approved declutter (`docs/superpowers/specs/2026-12-23-declutter-design.md`) of the product at `f1e2a95` (the two commits since, `3c874c9` and `63478d0`, are docs only). Nothing in the product changed; this is what the build will change, screen by screen.

**How the shots were taken.** `e2e/audit/screens.audit.ts` (committed in `4a9719f`; Playwright project `audit`, only with `E2E_AUDIT=1`), against the emulators and the `dist-e2e` build of `f1e2a95`. Same names before and after:
`.superpowers/sdd/2026-12-23-declutter/audit/before/<viewport>/<NN-screen-state>.png`, viewports `pixel-7`, `iphone-se` (the 320-wide one), `desktop` (1280×860 at 2×). Dark theme (the app's own look; `AUDIT_SCHEME=light` re-takes them light). Full page: the app scrolls inside its screens, so the spec makes the page as tall as the screen's content and stitches window-sized pieces (Playwright's own full-page shot resizes the window, and an emulated phone then draws the computer layout). Sheets and dialogs are shot as they open, then once per screenful as they scroll (`-2`, `-3`…). `manifest.json` lists every file, the pages cut at the height limit, and anything missed.

**Data in the shots.** Alex (lists with films, a private list sent by link, a collection with Sam, two diary logs with a like and two comments, Netflix and Criterion as services, Rex blocked, a request from Jo and one to Kim), Sam (friend; lists, a review in Alex's feed), Kim / Lee / Sam at each stage of Alex's link, two Swipe together rounds (one finished with 3 matches, one at card 3 of 10), Eddie (editor: a draft list, a draft programme, two open reports), Ola (sends a list for the Send sheet), and a new account per viewport (Nia) for the confirm-email panel and the empty states.

**What I looked at.** Every screen on Pixel 7. iPhone SE for the cramped ones: Discover (cards, grid, Filters), film page, list picker, log sheet, Watch together, a list, Friends, Profile, Swipe together setup and results, the pick grid. Desktop for wide-layout problems: Discover, Filters, film page, Watch together, a list, Friends, signed-out Profile, Create account, Editor's Choice list, editor's desk, programme; the rest as contact sheets. Totals: 306 shots — Pixel 7 101, iPhone SE 105, desktop 100 (97 screens each plus scroll parts); none missed.

---

### 1. Inventory

Every shot is in all three folders, as `<shot>.png`; sheets and dialogs also have `<shot>-2.png`… for their scroll parts (listed in `manifest.json`). *Frozen* = card swiping, captured for completeness; no change is proposed for the frozen part.

**Signed out**

| Shot | Screen · state | Notes |
|---|---|---|
| `01-discover-cards` | Discover, cards (`/`) | **Frozen:** lens pills, deck, deck buttons, the line + Sign in under it, the search row (search, view switch, Filters) and On my services (ruling D1). In scope below: Swipe together card, Editor's Choice. |
| `02-discover-grid` | Discover, grid | cut at three screen heights (it loads more as you scroll); so are 03, 05, 56 |
| `03-discover-lens` | Discover, a lens on | |
| `04-discover-search-suggestions` | Discover, typing a search | window only |
| `05-discover-search-results` | Discover, search results | |
| `06-discover-no-results` | Discover, nothing found | empty state |
| `07-discover-filters` | Filters sheet | + `-2` … `-5` (desktop `-4`) |
| `08-movie` | Film page | |
| `09-movie-trailer` | Film page, trailer layer | window only (YouTube stood in for) |
| `10-movie-not-found` | Film not found | error state |
| `11-editors-choice` | Editor's Choice shelf | |
| `12-editors-choice-list` | Editor's Choice list | cut at the height limit (69 films) |
| `13-together` | Watch together, pitch | `/compare` redirects here |
| `14-lists` | My Lists, sign-in prompt | |
| `15-friends` | Friends, sign-in prompt | |
| `16-profile` | Profile tab, signed out | services, appearance, About, credits |
| `17-login` | Sign in | |
| `18-register` | Create account | |
| `19-register-errors` | Create account, errors | |
| `20-forgot-password` | Reset password | |
| `21-forgot-password-sent` | Reset password, sent | |
| `22-privacy` | Privacy | same signed in; cut at the height limit on Pixel 7 |
| `23-rules` | Community rules | same signed in |
| `24-swipe-start` | Swipe together setup, guest | |
| `25-round-join` | A round, joining as a guest | |
| `26-pick-preview` | A sent list, preview | |
| `27-pick-unavailable` | A sent list, unavailable | |
| `28-invite` | Invite | signed in it redirects to the inviter's profile |
| `29-not-found` | Page not found | |
| `30-list-signed-out` … `37-reports-signed-out` | Sign-in prompts: a list, someone's profile, a shared list, a diary, a log, import, editor's desk, reports | one component; the list editor and programme pages show the same gate |

**A new account (Nia)**

| Shot | Screen · state | Notes |
|---|---|---|
| `38-confirm-email` | Confirm your email | right after Create account |
| `39-lists-new` | My Lists (just the Watchlist) | |
| `40-list-empty` | A list, empty | |
| `41-friends-new` | Friends, people, no friends | |
| `42-friends-activity-new` | Friends, activity, no friends | |
| `43-friends-incoming-new` | Friends, likes & comments, none | |
| `44-together-no-friends` | Watch together, no friends | |
| `45-profile-new` | Profile, new | |
| `46-diary-empty` | Diary, empty | |
| `47-import` | Import, choose a file | |
| `48-import-preview` | Import, preview | after choosing a Letterboxd export |
| `49-editor-not-editor` | Editor's desk, not an editor | |
| `50-user-not-friends` | Someone's profile, not friends | |
| `51-shared-not-friends` | A shared list, not friends | |
| `52-diary-private` | A diary, private | |
| `53-log-private` | A log, private | |
| `54-toast` | A toast (film added) | window only |

**Signed in (Alex)**

| Shot | Screen · state | Notes |
|---|---|---|
| `55-discover-cards-signed-in` | Discover, cards | **Frozen** as 01; in scope below: Swipe together, Editor's Choice, "Your friends want to watch" |
| `56-discover-grid-signed-in` | Discover, grid | |
| `57-movie-signed-in` | Film page: in a list, rated, logged, a friend has it, a friend's review | |
| `58-movie-list-picker` | List picker | sheet (+ `-2` on the SE) |
| `59-movie-log-sheet` | Log a film | sheet (+ `-2` on the SE) |
| `60-together` | Watch together with Sam | |
| `61-together-pick` | Pick for us | |
| `62-lists` | My Lists, lists and Collections | |
| `63-lists-new-sheet` | New list | sheet |
| `64-list` | A list with its Sent section | |
| `65-list-edit-sheet` | Edit list | sheet |
| `66-list-confirm-delete` | Delete list? | dialog |
| `67-collection` | A collection | |
| `68-friends-activity` | Friends, activity | |
| `69-friends-incoming` | Friends, likes & comments | |
| `70-friends-people` | Friends, people: a request in, one out, a friend | |
| `71-user-friend` | A friend's profile | |
| `72-report-sheet` | Report | sheet (+ `-2` on the SE) |
| `73-shared-list` | A friend's shared list | |
| `74-diary` | Your diary | |
| `75-diary-friend` | A friend's diary | |
| `76-log-entry` | A log with a like and comments | |
| `77-profile` | Profile tab | 4,300 px on Pixel 7 |
| `78-profile-edit-sheet`, `79-profile-blocked-sheet`, `80-profile-delete-sheet` | Edit profile, Blocked people, Delete account | sheets (78 + `-2` on the SE) |
| `81-swipe-start-signed-in` | Swipe together setup, member, rounds today | |
| `82-round-swiping` | A round, card 3 of 10 | **Frozen** whole: the swiping screen, its header, people and invite panel (ruling D2) |
| `83-round-invite` | A round, invite panel open | **Frozen** whole (ruling D2) |
| `84-round-results` | A round, 3 matches | |
| `85-pick-status` | A sent list, the sender's own page | |
| `86-editorial-list-signed-in` | Editor's Choice list, signed in | cut at the height limit (as 12) |

**Others**

| Shot | Screen · state | Who |
|---|---|---|
| `87-pick-start` | A sent list, Start | Kim |
| `88-pick-cards` | A sent list, cards, 1 of 4 | Lee · **frozen** deck |
| `89-pick-grid` | A sent list, grid | Lee |
| `90-pick-done` | A sent list, done | Sam |
| `91-send-sheet` | Send this list | Ola |
| `92-send-sheet-link` | Send: the link and the share panel | Ola |
| `93-editor-desk` | Editor's desk | Eddie |
| `94-editor-list` | List editor, a draft | Eddie · cut at the height limit on phones |
| `95-programme` | Discover programme editor, a draft | Eddie |
| `96-reports` | Reports, two open | Eddie |
| `97-profile-editor` | Profile tab, an editor | Eddie |

**Not shot** (same parts as shots above, or web can't show them): the import's matching / saving / done steps; unknown Editor's Choice list and missing / expired rounds (the empty state in 10 and 29); Change password, Country, chapter, film-search and lens sheets; My QR code, People nearby and email look-up panels; the "removed sign-ins" panel; the old-account rules agreement. Android only: Check for updates, NFC, contacts.

---

### 2. Shared parts today

**Buttons.** 228 `<Button>`s in 5 variants × 3 sizes, 14 combinations in use: primary 69, outline 63, secondary 43, ghost 39, danger 3, switched at run time 11; md 42 px 133, sm 34 px 82, lg 50 px 8 (`src/components/ui/Button.tsx:33-42`). Plus `IconButton` (28, a 38 px circle, `Button.tsx:120`), `ExternalLinkButton` (8) and 39 hand-made `Pressable`s that act as buttons or links (search stand-in `app/(tabs)/index.tsx:616`, profile stats `app/(tabs)/profile.tsx:124`, blocked / reports rows `profile.tsx:241, 345`, swatches `profile.tsx:866`). "secondary" (filled) and "outline" (bordered) do the same job side by side: Edit profile (secondary) next to Sign out (outline) `profile.tsx:146-161`; In 1 list (secondary) / Choose lists (outline) / Watched (secondary or outline) `app/movie/[id].tsx:312-331`. Filled amber also marks selected chips and segments (`src/components/ui/Chip.tsx:32, 109`), so one screen often has 3–4 amber fills (Watch together: the friend chip, Hide seen, the view tab and Pick for us).

Proposed set (`Button` keeps its name and testIDs; variants renamed). Frozen parts keep their current look exactly (ruling D4):
- **Main** — filled `primary`, text `primaryText`, 48 high, radius 5, 16 semibold. One per screen.
- **Secondary** — transparent, 1 px `borderStrong` (new token: dark `#6A6156`, light `#8C8172`, 3:1 on the page), text `textStrong`, 44 high. Replaces secondary and outline.
- **Quiet** — text only in `primary`, 44 high touch area. Replaces ghost and the amber text links used as buttons.
- Destructive is a tone, not a fourth button: Quiet in `danger` for the way in (Delete account, Delete list); Main in a darker `danger` (`#B4442F` in dark, white text 5.5:1) only inside the confirmation.
- One size (44; Main 48). `sm` 34 goes. **Icon button**: 44×44, 22 icon, `text` colour.
- **Chip** (choices, filters): 44 high, 8 apart, radius 5; selected = `primarySoft` fill, `primary` border and text, a check icon. Segments the same. Only Main is filled amber.

**Cards.** `Card` (`src/components/ui/Layout.tsx:50-57, 122`: `surface`, hairline border, radius 8, padding 16) is used 47 times in 23 files; at least 14 other boxes copy it with their own radius / border / padding: list cards (border 1, `app/(tabs)/lists.tsx:107-111`), list rows (padding 10, `app/list/[id].tsx:249, 325`), user rows (`src/components/social/UserRow.tsx:118`), shared-list rows (padding 12, `app/user/[uid].tsx:184-187`), Swipe together card (`src/components/swipe/SwipeHero.tsx:70`), share panel (`src/components/swipe/ShareRound.tsx:28`), round people (`src/components/swipe/RoundPeople.tsx:35`), Editor's Choice picks (radius 5, `src/components/editorial/EditorsChoiceStrip.tsx:99`), editorial cards (`src/components/editorial/EditorialCard.tsx:26`), pitch steps (`src/components/together/TogetherPitch.tsx:50`), the pick card (amber border, `src/components/together/PickCard.tsx:46`), toasts. Cards sit inside cards: the find-friends prompt (`src/components/social/FindFriends.tsx:212`), the share panel in the sender's page (`src/components/send/SendStatus.tsx:142`); and every send in a list's Sent section is a box of its own (`src/components/send/SentSection.tsx:46`). Radii in use: 3, 5, 8, 12, 16, 20, 24, 30, 34, pill.

Proposed: **one card** — `surface`, 1 px `border`, radius 8, padding 16 (24 on desktop), no shadow. Never a card in a card. Things in a list are **rows** in one card, split by hairlines, not a box each. Posters keep their own frame. Radii: 5 (controls), 8 (cards, sheets), round.

**Section headings.** Seven treatments: `SectionHeader` (title 27 + muted line, 6 uses, `Layout.tsx:59`); a mono-caps eyebrow over a title (59 eyebrows, 28 in amber) — "From your friends / Your friends want to watch" (`index.tsx:659-662`), "Ensemble / Cast" and "If you liked this / More like this" (`movie/[id].tsx:499, 536`), "Discover together / New to all of you" (`app/(tabs)/together.tsx:644-649`); an eyebrow alone as the heading (Filters sections `src/components/movies/FilterSheet.tsx:58-68`, "Synopsis" `movie/[id].tsx:405`, "From friends" `src/components/diary/FilmDiary.tsx:86`); a `heading` (21) as the title ("Got a code?" `app/swipe/index.tsx:167`, round results `src/components/swipe/RoundResults.tsx:131`); `display` with 19 size overrides from 32 to 54 (`app/reports.tsx:150`, `app/editors-choice/index.tsx:298`, `movie/[id].tsx:270`); card titles (34); and five local `Section`s (`app/privacy.tsx:284`, `app/rules.tsx:88`, `app/editor/programme.tsx:628`, `RoundResults.tsx:128`, `FilterSheet.tsx:58`).

Proposed: **page title** (display 36 on phones, 40 wider; once per page; no eyebrow over it), **section heading** (serif 24, optional one muted line, an action on the right), **group label** inside sheets and forms (13 semibold sans, `textMuted`). Mono caps stay for metadata (credit roles, chapter numbers, counts), never as or above a heading.

**Spacing.** Tokens 4 / 8 / 12 / 16 / 24 / 32 (`src/theme/colors.ts:85`) are used 416 times; 258 spacing values are raw numbers, 142 of them off the scale: 6 (51), 2 (37), 10 (23), 3 (12), 14 (6), and 1, 5, 9, 11, 18, 48, 56, 80 — e.g. chips `Chip.tsx:141-149` (11 / 6), list rows (10), the search stand-in `index.tsx:712` (12 / 46).

Proposed: **4 · 8 · 12 · 16 · 24 · 32 · 48** only. Page edge 16 (24 desktop); 24 between sections; 12 between items; 8 between related controls; 4 between lines of one item. Off-scale values snap (2→4, 6→8, 10→12, 14→16).

**Type and colour.** Palette and fonts stay. Mono (Courier Prime) for metadata only, not sentences: today helper text (`src/components/ui/TextField.tsx:89`), notes and credits ("Where-to-watch data from JustWatch", "Finish whenever you like…", the deletion warning `profile.tsx:187`) are mono → muted sans.

---

### 3. Navigation

**Tab bar.** Today: five tabs — Discover · Together ("Watch together" from 600 px) · My Lists · Friends (badge) · Profile (`app/(tabs)/_layout.tsx:52-100`); mono caps 11 px. On an iPhone SE all five labels are cut ("DISCOV…", "TOGETH…"). After: **four, evenly spaced** — Discover · Together (label "Watch together" read out; "Watch together" written from 600 px) · My Lists · Friends; the Profile tab goes (`_layout.tsx:91-98`) with its comment "Five tabs leave little room on phones" (`_layout.tsx:65`). Labels fit on the SE at 80 px a tab. Light theme: inactive tabs `#7A7062` are 4.1:1 → use `textMuted` (5.0:1).

**Top bar.** Today: wordmark (to Discover) · theme toggle · avatar (signed in) or Sign in. After: unchanged look. The avatar opens **Profile as a page over the tabs with a back button** (the stack header every other page has); Sign in stays for signed-out visitors.

**Every way to the profile, and what happens to it.** The route stays `/profile`, so links keep working; it moves from the tab group to the root stack (`app/(tabs)/profile.tsx` → `app/profile.tsx`, a `Stack.Screen` titled "Profile").

| Where | Today | After |
|---|---|---|
| Top bar avatar `src/components/AppChrome.tsx:132` | `showTab("/profile")` | `router.push("/profile")` (no-op when already there) |
| Profile tab `app/(tabs)/_layout.tsx:91-98` | tab | removed |
| `TabPath` `src/lib/navigation.ts:5` | includes "/profile" | removed |
| Your own `/user/<you>` `app/user/[uid].tsx:80` | `<Redirect href="/profile">` | unchanged (route kept) |
| Privacy page `app/privacy.tsx:246-249` | link "Profile → Account → Delete account" | "your profile (the picture at the top right) → Account → Delete account" |
| Rules `app/rules.tsx:57` | "Profile → Privacy → Blocked people" | "your profile → Privacy → Blocked people" |
| Where to watch `src/components/movies/WhereToWatch.tsx:113` | "Add my services" → `/profile` | signed in: `/profile` (Streaming services); signed out: opens Discover's Filters at Streaming |
| Filters note `FilterSheet.tsx:104` | "Save the services you have in your profile…" | replaced by the services choice in Filters |
| Profile stats, Sign out, Delete account `profile.tsx:127, 156, 978` | `showTab(...)` from a tab | unchanged (`showTab` closes the page back to the tab) |
| Tests: `e2e/navigation.spec.ts:56-90`, `e2e/responsive.spec.ts:92-108` | tap `tab-profile` | open with `header-profile`; the "tap the current tab to scroll up" check moves to the My Lists tab |
| `tests/unit/navigation.test.ts:8-23` | fixture tab names include "profile" | use real tab names |
| `scripts/readme-screenshots.js:194, 203, 573`, 26 e2e `goto("/profile")` | route | unchanged |

**Signed out: About, privacy, community rules.** Sign in (top bar) → the bottom of the sign-in page has **About**: the developer (two lines), Community rules, Privacy, the TMDB credit, Appearance (System / Light / Dark) and, in the Android app, Check for updates. The same block is on Create account and at the bottom of the profile page. The create-account agreement keeps its Community rules and Privacy links. Streaming services move into Discover's Filters (§4).

---

### 4. Per screen

In the order a person meets them. **cut / merge / move / simplify / restyle** — what — why. Every screen also gets the shared buttons, card, headings and spacing (§2); that isn't repeated.

#### Discover — the cards view (01, 55) · frozen deck
- The search row under the deck (search, view switch, Filters) and On my services stay as they are: they're inside the frozen frame (ruling D1). On the SE the search field is cut to "S…": a remaining issue for the owner.
- **simplify** the Swipe together card (`SwipeHero.tsx`): title "Swipe together", one line, Start swiping · Join; **cut** the "Tonight" eyebrow, the poster fan and "Match watchlists →" (the Together tab is one tap away) — less to read, no duplicate way.
- **restyle** the Editor's Choice strip's mono label to the section heading; keep its "All 11 lists" link — consistency.
- **cut** "From your friends" over "Your friends want to watch" and the caption under the row (`index.tsx:659, 701-703`); "Find films you all want" becomes Quiet — minimalism.
- Main action: the deck (frozen); below it, **Start swiping**.

#### Discover — grid, lens, search (02–06, 56)
- **cut** the Swipe together card and the Editor's Choice strip from the grid (`index.tsx:296-297`); they stay on the cards view, the front page. Today a phone shows no film on the first screen of the grid — hierarchy, progressive disclosure.
- **restyle** the lenses as the same one-line pills as over the cards (`LensRow compact`): no "No. 01", no blurb (the lens's blurb already shows under the heading) — one lens style.
- **simplify** the heading: no default eyebrow "Tonight's programme" (`src/lib/programme.ts:17`; an editor's own eyebrow still shows), no "Lens" / "Search" eyebrows — the title says it.
- Search suggestions, "Few exact matches" note, "— Fin —", the empty state: keep.
- Main action: **open a film**; search and Filters are the tools.

#### Discover — Filters (07)
- **move** "my services" here (from the signed-out Profile card): the Streaming section gets "All my services" plus "Choose my services" (the same picker, saved on the device or the account); the profile note goes — design decision.
- **simplify** to five open sections (Sort, Streaming, Genres, Era, Who made it) and **More filters** for Themes, Studios, Country, Language, Reception, Runtime, Age rating — Hick's law; today it's five screens on a phone.
- **cut** hints that only say "Choose one or more" / "Choose any number" (`FilterSheet.tsx:430, 457, 529, 548`) — less text.
- Main action: **Show results**.

#### Film page (08, 57; list picker 58, log 59, trailer 09, not found 10)
- **simplify** the top on phones: poster ~120 px beside the title instead of 220 px above it (`movie/[id].tsx:158`), so title, facts and the main action are on the first screen — hierarchy.
- **merge** Add to watchlist / In N lists and Choose lists into one save button with a list menu (keeps `save-movie` and `choose-lists`): it reads "In Noir" / "In 2 lists" once saved — one control, not two that open the same picker.
- **cut** the "Saved in:" line (`movie/[id].tsx:346-358`); each checked list in the picker gets "Open" — the button already names the list.
- **move** Watch trailer up into the action row (today after the facts, `movie/[id].tsx:489`); IMDb becomes a Quiet link in Details.
- **merge** "1 friend has this" (a card) and "From friends" reviews into one Friends section without a box.
- **simplify** headings: About, Cast, More like this, Your diary — no "Synopsis", "Ensemble", "If you liked this" eyebrows.
- **move** Released / Status / Languages / Countries / Budget / Box office into **Details** (collapsed) (`movie/[id].tsx:478-485`) — progressive disclosure.
- **simplify** Where to watch on narrow screens: "Add my services" under the country, not beside it (on the SE the country wraps to three lines).
- List picker, log sheet, trailer layer, not found: keep.
- Main action: **Add to watchlist**.

#### Editor's Choice — shelf, list (11, 12, 86)
- **simplify** the shelf's head: title "Editor's Choice", the tagline "Programmed, not recommended" as its line; **cut** the icon eyebrow above (`app/editors-choice/index.tsx:292-299`).
- **restyle** the list page's controls (All / To watch / Seen, On my services, chapter chips) to the shared chips; the editorial look (backdrop, kicker, chapters) stays — it's content.
- Main action: **open a list** / **mark a film seen**.

#### Watch together — signed out, no friends, with friends (13, 44, 60, 61)
- **cut** the "Watch together" eyebrow on all three (the tab says it) (`TogetherPitch.tsx`, `together.tsx:432, 736`).
- signed out: **merge** the three numbered step cards into three short lines with icons, no boxes; keep Create a free account (Main) and Sign in (Secondary); **cut** "Browse films first" (Discover is a tab).
- no friends: one empty state, "Who are you watching with?", **Find friends** (to Friends); **cut** the copy of the Find-friends card below it (`together.tsx:751`) — it lives on Friends.
- with friends: **cut** the explainer and the box around the group (`together.tsx:429-438`); **cut** the counts under "30% match" (`together.tsx:505-508`) and the "3 films" line when it equals the tab's count (`together.tsx:566-573`) — same numbers as the tabs.
- **simplify** "Hide films any of you have seen" → "Hide seen"; chips selected in soft amber, so Pick for us is the only filled button.
- **simplify** the suggestions: no "Discover together" eyebrow; one line ("Like Parasite, Your Name. and Amélie, and new to all of you").
- **restyle** card footnotes ("Like Parasite", "On Netflix") as muted sans, one line each, not amber mono.
- Main action: **Create a free account** (signed out) · **Find friends** (no friends) · **Pick for us**.

#### Sign in, Create account, Confirm email, Reset password (17–21, 38)
- **cut** the second, 40 px "eyelevel" above the form (`src/components/auth/AuthLayout.tsx:31-32`) — the top bar has it.
- **cut** the box around the form (`AuthLayout.tsx` Card); the narrow column is enough — fewer boxes.
- **move** About to the bottom of Sign in and Create account (developer, rules, privacy, TMDB credit, Appearance, Check for updates), replacing the lone "Privacy" link (`AuthLayout.tsx:43`) — design decision.
- Create account: **move** "Let friends find me" out of the form (`app/register.tsx:139-145`); the Friends tab asks it the first time (`FindFriends.tsx:211`, shown while undecided) and Profile → Privacy keeps it — progressive disclosure. **cut** Confirm password: the password field shows what you typed (its eye button) — fewer fields.
- **restyle** helper text in muted sans (today mono).
- Confirm email: keep (one main action, "I've confirmed it").
- Main actions: **Sign in** · **Create account** · **Send reset link**.

#### Sign-in prompts (14, 15, 30–37)
- **simplify** to one line under the title; same component everywhere (`RequireAccount`, `AppChrome.tsx:151`).
- Main action: **Sign in or create an account**.

#### My Lists (39, 62; New list 63)
- **cut** the visibility text on each card ("· Friends can see", "· Private", `lists.tsx:127`): the icon (labelled) says it.
- **simplify** the subtitle to "3 lists" (`lists.tsx:54`, keeps `my-lists-count`); watched and rated counts are on the profile.
- **simplify** "Made from lists you sent or were sent" → "From lists you sent or were sent".
- Main action: **New list**.

#### A list, a collection (40, 64, 67; Edit 65, Delete 66, Send 91–92)
- **cut** "Back to my lists" (`app/list/[id].tsx:303`): the back button and the tab do it.
- **simplify** the header to Send (Main) and Edit; **move** Delete into the bottom of the Edit sheet as Quiet danger — the destructive action leaves the top row.
- **merge** the five sort chips (`list/[id].tsx:201-205`) into one "Sort: Recently added" control; All / To watch / Watched and "On my services" stay on that same row — one row of controls instead of three.
- **cut** "4 movies · 2 watched" (`list/[id].tsx:193-195`) — the tabs show the counts; **simplify** "Private — only you can see this list" → "Private".
- **simplify** each film's actions: the watched toggle stays; Move or copy and Remove go into a "⋯" menu on the row (keeps `move-<id>`, `remove-<id>`), neutral, not red (Undo is offered). On the SE today the three 38 px buttons squeeze titles until they break mid-word ("Interstella / r").
- **simplify** Sent: one card with a row per send, the whole row opens it (no "View" link); Stop sharing stays.
- **hide** Send on an empty list instead of showing it disabled.
- **simplify** (desktop): the page in a 760 px column, like a sent list's page; today each row stretches to 1,200 px with its buttons 1,000 px from the title, and the three tabs span the screen.
- Send sheet: one line of explanation; the link, QR and share buttons stay.
- Main action: **Send**.

#### A sent list's page (26, 27, 85, 87–90) · frozen deck in 88
- **cut** the eyebrows "Sent to you", "Alex Rivera sent you", "Alex Rivera's "Noir"" (`app/pick/[code].tsx:116, 234, 292`) — the title says it.
- **cut** the caption under "Sign in to pick" (`pick/[code].tsx:81`) — it repeats the button.
- **cut** the box around the intro and the done message (`pick/[code].tsx:114, 290`).
- **restyle** Report as a muted Quiet link at the end (today amber with a flag, `pick/[code].tsx:98`).
- grid: each film's Skip / Keep as one two-way choice, 44 px (today two 34 px buttons).
- sender's page: people as rows in one card; the QR panel not in a second card (`SendStatus.tsx:142`).
- Main actions: **Sign in to pick** · **Start** · **Finish** · **Open your collection** · (sender) **Send the link**.

#### Swipe together — setup, join, invite, results (24, 25, 81, 83, 84) · frozen deck in 82, 83
- **simplify** setup: title "Swipe together" and one line, no eyebrow (`app/swipe/index.tsx:107-115`); five sources and "More…" (11 chips today, `:120-124`) — Hick's law; **cut** the three boxes (`:105, 165, 188`): "Got a code?" and "Your rounds today" become sections.
- join: **cut** the eyebrow (`app/swipe/[code].tsx:235`); one line under the title.
- invite panel: frozen with the swiping screen (ruling D2); unchanged. The Send sheet shares `ShareLinkPanel` with it, so Send sheet changes must leave the round's panel as it is.
- results: **cut** "It's a match" over the heading (`RoundResults.tsx:67`).
- Main actions: **Start a round** · **Join and start swiping** · **Send the link** · **Pick one for us**.

#### Friends — people, activity, likes & comments (41–43, 68–70)
- **move** Friend requests and Friends to the top of the people view (today under three cards, `app/(tabs)/friends.tsx:247-251`) — what needs you comes first.
- **merge** "Find people", "Add friends in person" and "Find friends you know" into one **Add friends** card: the search field, then one row of Quiet options (Invite link · My QR code · People nearby · GitHub · Email or contacts) — one box, not three.
- **simplify** "No friends yet" to its title (`friends.tsx:276-280`); its text repeats the card above.
- **simplify** (desktop): Friends in the same 760 px column (rows and tabs stretch to 1,200 px today).
- **simplify** the view tabs (Activity · Likes & comments · Friends) to scroll sideways on phones like Watch together's; on the SE they wrap onto two lines today.
- activity: **merge** a friend's run of "added X to <list>" into one item ("Sam added 4 films to Favourites"); names and titles underlined on hover and focus only — less noise.
- Main action: **Add friends** (people) · **Read and reply** (activity).

#### Someone's profile (50, 71; Report 72)
- **move** Report and Block into a "More" menu on the profile (`app/user/[uid].tsx:129-134`) — rare and destructive; same testIDs inside.
- **merge** "You and Sam", Diary and Shared lists into sections without boxes.
- Main action: **Watch together** (friend) · **Add friend** (not yet).

#### Shared list (51, 73)
- Keep; shared parts only. Main action: **open a film**.

#### Diary, a log (46, 52, 53, 74–76)
- empty diary: **cut** the counts, ratings and tabs while there's nothing (`app/diary/[uid].tsx:168-184`), and the header Import (the empty state has "Import your history") — duplicate.
- log: "Report review" and the comment flag in muted Quiet.
- Main action: **open an entry** · **Post**.

#### Import (47, 48)
- **restyle** the privacy note in muted sans (today mono). Main action: **Choose files** · **Import**.

#### Your profile — from the top bar (45, 77, 97; sheets 78–80; 16 goes)
- **simplify** to: header (avatar, name, @username, bio, the four counts) + **Edit profile**; then one Settings card of rows — Diary, Privacy, Streaming services, Movie preferences, Appearance, Account; Recent activity; About; Sign out last.
- **cut** the ratings chart and recent logs from the profile (`profile.tsx:619-631`); the Diary row opens the diary, which has both — progressive disclosure.
- **move** Import from the profile's Diary card (`profile.tsx:635`) to the diary page only (it's there, `diary/[uid].tsx:165`); on the SE the button runs past the card's edge today.
- **move** the email line under the name (`profile.tsx:107-111`) into Account (on the SE it wraps over three mono lines beside the avatar).
- **move** Sign out from beside Edit profile (`profile.tsx:147-161`) to the end — Edit profile is the one main action.
- **move** the genre and language chips (30) and the service chips (18) behind their rows (sheets) — today the page is 4,300 px tall on a Pixel 7 (five screens; nine on the SE).
- **simplify** Recent activity to the last 5 with "Show all".
- **merge** Credits into About (`profile.tsx:741-755`); About: two lines and Quiet links; "Buy me a coffee" not Main (`profile.tsx:730`).
- **merge** (editors) the Editor's desk card and the Reports row into one Editor group of two rows (`profile.tsx:208-252`).
- signed out (16): the tab is gone; its streaming card moves to Filters, Appearance and About to the bottom of Sign in.
- Main action: **Edit profile**.

#### Invite, Not found (28, 29)
- Invite: **cut** the "You're invited" eyebrow; one line. Main action: **Create account**.
- Not found: keep. Main action: **Go to Discover**.

#### Privacy, Community rules (22, 23)
- **restyle** headings; keep every word except where it names the old layout: "Profile → …" (`privacy.tsx:246-249`, `rules.tsx:57`) and "when you sign up" for Let friends find me (`privacy.tsx:150`) — so the page stays true.
- Main action: none (reading).

#### Editor's desk, list editor, programme, reports (49, 93–96)
- Shared parts only (buttons, headings, spacing); these are working tools and their structure stays.
- desk: **restyle** each built-in list's "Create draft" as Secondary (11 filled amber buttons on one screen today, `app/editor/index.tsx:180`); New list stays Main; "View the shelf" Quiet.
- reports: Delete comment in Quiet danger, Mark handled Secondary.
- Main actions: **New list** · **Publish** · **Mark handled**.

#### Toasts and confirmations (54, 66)
- Keep. Toasts keep their coloured edge; confirmations use the Main-danger button only when the action deletes.
- **simplify** where toasts sit: always 72 px up for a tab bar (`src/context/FeedbackContext.tsx:85`), so on pages without one they cover the button they confirm (54: "Added to Watchlist" over "In 1 list"); 16 px from the bottom there.

---

### 5. Accessibility notes

**Touch targets under 44** (react-native-web ignores `hitSlop`, so on the web the drawn size is the target):
- Buttons: `sm` 34 and `md` 42 (`Button.tsx:42`) — 215 of 228 buttons.
- Icon buttons 38 (`Button.tsx:120`): header theme toggle, list-row actions, sheet close; the comment flag and delete at 34 (`app/log/[uid]/[id].tsx:273-282`); the pick card's close 36 (`PickCard.tsx:55`).
- Chips ~32 (`Chip.tsx:141-149`), segments ~34 (`Chip.tsx:155-162`), lens pills 36 (`LensRow.tsx:28`; frozen over the cards).
- Film cards' quick-add 34 (`src/components/movies/MovieCard.tsx:96-104`); header avatar 32 (`AppChrome.tsx:133`); avatar colour swatches 34 (`profile.tsx:1005`).
- Inline text links ~20 tall (film facts `movie/[id].tsx:276-289`, activity rows, "All 11 lists").

**Contrast:**
- White on the danger button, dark theme: 3.75:1 (`Button.tsx:38`).
- Light theme inactive tab labels: 4.13:1 at 11 px (`colors.ts:78`).
- Input borders and the off state of switches use `border`: 1.3–1.5:1, under the 3:1 a control's edge needs (`TextField`, `Layout.tsx:107`).
- (Pass: `textMuted` 4.5–6.4:1 — 4.51 on `surfaceAlt` in light, just over; `primary` text 5.1–9.0:1; main button text 5.7–8.5:1.)

**Labels and roles:**
- Avatar colours are read as hex ("Color #7C5CFC", `profile.tsx:870`).
- Lens buttons use `aria-selected` on a button (`LensRow.tsx:121`) — a pressed state needs `aria-pressed`. Frozen (over the cards): a remaining issue for the owner (ruling D3).
- Page titles without the heading role: a list's title (`list/[id].tsx:174`), the diary's (`diary/[uid].tsx:156`), "Sent" (`SentSection.tsx`).

**Keyboard:** no trap seen in the shots. The trailer layer puts Close before YouTube's iframe because Escape doesn't leave the iframe (`src/components/trailers/TrailerPlayer.tsx:114`); keep that order.

**Small text:** 11 px mono caps (eyebrows, tab labels) and 12 px mono for sentences are hard to read; the changes above cut most eyebrows and move sentences to sans.

---

### 6. Risks

Tests that assert on what moves (they move with the element and keep their checks):
- **Profile tab**: `e2e/navigation.spec.ts:56-90` ("the avatar opens your profile from every page…", taps `tab-profile`), `e2e/responsive.spec.ts:92-108` (taps `tab-profile`). `e2e/helpers.ts:191-195` `signOut` keeps working (`/profile`, `sign-out`).
- **Saved in**: `e2e/navigation.spec.ts:250-260`, `e2e/watchlists.spec.ts` (`saved-in`). **Choose lists**: `e2e/helpers.ts:216-227` `addToLists` (used by most specs) needs `choose-lists` to keep opening the picker, saved or not.
- **Delete list** into the Edit sheet: `e2e/send.spec.ts` (`delete-list`, 4 tests), `e2e/watchlists.spec.ts`. (`e2e/editorial.spec.ts`'s `delete-list` is the editor's, unaffected.)
- **Row menu on a list**: `remove-<id>` (`e2e/send.spec.ts:929`, `e2e/watchlists.spec.ts:82`) opens the row's "⋯" menu first; `move-<id>` isn't pressed by any test.
- **Report / Block** into a menu: `e2e/send.spec.ts:593-650` (`user-block`), `e2e/safety.spec.ts` (`user-report`, `user-block`).
- **Sign-up**: `register-findable` (`e2e/find-friends.spec.ts:38, 210`) moves to the Friends prompt (`findable-yes`); `register-confirm` (`helpers.ts:112`, `auth.spec.ts`, `confirm-email.spec.ts`, `find-friends.spec.ts`) goes with Confirm password.
- **Streaming, signed out**: `e2e/streaming.spec.ts:30-48` sets services on `/profile` (`streaming-settings`, `service-search`) → Filters.
- **About / Credits**: `e2e/smoke.spec.ts:27-108` (`about-card`, `about-coffee`, `about-contact`, `credits-card`) → the About block (same testIDs; credits inside About).
- **Discover grid**: `e2e/editors-choice.spec.ts:13-74` checks the strip in `/?view=grid` (loading, place, phone layout) → the cards view; `e2e/editorial.spec.ts:271-283, 369-399` expects "Tonight's programme" as the built-in eyebrow and the strip on `/?view=grid`; `e2e/together.spec.ts:41-46` follows `swipe-hero-together` (cut) → use the tab.
- **Lenses as pills in the grid**: `e2e/lenses.spec.ts`, `editorial.spec.ts` (`lens-*` testIDs kept).
- **More filters**: `e2e/discover.spec.ts`, `cinephile.spec.ts`, `compat.spec.ts`, `editorial.spec.ts`, `responsive.spec.ts` press country / language / runtime / age-rating / reception / studio / theme chips that move under More filters: they open it first (testIDs kept).
- **Copy the tests read**: Watch together counts (`together-headline`), list page counts, "Hide films any of you have seen" (`toggle-hide-seen` kept), the empty-state texts.
- **testIDs to keep while elements move:** `header-profile`, `sign-out`, `profile-screen`, `profile-*`, `toggle-*`, `blocked-people`, `delete-account`, `change-password`, `open-diary`, `open-import`, `privacy-link`, `about-*`, `theme-mode`, `streaming-settings`, `save-movie`, `choose-lists`, `saved-in-*`, `toggle-watched`, `log-film`, `friends-who-saved`, `friend-reviews`, `my-film-logs`, `send-list`, `edit-list`, `delete-list`, `list-visibility`, `list-sends`, `together-*`, `pick-*`, `swipe-hero-*`, `editors-choice-*`, `friends-saving*`, `lens-*`, `discover-*`, `people-search`, `find-friends`, `in-person`, `incoming-requests`, `friends-list`, `outgoing-requests`, `user-*`.

Other things a change might break:
- `/profile` moves out of `(tabs)` (`app/(tabs)/profile.tsx` → `app/profile.tsx`): expo-server serves it from the new build's routes (`server/index.js:55`); it needs the stack's header with Back like other pages (web: `AutoHideStackHeader`; Android: the native header).
- The tab bar's "tap the current tab to scroll to the top" no longer applies to Profile.
- Privacy page must stay true (sign-up no longer asks Let friends find me; where Delete account is).
- The editors' programme can set an eyebrow; only the built-in default goes.
- Shared parts touch every screen (Button 228 uses, Chip, Card): build them first and re-run this audit (`E2E_AUDIT=1 SKIP_BUILD=1 node scripts/run-e2e.js --project=audit --trace off`, `AUDIT_OUT=…/audit/after`) for the before/after pairs.

---

### 7. Rulings (controller, before the plan)

- **D1.** On Discover's cards view, the frozen frame runs from the lens pills down to and including the search row (search, view switch, Filters) and On my services. The audit's "Filters as an icon button on phones" is dropped. Why: the row sits inside the cards view's frame (it was built with the swipe section), and the owner's exclusion is "do not modify, redesign, refactor, or otherwise alter". Cost if wrong: on the smallest phones the search field stays cut to "S…".
- **D2.** Swipe together's round screen while swiping is frozen whole: header, people, the deck and its controls, and the invite panel above or beside the deck. The audit's cut of "Get everyone in" is dropped. Cost if wrong: one heading stays.
- **D3.** Frozen code isn't changed, even invisibly. The lens pills' `aria-selected` (should be `aria-pressed`) and their 36 px targets go on the remaining-issues list for the owner. Cost if wrong: two small accessibility gaps stay until the owner says.
- **D4.** Shared parts must not change frozen screens. Wherever a frozen part uses a shared component (Button, IconButton, Chip, the view switch, LensRow, the deck), it keeps its exact look. The build proves it: the frozen regions are compared pixel by pixel before and after (aligned to their own top, since the tab bar and header may change), and the frozen files show no diff. Cost if wrong: some duplicated styling kept for the frozen parts.
