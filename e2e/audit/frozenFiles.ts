/**
 * The files only the frozen card-swiping regions use (the spec's rulings
 * D1–D4): they don't change at all, not even invisibly. On their own, with no
 * imports, so a unit test can read them too (tests/unit/spacingScale.test.ts);
 * frozen.ts has the rest of what the frozen guard needs.
 *
 * ActiveFilters.tsx stays on the list though the chips under Discover's search
 * row are no longer frozen (the owner's ruling, December 24, 2026): its code
 * doesn't change, and its chips take the shared look outside FrozenLook.
 * ViewSwitch.tsx is still the pick page's (frozen), so Discover's switch keeps
 * its look too.
 */
export const FROZEN_FILES: readonly string[] = [
  "src/components/swipe/SwipeDeck.tsx",
  "src/components/movies/ExploreDeck.tsx",
  "src/components/movies/LensRow.tsx",
  "src/components/ViewSwitch.tsx",
  "src/components/movies/ActiveFilters.tsx",
  "src/components/swipe/RoundPeople.tsx",
  "src/components/swipe/ShareRound.tsx",
  "src/components/share/ShareLinkPanel.tsx",
  "src/components/swipe/NfcInvite.tsx",
  "src/components/swipe/QrCode.tsx",
  "src/hooks/useExplore.ts",
  "src/lib/exploreStore.ts",
  "src/lib/swipeGesture.ts",
];
