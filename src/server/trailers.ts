/**
 * Finding a film's trailers: TMDB's video list first (ranked), then, only when
 * TMDB has none and YOUTUBE_API_KEY is set, a YouTube Data API search.
 * The YouTube key stays on the server and is never logged.
 */
import { LruCache } from "@/src/lib/cache";
import type { TrailerCandidate } from "@/src/types/movies";
import { getMovieDetails } from "./movies";
import { TTL, tmdbGet } from "./tmdb";

const MAX_TRAILERS = 8;
const MAX_SEARCH_RESULTS = 5;
const MIN_SEARCH_SCORE = 3;
const YOUTUBE_TIMEOUT_MS = 8000;
const DEFAULT_YOUTUBE_BASE = "https://www.googleapis.com/youtube/v3";
const KEY = /^[\w-]{11}$/;

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

const TMDB_TYPE_SCORE: Record<string, number> = { Trailer: 30, Teaser: 15, Clip: 5 };

/** TMDB's `/movie/{id}/videos` answer (or its results array), best first: YouTube only, at most 8. */
export function rankTmdbVideos(videos: unknown, languages: readonly string[]): TrailerCandidate[] {
  const list = Array.isArray(videos) ? videos : isObject(videos) && Array.isArray(videos.results) ? videos.results : [];
  const seen = new Set<string>();
  const scored: { trailer: TrailerCandidate; score: number; time: number }[] = [];
  for (const v of list) {
    if (!isObject(v) || v.site !== "YouTube" || typeof v.key !== "string" || !KEY.test(v.key) || seen.has(v.key)) continue;
    const type = typeof v.type === "string" ? v.type : "";
    if (!(type in TMDB_TYPE_SCORE)) continue;
    const name = str(v.name) ?? type;
    if (/tv spot/i.test(name)) continue;
    seen.add(v.key);
    const official = v.official === true;
    const language = str(v.iso_639_1);
    const rank = language ? languages.indexOf(language) : -1;
    let score = TMDB_TYPE_SCORE[type];
    if (official) score += 10;
    if (rank >= 0) score += (languages.length - rank) * 3;
    if (/official trailer/i.test(name)) score += 4;
    if (/reaction|review/i.test(name)) score -= 20;
    if (/trailer\s*#?\s*([2-9]|\d\d)\b/i.test(name)) score -= 6;
    const publishedAt = str(v.published_at);
    scored.push({
      trailer: { key: v.key, name, type: type as TrailerCandidate["type"], official, language, publishedAt, source: "tmdb" },
      score,
      time: publishedAt ? Date.parse(publishedAt) || 0 : 0,
    });
  }
  scored.sort((a, b) => b.score - a.score || b.time - a.time);
  return scored.slice(0, MAX_TRAILERS).map((s) => s.trailer);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1].toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

const SMALL_WORDS = new Set(["the", "a", "an", "of", "and", "in", "on", "to", "for"]);
/**
 * A title's words, in any script (Cyrillic, Japanese, Greek…): its letters and digits, in lower case, without
 * accents or other marks. Symbols (™, ®, ©) break words; superscripts, fractions and the like (³, ½) are words of
 * their own ("3"; "1" and "2"); a lower-case letter meeting an upper-case one starts a new word ("#DuneReaction").
 */
function words(text: string, splitCase = true): string[] {
  return text
    .replace(/\p{So}+/gu, " ")
    .replace(/\p{No}/gu, (digit) => ` ${digit.normalize("NFKD")} `)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(splitCase ? /(?<=\p{Ll})(?=\p{Lu})/gu : /$^/gu, " ")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * Whether `phrase` (a word, or words with a space between) is among `words`, in that order. With `prefix`, a word
 * may go on past the phrase's ("reaction" is in "reactions", "reacting" isn't).
 */
function hasPhrase(words: readonly string[], phrase: string, prefix = false): boolean {
  const parts = phrase.split(" ");
  for (let i = 0; i + parts.length <= words.length; i++) {
    if (parts.every((part, j) => (prefix ? words[i + j].startsWith(part) : words[i + j] === part))) return true;
  }
  return false;
}

/** Whether some run of consecutive `words`, joined with nothing between them, is exactly `target`. */
function hasJoinedRun(words: readonly string[], target: string): boolean {
  for (let i = 0; i < words.length; i++) {
    let run = "";
    for (let j = i; j < words.length && run.length < target.length; j++) {
      run += words[j];
      if (run === target) return true;
    }
  }
  return false;
}

/**
 * Words that say a video isn't the trailer (a reaction, a review, an explainer or breakdown, a fan's or a concept,
 * a parody, Honest Trailers, the whole film, its ending or a scene). An entry matches at the start of a word
 * ("Reviewed", "Breakdowns", "#DuneReaction") unless it's one a plain word begins with, which stay whole-word.
 */
const SEARCH_EXCLUDED_PREFIX = ["reaction", "review", "explained", "breakdown", "fanmade", "parody", "ending"];
/**
 * Whole words only: "honest" would catch honesty, "scene" scenery, "concept" conceptual, "movie" Movieclips, and
 * a first word like "fan" or "full" would catch fantastic or Fullmetal ("fan made", "full movie" need their own plurals).
 */
const SEARCH_EXCLUDED_WHOLE = ["honest", "honestly", "concept", "concepts", "scene", "scenes", "fan made", "full movie", "full movies"];
const SEARCH_EXCLUDED = [...SEARCH_EXCLUDED_PREFIX.map((phrase) => ({ phrase, prefix: true })), ...SEARCH_EXCLUDED_WHOLE.map((phrase) => ({ phrase, prefix: false }))];
const STUDIO_CHANNEL = /pictures|studios?|films?|entertainment|trailers/i;
/** A word that is a year a film could be from. */
const isYear = (word: string) => /^\d{4}$/.test(word) && Number(word) >= 1870 && Number(word) <= 2100;

/** YouTube search.list items for a film, best first: real trailers of that film only. */
export function rankYoutubeResults(items: unknown, film: { title: string; year: number | null }): TrailerCandidate[] {
  if (!Array.isArray(items)) return [];
  const own = words(film.title);
  // To match a result's words the film's are kept whole ("RoboCop" is "robocop", as in "ROBOCOP"), not split at its capitals.
  const ownPlain = words(film.title, false);
  // A title with no letters or digits at all can't be checked against a video's: none is taken, rather than any.
  if (!own.length) return [];
  const filmWords = ownPlain.filter((w) => !SMALL_WORDS.has(w));
  const needed = filmWords.length ? filmWords : ownPlain;
  const joined = ownPlain.join("");
  // A word the film's own title has ("Chain Reaction", "Honest Thief") says nothing against its videos.
  const excluded = SEARCH_EXCLUDED.filter(({ phrase, prefix }) => !hasPhrase(own, phrase, prefix));
  const { year } = film;
  const seen = new Set<string>();
  const scored: { trailer: TrailerCandidate; score: number }[] = [];
  for (const item of items) {
    if (!isObject(item) || !isObject(item.id) || !isObject(item.snippet)) continue;
    const key = item.id.videoId;
    const title = typeof item.snippet.title === "string" ? decodeEntities(item.snippet.title).trim() : "";
    if (typeof key !== "string" || !KEY.test(key) || seen.has(key) || !title) continue;
    const isTrailer = /trailer/i.test(title);
    if (!isTrailer && !/teaser/i.test(title)) continue;
    const titleWords = words(title);
    if (excluded.some(({ phrase, prefix }) => hasPhrase(titleWords, phrase, prefix))) continue;
    // The result's words split at its capitals or whole; either can match. The film's words run together (4 or more
    // characters) can match a result word or a run of them ("Alien³" and "Alien3"), never a part of a longer word.
    const plainWords = words(title, false);
    const present = new Set([...titleWords, ...plainWords]);
    const matched = needed.filter((w) => present.has(w)).length;
    if (matched < Math.ceil(needed.length * 0.6) && !(joined.length >= 4 && [titleWords, plainWords].some((run) => hasJoinedRun(run, joined)))) continue;
    // Years in the title, none within one of the film's: another film's ("Halloween (2018)" for the 1978 film, a remake
    // or a sequel). A re-release trailer names both years ("Tokyo Story (1953) | 2023 Re-release Trailer"), and a number in
    // the film's own title ("Blade Runner 2049", "1917") isn't a year here.
    const years = titleWords.filter((w) => isYear(w) && !own.includes(w)).map(Number);
    if (year !== null && years.length && !years.some((y) => Math.abs(y - year) <= 1)) continue;

    const channel = str(item.snippet.channelTitle) ?? "";
    const publishedAt = str(item.snippet.publishedAt);
    const official = /official/i.test(title);
    let score = 0;
    if (film.year !== null) {
      const published = publishedAt ? new Date(publishedAt).getUTCFullYear() : NaN;
      if (title.includes(String(film.year))) score += 5;
      else if (Math.abs(published - film.year) <= 1) score += 3;
    }
    if (official) score += 4;
    if (STUDIO_CHANNEL.test(channel)) score += 3;
    if (score < MIN_SEARCH_SCORE) continue;
    seen.add(key);
    scored.push({
      trailer: { key, name: title, type: isTrailer ? "Trailer" : "Teaser", official, language: null, publishedAt, source: "youtube" },
      score,
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, MAX_SEARCH_RESULTS).map((s) => s.trailer);
}

interface TrailerAnswer {
  trailers: TrailerCandidate[];
  cacheable: boolean;
}

const answers = new LruCache<TrailerAnswer>(500);
export function __resetTrailerCache(): void {
  answers.clear();
}

/** The film's trailers found by a YouTube search; `ok` is false when the search failed. */
async function searchYoutube(film: { title: string; year: number | null }, apiKey: string): Promise<{ trailers: TrailerCandidate[]; ok: boolean }> {
  const base = (process.env.YOUTUBE_API_BASE || DEFAULT_YOUTUBE_BASE).replace(/\/+$/, "");
  const url = new URL(`${base}/search`);
  url.search = new URLSearchParams({
    part: "snippet",
    type: "video",
    videoEmbeddable: "true",
    maxResults: String(MAX_TRAILERS),
    relevanceLanguage: "en",
    q: [film.title, film.year, "official trailer"].filter(Boolean).join(" "),
    key: apiKey,
  }).toString();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(YOUTUBE_TIMEOUT_MS) });
    if (!res.ok) {
      // Not cached, so the next request can try again (e.g. once the daily quota resets). Never log the URL: it holds the key.
      console.warn(`[trailers] YouTube search answered ${res.status}.`);
      return { trailers: [], ok: false };
    }
    const body: unknown = await res.json();
    return { trailers: rankYoutubeResults(isObject(body) ? body.items : null, film), ok: true };
  } catch (error) {
    console.warn(`[trailers] YouTube search failed: ${error instanceof Error ? error.name : "unknown error"}.`);
    return { trailers: [], ok: false };
  }
}

/** A film's ranked trailers. `cacheable` is false only when the YouTube search failed. */
export async function getTrailers(id: number): Promise<TrailerAnswer> {
  const apiKey = (process.env.YOUTUBE_API_KEY || "").trim();
  const cacheKey = `${id}:${apiKey ? "yt" : "tmdb"}`;
  const known = answers.get(cacheKey);
  if (known) return known;

  const film = await getMovieDetails(id);
  const original = film.originalLanguage && film.originalLanguage !== "en" ? film.originalLanguage : null;
  const languages = original ? ["en", original] : ["en"];
  const raw = await tmdbGet(
    `/movie/${id}/videos`,
    { include_video_language: [...languages, "null"].join(",") },
    TTL.details,
  );
  let trailers = rankTmdbVideos(raw, languages);
  let cacheable = true;
  if (!trailers.length && apiKey) {
    const found = await searchYoutube({ title: film.title, year: film.year }, apiKey);
    trailers = found.trailers;
    cacheable = found.ok;
  }
  const answer = { trailers, cacheable };
  if (cacheable) answers.set(cacheKey, answer, TTL.details);
  return answer;
}
