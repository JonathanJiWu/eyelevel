/**
 * The film diary, Letterboxd style: each entry is one viewing, on a day,
 * with a rating in half stars, a like, a rewatch mark and an optional
 * review. Pure helpers for cleaning what people type, dates and grouping.
 */
import { DIARY_LIMITS, type DiaryEntry, type DiaryInput, type Visibility } from "@/src/data/types";
import { cleanRating } from "./ratings";
import { sanitizeMultiline, sanitizeText } from "./validation";

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
/** The first films were shot in the 1870s and 1880s. */
const EARLIEST = "1870-01-01";

const pad = (n: number) => String(n).padStart(2, "0");

/** A day as YYYY-MM-DD, in local time. */
export const isoDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export const todayIso = (now = new Date()) => isoDay(now);

/** The day `days` after (or before) an ISO day. */
export function addDays(iso: string, days: number): string {
  const date = parseIsoDay(iso);
  if (!date) return iso;
  date.setDate(date.getDate() + days);
  return isoDay(date);
}

/** A real calendar day (no 31 February), or null. */
export function parseIsoDay(iso: string): Date | null {
  const m = DATE_PATTERN.exec(iso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? date : null;
}

/** Why a watched date can't be used, or null. One day of leeway for time zones. */
export function watchedOnProblem(iso: string, today = todayIso()): string | null {
  if (!parseIsoDay(iso)) return "Enter the date as YYYY-MM-DD.";
  if (iso < EARLIEST) return "That’s before films were made.";
  if (iso > addDays(today, 1)) return "That date hasn’t happened yet.";
  return null;
}

/** Tags as Letterboxd keeps them: lower case, trimmed, distinct. */
export function cleanTags(raw: unknown): string[] {
  const values = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [];
  const out: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const tag = sanitizeText(value, DIARY_LIMITS.tag).toLowerCase();
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= DIARY_LIMITS.tags) break;
  }
  return out;
}

/** What someone entered for a log, cleaned and within limits. */
export function cleanDiaryInput(raw: Partial<DiaryInput>, defaults: { today?: string; visibility?: Visibility } = {}): DiaryInput {
  const today = defaults.today ?? todayIso();
  const watchedOn = typeof raw.watchedOn === "string" && !watchedOnProblem(raw.watchedOn, today) ? raw.watchedOn : today;
  const review = sanitizeMultiline(typeof raw.review === "string" ? raw.review : "", DIARY_LIMITS.review);
  return {
    watchedOn,
    rating: cleanRating(raw.rating),
    liked: raw.liked === true,
    rewatch: raw.rewatch === true,
    review,
    spoilers: Boolean(review) && raw.spoilers === true,
    tags: cleanTags(raw.tags),
    visibility: raw.visibility === "private" ? "private" : raw.visibility === "friends" ? "friends" : (defaults.visibility ?? "friends"),
  };
}

/** The opening of a review, for feeds and lists: whole words, one paragraph's worth. */
export function reviewExcerpt(review: string, max: number = DIARY_LIMITS.reviewExcerpt): string {
  const text = review.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:!?-]+$/, "")}…`;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT_MONTHS = MONTHS.map((m) => m.slice(0, 3));
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "December 2026". */
export function monthLabel(iso: string): string {
  const date = parseIsoDay(iso);
  return date ? `${MONTHS[date.getMonth()]} ${date.getFullYear()}` : iso;
}

/** "Today", "Yesterday", "Sat 12 Dec", or "12 Dec 2019" in another year. */
export function dayLabel(iso: string, today = todayIso()): string {
  const date = parseIsoDay(iso);
  if (!date) return iso;
  if (iso === today) return "Today";
  if (iso === addDays(today, -1)) return "Yesterday";
  const sameYear = iso.slice(0, 4) === today.slice(0, 4);
  return sameYear
    ? `${DAYS[date.getDay()]} ${date.getDate()} ${SHORT_MONTHS[date.getMonth()]}`
    : `${date.getDate()} ${SHORT_MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** Diary entries by month, newest first (the entries should already be newest first). */
export function groupByMonth<T extends Pick<DiaryEntry, "watchedOn">>(entries: readonly T[]): { month: string; label: string; entries: T[] }[] {
  const groups: { month: string; label: string; entries: T[] }[] = [];
  for (const entry of entries) {
    const month = entry.watchedOn.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last && last.month === month) last.entries.push(entry);
    else groups.push({ month, label: monthLabel(`${month}-01`), entries: [entry] });
  }
  return groups;
}

/** Newest viewing first; for the same day, the later log first. */
export function compareEntries(a: Pick<DiaryEntry, "watchedOn" | "createdAt">, b: Pick<DiaryEntry, "watchedOn" | "createdAt">): number {
  if (a.watchedOn !== b.watchedOn) return a.watchedOn < b.watchedOn ? 1 : -1;
  return (b.createdAt?.toMillis() ?? Number.MAX_SAFE_INTEGER) - (a.createdAt?.toMillis() ?? Number.MAX_SAFE_INTEGER);
}

/** Counts for a profile, from what's in a diary. */
export function diaryStats(entries: readonly Pick<DiaryEntry, "watchedOn" | "movieId" | "review" | "rewatch">[], today = todayIso()) {
  const year = today.slice(0, 4);
  return {
    entries: entries.length,
    films: new Set(entries.map((e) => e.movieId)).size,
    thisYear: entries.filter((e) => e.watchedOn.startsWith(year)).length,
    reviews: entries.filter((e) => e.review.trim()).length,
    rewatches: entries.filter((e) => e.rewatch).length,
  };
}

/** How many of each rating (index 0 is ½ star, 9 is 5 stars). */
export function ratingSpread(ratings: readonly (number | null | undefined)[]): number[] {
  const counts = new Array<number>(10).fill(0);
  for (const r of ratings) {
    const clean = cleanRating(r);
    if (clean !== null) counts[clean * 2 - 1]++;
  }
  return counts;
}
