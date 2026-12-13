/**
 * Ratings in half stars, as on Letterboxd: ½ to 5 stars, stored as 0.5–5.
 * Whole-star ratings from before half stars are the same values.
 */

export const MIN_RATING = 0.5;
export const MAX_RATING = 5;

/** A stored or typed rating as a valid value (nearest half star), or null. */
export function cleanRating(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value.trim()) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null;
  const half = Math.round(n * 2) / 2;
  return Math.min(MAX_RATING, Math.max(MIN_RATING, half));
}

/** True for exactly the values a rating can have: 0.5, 1, 1.5 … 5. */
export const isRating = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value * 2) && value >= MIN_RATING && value <= MAX_RATING;

/** IMDb's 1–10 scale in half stars (7/10 → 3.5). */
export function fromTenPoint(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value.trim()) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n < 1) return null;
  return cleanRating(Math.min(10, Math.round(n)) / 2);
}

/** "★★★½" (empty for no rating). */
export function starText(rating: number | null | undefined): string {
  if (!isRating(rating)) return "";
  return "★".repeat(Math.floor(rating)) + (rating % 1 ? "½" : "");
}

/** "3½ stars", "1 star", "½ star": for labels and screen readers. */
export function ratingWords(rating: number | null | undefined): string {
  if (!isRating(rating)) return "No rating";
  const whole = Math.floor(rating);
  const half = rating % 1 !== 0;
  const amount = whole === 0 ? "½" : `${whole}${half ? "½" : ""}`;
  return `${amount} ${rating <= 1 ? "star" : "stars"}`;
}

/** For "Rated 3.5 of 5". */
export const ratingNumber = (rating: number) => (Number.isInteger(rating) ? String(rating) : rating.toFixed(1));

/** The ten possible ratings, lowest first. */
export const RATING_STEPS: readonly number[] = Array.from({ length: 10 }, (_, i) => (i + 1) / 2);
