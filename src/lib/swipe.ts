/**
 * Swipe together: one person starts a round of ten films and shares it (a
 * link, a QR code or a six-character code). Everyone who joins swipes through
 * the same ten films in the same order: right for "I'd watch it", left for
 * "not tonight". The films everyone liked are the matches.
 *
 * Pure logic: src/data/swipes.ts reads and writes rounds.
 */
import { AVATAR_COLORS } from "@/src/data/types";

/** Films in a round. */
export const ROUND_SIZE = 10;
/** A round closes this long after it starts; the nightly cleanup then deletes it with everyone's swipes. */
export const ROUND_HOURS = 24;
export const MAX_SWIPER_NAME = 40;
/** Easy to read aloud and to type: no 0 or O, no 1, I or L. */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);
const LOOK_ALIKES = /[01IOL]/;

// Capital letters of other alphabets that look like the code's Latin ones,
// as a Greek or Cyrillic keyboard types them.
const OTHER_ALPHABETS: Record<string, string> = {
  А: "A", В: "B", Е: "E", К: "K", М: "M", Н: "H", О: "O", Р: "P", С: "C", Т: "T", Х: "X", У: "Y", Ѕ: "S", І: "I", Ј: "J", Ԛ: "Q", Ԝ: "W",
  Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K", Μ: "M", Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Υ: "Y", Χ: "X",
};

/** A film as everyone in a round sees it. Kept in the round, so every phone shows the same ten. */
export interface RoundFilm {
  id: number;
  title: string;
  posterPath: string | null;
  year: number | null;
  runtime: number | null;
  /** TMDB score out of 10. */
  voteAverage: number | null;
  genres: string[];
  overview: string;
}

/** Someone in a round: a member, or a guest who gave a first name. */
export interface Swiper {
  id: string;
  name: string;
  color: string;
  likes: number[];
  passes: number[];
  /** Signed in with an eyelevel account (not a guest). */
  account: boolean;
}

/** A number in [0, 1), from the platform's secure random source when there is one. */
export function randomUnit(): number {
  const cryptoApi = (globalThis as { crypto?: { getRandomValues?: (a: Uint32Array) => Uint32Array } }).crypto;
  if (cryptoApi?.getRandomValues) return cryptoApi.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  return Math.random();
}

export function newRoundCode(random: () => number = randomUnit): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)];
  return code;
}

/** A send's code: longer than a round's, as it can be found only by its code and lives for weeks. */
export const SEND_CODE_LENGTH = 10;

export function newSendCode(random: () => number = randomUnit): string {
  let code = "";
  for (let i = 0; i < SEND_CODE_LENGTH; i++) code += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)];
  return code;
}

export function isRoundCode(value: unknown): value is string {
  return typeof value === "string" && CODE_RE.test(value);
}

/**
 * A code as someone typed or pasted it: any case, with spaces or dashes, or a
 * whole link. Null if it can't be a code. `lookAlike` says the input used a
 * character codes never contain (0, O, 1, I or L), to explain why.
 */
export function parseRoundCode(input: string): { code: string | null; lookAlike: boolean } {
  // Full-width letters and digits (Japanese and Chinese keyboards) become plain ones.
  const text = typeof input.normalize === "function" ? input.normalize("NFKC") : input;
  const fromLink = text.match(/swipe\/([A-Za-z0-9]{6})(?![A-Za-z0-9])/);
  const raw = Array.from((fromLink ? fromLink[1] : text).toUpperCase(), (ch) => OTHER_ALPHABETS[ch] ?? ch)
    .join("")
    .replace(/[^A-Z0-9]/g, "");
  if (CODE_RE.test(raw)) return { code: raw, lookAlike: false };
  return { code: null, lookAlike: raw.length === CODE_LENGTH && LOOK_ALIKES.test(raw) };
}

/**
 * The first letter of a name for an avatar: a whole character, emoji and
 * accented letters included (not half of one), in capitals.
 */
export function firstLetter(name: string): string {
  const text = name.trim();
  if (!text) return "?";
  const Segmenter = (Intl as unknown as { Segmenter?: new (locale?: string, options?: { granularity: "grapheme" }) => { segment(text: string): Iterable<{ segment: string }> } })
    .Segmenter;
  if (Segmenter) {
    for (const { segment } of new Segmenter(undefined, { granularity: "grapheme" }).segment(text)) return segment.toLocaleUpperCase();
  }
  return (Array.from(text)[0] ?? "?").toLocaleUpperCase();
}

/** "K7P4QX" → "K7P 4QX", easier to read out. */
export function formatRoundCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

export function roundPath(code: string): string {
  return `/swipe/${code}`;
}

/**
 * Ten films from the candidates, in a random order: only films with a poster,
 * none in `exclude`, no repeats, drawn from the first `from` candidates so
 * they stay as relevant as the list they came from.
 */
export function pickRoundFilms<T extends { id: number; posterPath: string | null }>(
  candidates: readonly T[],
  { exclude = new Set<number>(), size = ROUND_SIZE, from = 40, random = randomUnit }: { exclude?: ReadonlySet<number>; size?: number; from?: number; random?: () => number } = {},
): T[] {
  const seen = new Set<number>();
  const pool: T[] = [];
  for (const film of candidates) {
    if (pool.length >= Math.max(from, size)) break;
    if (!film.posterPath || exclude.has(film.id) || seen.has(film.id)) continue;
    seen.add(film.id);
    pool.push(film);
  }
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, size);
}

/** A synopsis short enough for a card: whole words, at most `max` characters. */
export function shortOverview(text: string, max = 280): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:–—-]+$/, "")}…`;
}

/** How many of the round's films this person has swiped. */
export function swipedCount(swiper: Pick<Swiper, "likes" | "passes">, filmIds: readonly number[]): number {
  const done = new Set([...swiper.likes, ...swiper.passes]);
  return filmIds.filter((id) => done.has(id)).length;
}

/** The index of the first film this person hasn't swiped yet (the round's length when they're done). */
export function nextFilmIndex(swiper: Pick<Swiper, "likes" | "passes"> | null, films: readonly { id: number }[]): number {
  if (!swiper) return 0;
  const done = new Set([...swiper.likes, ...swiper.passes]);
  const index = films.findIndex((f) => !done.has(f.id));
  return index === -1 ? films.length : index;
}

/** Where a film stands: who liked it, who passed, who hasn't got to it yet. */
export interface FilmVerdict {
  film: RoundFilm;
  likedBy: Swiper[];
  passedBy: Swiper[];
  waitingOn: Swiper[];
}

export interface RoundResult {
  /** Films every one of two or more people liked. */
  everyone: FilmVerdict[];
  /** Nobody has passed yet, someone liked it, and someone still has to swipe it. */
  possible: FilmVerdict[];
  /** Three or more people: everyone but one liked it. */
  almost: FilmVerdict[];
  /** Everyone in the round has swiped all its films. */
  finished: boolean;
}

export function filmVerdicts(films: readonly RoundFilm[], swipers: readonly Swiper[]): FilmVerdict[] {
  return films.map((film) => ({
    film,
    likedBy: swipers.filter((s) => s.likes.includes(film.id)),
    passedBy: swipers.filter((s) => s.passes.includes(film.id) && !s.likes.includes(film.id)),
    waitingOn: swipers.filter((s) => !s.likes.includes(film.id) && !s.passes.includes(film.id)),
  }));
}

export function roundResult(films: readonly RoundFilm[], swipers: readonly Swiper[]): RoundResult {
  const verdicts = filmVerdicts(films, swipers);
  const group = swipers.length;
  const filmIds = films.map((f) => f.id);
  return {
    everyone: group >= 2 ? verdicts.filter((v) => v.likedBy.length === group) : [],
    possible: verdicts.filter((v) => v.passedBy.length === 0 && v.likedBy.length > 0 && v.waitingOn.length > 0),
    almost: group >= 3 ? verdicts.filter((v) => v.passedBy.length === 1 && v.likedBy.length === group - 1) : [],
    finished: group > 0 && swipers.every((s) => swipedCount(s, filmIds) === filmIds.length),
  };
}

/** One of the films, at random: tonight's pick from the matches. */
export function pickOne<T>(items: readonly T[], random: () => number = randomUnit): T | null {
  return items.length ? items[Math.floor(random() * items.length)] : null;
}

/** A guest's colour: the same one every time for the same person. */
export function guestColor(id: string): string {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

/** Where this device remembers the rounds it joined (read again when the account is deleted). */
export const RECENT_ROUNDS_KEY = "eyelevel.swipe.recent";

/** Rounds this device joined, newest first, for "back to your round". */
export interface RecentRound {
  code: string;
  at: number;
}

const RECENT_MAX = 5;

/** Recent rounds from storage, dropping anything malformed or older than a round lasts. */
export function parseRecentRounds(raw: string | null, now: number): RecentRound[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    return list
      .filter((r): r is RecentRound => Boolean(r) && isRoundCode((r as RecentRound).code) && typeof (r as RecentRound).at === "number")
      .filter((r) => now - r.at < ROUND_HOURS * 3600 * 1000 && r.at <= now + 60_000)
      .slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}

export function rememberRound(list: readonly RecentRound[], code: string, now: number): RecentRound[] {
  return [{ code, at: now }, ...list.filter((r) => r.code !== code)].slice(0, RECENT_MAX);
}
