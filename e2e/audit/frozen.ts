/**
 * The card-swiping parts of the app that the declutter leaves exactly as they
 * were (the spec's rulings D1–D4): the files only they use, and where each
 * region is on its page. The frozen guard (frozen.audit.ts) compares them
 * with the pre-declutter build.
 */
import type { Locator, Page } from "@playwright/test";
import { visible } from "../helpers";

/** The files only the frozen regions use: they don't change at all, not even invisibly. */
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

/**
 * Discover's cards view (from the lens pills down to the search row and On my
 * services), Swipe together's round while swiping (its header row, the
 * people, the deck and the invite panel), and the pick page's deck.
 */
export type FrozenRegion = "discover" | "round" | "pick";

/**
 * Where a region is on its page. The union of its parts' boxes is the region.
 * Its anchor is the element that moves the whole region, which the guard
 * shifts by a fraction of a pixel to start the region on a whole device pixel.
 * A part that isn't on the page is left out: the lens row's arrows on a phone
 * (and the back arrow before it's scrolled), On my services when you have no
 * services, the round's Invite toggle on a computer, and its invite panel
 * while it's closed on a phone. Screens left behind stay in the page, hidden,
 * so each region is looked for in the one on screen.
 */
export function frozenParts(page: Page, region: FrozenRegion): { anchor: Locator; parts: Locator[] } {
  const first = (locator: Locator) => visible(locator).first();
  if (region === "discover") {
    const cards = first(page.getByTestId("discover-cards"));
    return {
      anchor: cards.locator(":scope > *").first(),
      parts: [
        "lens-row",
        // The lens row's arrows (with a mouse) hang 10 px past its ends.
        "lenses-back",
        "lenses-forward",
        "explore",
        // The card runs edge to edge on a phone, past the sides of the rest of the deck.
        "explore-card",
        "open-search",
        "discover-view",
        "open-filters",
        "active-filters",
      ].map((id) => first(cards.getByTestId(id))),
    };
  }
  if (region === "round") {
    const screen = first(page.getByTestId("round-screen"));
    return {
      anchor: screen.locator(":scope > *").first(),
      // The header row: the round's code over where its films are from, and on a phone the Invite toggle.
      parts: [first(screen.getByText(/^Round /)), ...["round-invite-toggle", "round-people", "swipe-progress", "swipe-deck", "share-round"].map((id) => first(screen.getByTestId(id)))],
    };
  }
  const deck = first(page.getByTestId("pick-deck"));
  return { anchor: deck, parts: [deck] };
}
