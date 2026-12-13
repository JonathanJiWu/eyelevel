import { useEffect, useState } from "react";

/** A mouse or trackpad is available, and it can hover. */
export const FINE_POINTER_QUERY = "(any-hover: hover) and (any-pointer: fine)";

type MatchMedia = (query: string) => MediaQueryList;

/**
 * Whether the viewer has a mouse or trackpad (web only), for controls that
 * touch makes unnecessary, such as arrows to scroll a row sideways. False
 * until mounted, so the statically rendered page matches the first render.
 */
export function useFinePointer(): boolean {
  const [fine, setFine] = useState(false);
  useEffect(() => {
    const win = (globalThis as { window?: { matchMedia?: MatchMedia } }).window;
    if (typeof win?.matchMedia !== "function") return;
    const media = win.matchMedia(FINE_POINTER_QUERY);
    const update = () => setFine(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  return fine;
}
