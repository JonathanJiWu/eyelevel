/**
 * The card-swiping parts of the app keep the look they had before the
 * declutter (the spec's rulings D1–D4): Discover's lenses and deck (the search
 * row under them has the current look since the owner's ruling of December
 * 24, 2026), Swipe together's round while swiping, and the pick page's deck. Inside
 * <FrozenLook>, Button (and so ExternalLinkButton) and Chip draw their old
 * styles (legacyLook.ts) for the variant and size they're given. <FrozenLook
 * off> gives what opens from a frozen region, but isn't part of it, the
 * current look again: the trailer layer. It renders no element, so nothing
 * inside it moves.
 *
 * Every shared component drawn inside a frozen region, on any platform,
 * either reads useFrozenLook() or keeps its styles. The frozen guard
 * (e2e/audit/frozen.audit.ts) compares the regions with shots taken before
 * the declutter, pixel by pixel.
 */
import React, { createContext, useContext } from "react";

const Frozen = createContext(false);

export function FrozenLook({ children, off }: { children: React.ReactNode; off?: boolean }) {
  return <Frozen.Provider value={!off}>{children}</Frozen.Provider>;
}

/** Whether this is drawn inside a frozen region, in its pre-declutter look. */
export function useFrozenLook(): boolean {
  return useContext(Frozen);
}
