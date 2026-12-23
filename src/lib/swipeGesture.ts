/**
 * When a dragged card counts as swiped. Pure functions, so the feel is tested
 * without a screen.
 *
 * A swipe should follow the hand: a short, quick flick counts as much as a
 * long, slow drag. The card is thrown when it has gone far enough, when it is
 * moving fast enough the same way, or when its speed would carry it far enough
 * if it kept going. React Native's own release velocity is often near zero on
 * Android (the last move event can arrive with no movement), so the velocity
 * comes from the last few moves instead.
 */

/** One position of a drag, in pixels from where it started, at a time in milliseconds. */
export interface DragSample {
  t: number;
  x: number;
}

/** How far back the release velocity looks, in milliseconds. */
const WINDOW_MS = 100;
/** A finger held still this long before lifting has stopped moving. */
const STILL_MS = 80;

/** Remembers a drag's latest positions (the ones within the velocity window). */
export function addSample(samples: DragSample[], t: number, x: number): DragSample[] {
  const kept = samples.filter((s) => t - s.t <= WINDOW_MS * 2);
  kept.push({ t, x });
  return kept;
}

/**
 * The drag's speed when it was let go, in pixels per millisecond (positive is
 * rightward): over the last 100 ms of movement, or 0 if the finger had stopped
 * before it lifted.
 */
export function releaseVelocity(samples: DragSample[], releasedAt: number): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  if (releasedAt - last.t > STILL_MS) return 0;
  const first = samples.find((s) => last.t - s.t <= WINDOW_MS) ?? samples[0];
  const dt = last.t - first.t;
  return dt > 0 ? (last.x - first.x) / dt : 0;
}

/** How a drag ends: thrown right (liked), thrown left, or back to the middle. */
export type SwipeOutcome = "like" | "pass" | null;

/** Far enough on its own: 22% of the card's width. */
export const DISTANCE = 0.22;
/** The least a card must have moved for a flick to count, so a tap, a wobble or a brushed scroll never does. */
export const NUDGE = 0.06;
/** A flick: at least this fast (px/ms, 250 px a second) in the direction it moved. */
export const FLICK_SPEED = 0.25;
/** How far ahead a moving card is carried (ms of its speed) when judging where it would land. */
export const CARRY_MS = 200;
/** Where a carried card must land: two fifths of the card's width. */
export const CARRY_DISTANCE = 0.4;

/**
 * Whether a card let go `dx` pixels from the middle, moving at `vx` px/ms, is
 * thrown, given the card's `width`.
 */
export function swipeOutcome(dx: number, vx: number, width: number): SwipeOutcome {
  const side = Math.sign(dx);
  if (side === 0 || width <= 0 || Math.abs(dx) < width * NUDGE) return null;
  const outcome: SwipeOutcome = side > 0 ? "like" : "pass";
  const carried = dx + vx * CARRY_MS;
  // Being pulled back toward the middle: it goes back, unless even so it would
  // stay far out.
  if (Math.sign(vx) === -side && Math.abs(vx) >= FLICK_SPEED / 2) {
    return Math.sign(carried) === side && Math.abs(carried) >= width * DISTANCE ? outcome : null;
  }
  const far = Math.abs(dx) >= width * DISTANCE;
  const flick = Math.sign(vx) === side && Math.abs(vx) >= FLICK_SPEED;
  const carriedFar = Math.sign(carried) === side && Math.abs(carried) >= width * CARRY_DISTANCE;
  return far || flick || carriedFar ? outcome : null;
}

/** A tap moves less than this many pixels each way... */
const TAP_SLOP = 10;
/** ...and lifts within this many milliseconds. */
const TAP_MS = 400;

/** Whether a touch that moved `dx`, `dy` pixels and lasted `ms` milliseconds was a tap (not a drag, not a long press). */
export function isTap(dx: number, dy: number, ms: number): boolean {
  return Math.abs(dx) < TAP_SLOP && Math.abs(dy) < TAP_SLOP && ms < TAP_MS;
}

/**
 * A touch that comes down within this many milliseconds of the page moving is
 * one that stops a scroll, not a tap (browsers don't count it as a click either).
 */
export const TAP_AFTER_SCROLL_MS = 150;
