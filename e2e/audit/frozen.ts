/**
 * The card-swiping parts of the app that the declutter leaves exactly as they
 * were (the spec's rulings D1–D4): the files only they use, and where each
 * region is on its page. The frozen guard (frozen.audit.ts) compares them
 * with the pre-declutter build.
 */
import type { Locator, Page } from "@playwright/test";
import { visible } from "../helpers";
import type { Box } from "./camera";

/** The files only the frozen regions use: they don't change at all, not even invisibly. */
export { FROZEN_FILES } from "./frozenFiles";

/**
 * Discover's cards view (from the lens pills down through the deck, its
 * buttons and the line under it), Swipe together's round while swiping (its
 * header row, the people, the deck and the invite panel), and the pick page's
 * deck. The search row under Discover's deck and its filter chips (On my
 * services among them) were frozen too until the owner had them drawn like
 * the grid's (December 24, 2026); the baselines were taken again then, from a
 * build whose frozen regions matched the pre-declutter shots exactly.
 */
export type FrozenRegion = "discover" | "round" | "pick";

/**
 * Where a region is on its page. The union of its parts' boxes is the region.
 * Its anchor is the element that moves the whole region, which the guard
 * shifts by a fraction of a pixel to start the region on a whole device pixel.
 * A part that isn't on the page is left out: the lens row's arrows on a phone
 * (and the back arrow before it's scrolled), the round's Invite toggle on a
 * computer, and its invite panel while it's closed on a phone. Screens left
 * behind stay in the page, hidden,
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

/**
 * The union of the parts' boxes, in CSS pixels from the page's top left: the
 * region the guard shoots, and what the screen capture's layout checks leave
 * out. Parts not on the page are left out.
 */
export async function unionBox(parts: Locator[]): Promise<Box> {
  const boxes: { left: number; top: number; right: number; bottom: number }[] = [];
  for (const part of parts) {
    if (!(await part.count())) continue;
    boxes.push(
      await part.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return { left: box.left + scrollX, top: box.top + scrollY, right: box.right + scrollX, bottom: box.bottom + scrollY };
      }),
    );
  }
  if (!boxes.length) throw new Error("None of the region's parts is on the page.");
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  return { x: left, y: top, width: Math.max(...boxes.map((box) => box.right)) - left, height: Math.max(...boxes.map((box) => box.bottom)) - top };
}
