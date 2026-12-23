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
