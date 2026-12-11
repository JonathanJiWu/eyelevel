import { newScrollTracker, restartTracker, SCROLL_BARS, trackScroll } from "@/src/lib/scrollBars";

const MAX = 5000;

/** Feeds positions in order and returns what each one asked for. */
function run(positions: number[], maxY = MAX) {
  const tracker = newScrollTracker();
  return positions.map((y) => trackScroll(tracker, y, maxY));
}

describe("top bars while scrolling", () => {
  it("hide after scrolling down a little, and not before", () => {
    expect(run([10, 30, 47])).toEqual(["show", null, null]);
    expect(run([20, 40, SCROLL_BARS.hideAfter])).toEqual([null, null, "hide"]);
    expect(run([600])).toEqual(["hide"]);
  });

  it("come back after scrolling up a little, and on reaching the top", () => {
    expect(run([800, 790, 780, 776])).toEqual(["hide", null, null, "show"]);
    expect(run([800, 400, 0])).toEqual(["hide", "show", "show"]);
    expect(run([800, -30])).toEqual(["hide", "show"]);
  });

  it("measure from where the scrolling changed direction", () => {
    // Down to 800, up 20 (not enough to show), then down again: hides only
    // after 48px past the turn at 780.
    expect(run([800, 780, 800, 827, 828])).toEqual(["hide", null, null, null, "hide"]);
    // Up from 800 to 700 shows; then down 30 is not enough to hide again.
    expect(run([800, 700, 730, 760])).toEqual(["hide", "show", null, "hide"]);
  });

  it("stay put near the end, so the taller list doesn't pull the position back", () => {
    expect(run([MAX - SCROLL_BARS.roomBelow + 1])).toEqual([null]);
    expect(run([MAX - SCROLL_BARS.roomBelow])).toEqual(["hide"]);
    // A list too short to lose its bars.
    expect(run([100, 200, 300], 400)).toEqual([null, null, null]);
  });

  it("ignore bouncing past the end", () => {
    expect(run([MAX - 400, MAX, MAX + 60, MAX + 20, MAX])).toEqual(["hide", null, null, null, null]);
  });

  it("measure from the current position after a restart", () => {
    const tracker = newScrollTracker();
    expect(trackScroll(tracker, 400, MAX)).toBe("hide");
    expect(trackScroll(tracker, 1000, MAX)).toBe("hide");
    // The bars came back (say, after navigating away and back): a small nudge
    // down keeps them, a full step hides them again.
    restartTracker(tracker);
    expect(trackScroll(tracker, 1030, MAX)).toBe(null);
    expect(trackScroll(tracker, 1000 + SCROLL_BARS.hideAfter, MAX)).toBe("hide");
  });
});
