/**
 * When top bars should slide away or come back while a list scrolls (see
 * src/components/AutoHideBars.tsx): they hide after the list has moved down a
 * little and come back after it has moved up a little, or near the top.
 * Small back-and-forth movements change nothing.
 */
export const SCROLL_BARS = {
  /** The bars always show this close to the top (px). */
  topZone: 16,
  /** Distance scrolled down, since scrolling last turned down, that hides them. */
  hideAfter: 48,
  /** Distance scrolled up, since scrolling last turned up, that brings them back. */
  showAfter: 24,
  /**
   * Hiding the bars makes the list taller, which shortens how far it can
   * scroll. Near the end that would pull the position back up, so the bars
   * only hide while at least this much is left to scroll (more than the bars'
   * height).
   */
  roomBelow: 320,
};

export interface ScrollTracker {
  /** The last position seen. */
  lastY: number;
  /** Where scrolling last changed direction. */
  turnY: number;
  down: boolean;
}

export const newScrollTracker = (): ScrollTracker => ({ lastY: 0, turnY: 0, down: true });

/**
 * Measure from the current position again, after the bars came back for
 * another reason (such as navigating back to the screen).
 */
export function restartTracker(tracker: ScrollTracker) {
  tracker.turnY = tracker.lastY;
  tracker.down = true;
}

/**
 * Feeds one scroll position (`y`, and `maxY`, the furthest the list can
 * scroll) into the tracker. Returns "hide" or "show" when the bars should
 * change, otherwise null.
 */
export function trackScroll(tracker: ScrollTracker, y: number, maxY: number): "hide" | "show" | null {
  // Bouncing past the end (iOS) is not a change of direction.
  const position = Math.min(y, Math.max(maxY, 0));
  const previous = tracker.lastY;
  tracker.lastY = position;
  if (position <= SCROLL_BARS.topZone) {
    tracker.turnY = position;
    tracker.down = true;
    return "show";
  }
  if (position > previous) {
    if (!tracker.down) {
      tracker.down = true;
      tracker.turnY = previous;
    }
    return position - tracker.turnY >= SCROLL_BARS.hideAfter && maxY - position >= SCROLL_BARS.roomBelow ? "hide" : null;
  }
  if (position < previous) {
    if (tracker.down) {
      tracker.down = false;
      tracker.turnY = previous;
    }
    return tracker.turnY - position >= SCROLL_BARS.showAfter ? "show" : null;
  }
  return null;
}
