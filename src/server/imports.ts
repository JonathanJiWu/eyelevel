/**
 * Matching the films in IMDb and Letterboxd exports to TMDB's: IMDb ids
 * through TMDB's /find, Letterboxd titles (Letterboxd's catalogue comes from
 * TMDB) by title and year. Lookups skip the shared response cache: an import
 * is a one-off that would otherwise push everything else out of it.
 */
import type { MatchedFilm, MovieSummary } from "@/src/types/movies";
import { toMovieSummaries } from "./normalize";
import { tmdbGet, TmdbError, TTL } from "./tmdb";

export const MAX_MATCH_ITEMS = 50;
const CONCURRENCY = 6;

export interface MatchQuery {
  /** The client's key for the film, echoed back. */
  key: string;
  imdbId: string | null;
  title: string | null;
  year: number | null;
}

const slim = (m: MovieSummary): MatchedFilm => ({
  id: m.id,
  title: m.title,
  posterPath: m.posterPath,
  releaseDate: m.releaseDate,
  year: m.year,
  genreIds: m.genreIds,
  voteAverage: m.voteAverage,
  originalLanguage: m.originalLanguage,
});

/** A title for comparing: no accents, case, punctuation or leading article. */
export function titleKey(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^(the|a|an) /, "");
}

/**
 * The search result that is the film: the same title (or original title),
 * released within a year of the given one. Without the same title, the top
 * result of a search already narrowed to the exact year (`yearFiltered`).
 */
export function pickMatch(results: MovieSummary[], title: string, year: number | null, yearFiltered: boolean): MovieSummary | null {
  const wanted = titleKey(title);
  const sameTitle = (m: MovieSummary) => titleKey(m.title) === wanted || (m.originalTitle !== null && titleKey(m.originalTitle) === wanted);
  const gap = (m: MovieSummary) => (year && m.year ? Math.abs(m.year - year) : year ? 99 : 0);
  const exact = results.filter((m) => sameTitle(m) && gap(m) <= 1).sort((a, b) => gap(a) - gap(b));
  if (exact.length) return exact[0];
  if (yearFiltered && results.length && gap(results[0]) === 0) return results[0];
  return null;
}

type RawPage = { results?: unknown };

async function search(params: Record<string, string | number | boolean>): Promise<MovieSummary[]> {
  const raw = await tmdbGet<RawPage>("/search/movie", { include_adult: false, page: 1, ...params }, TTL.list, { cache: false });
  return toMovieSummaries(raw?.results);
}

async function byTitle(title: string, year: number | null): Promise<MovieSummary | null> {
  if (year) {
    const first = pickMatch(await search({ query: title, primary_release_year: year }), title, year, true);
    if (first) return first;
    const anyRelease = pickMatch(await search({ query: title, year }), title, year, true);
    if (anyRelease) return anyRelease;
  }
  return pickMatch(await search({ query: title }), title, year, false);
}

async function byImdbId(imdbId: string): Promise<MovieSummary | null> {
  try {
    const raw = await tmdbGet<{ movie_results?: unknown }>(`/find/${imdbId}`, { external_source: "imdb_id" }, TTL.details, { cache: false });
    return toMovieSummaries(raw?.movie_results)[0] ?? null;
  } catch (error) {
    if (error instanceof TmdbError && error.code === "not_found") return null;
    throw error;
  }
}

export async function matchFilm(query: MatchQuery): Promise<MatchedFilm | null> {
  if (query.imdbId) {
    const found = await byImdbId(query.imdbId);
    if (found) return slim(found);
  }
  if (!query.title) return null;
  const found = await byTitle(query.title, query.year);
  return found ? slim(found) : null;
}

/**
 * The host stops a request after 15 seconds, losing everything found so far.
 * So no lookup starts after `startWithinMs`, and the answer goes out by
 * `answerWithinMs` with what's been found.
 */
const TIMING = { startWithinMs: 8_000, answerWithinMs: 12_000 };

/**
 * Matches each film (a few at a time). Films whose lookups failed or ran out
 * of time are left out, so the client can ask again; if nothing was found
 * and a lookup failed, its error is thrown.
 */
export async function matchFilms(
  queries: MatchQuery[],
  timing: Partial<typeof TIMING> = {},
): Promise<{ matches: Record<string, MatchedFilm | null>; complete: boolean }> {
  const { startWithinMs, answerWithinMs } = { ...TIMING, ...timing };
  const started = Date.now();
  const matches: Record<string, MatchedFilm | null> = {};
  const errors: unknown[] = [];
  let next = 0;
  const worker = async () => {
    while (next < queries.length && Date.now() - started < startWithinMs) {
      const query = queries[next++];
      try {
        matches[query.key] = await matchFilm(query);
      } catch (error) {
        errors.push(error);
      }
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, answerWithinMs);
  });
  await Promise.race([Promise.all(Array.from({ length: Math.min(CONCURRENCY, queries.length) }, worker)), late]);
  clearTimeout(timer);
  // Lookups still running when time is up are left out.
  const found = { ...matches };
  const complete = queries.every((q) => q.key in found);
  if (!Object.keys(found).length && errors.length) throw errors[0];
  return { matches: found, complete };
}

const IMDB_ID = /^tt\d{5,10}$/;

/** The request body, checked: `{ films: [{ key, imdbId?, title?, year? }] }`. */
export function parseMatchBody(body: unknown): MatchQuery[] | string {
  if (!body || typeof body !== "object" || !Array.isArray((body as { films?: unknown }).films)) return 'Send { "films": [...] }.';
  const films = (body as { films: unknown[] }).films;
  if (!films.length) return "No films to match.";
  if (films.length > MAX_MATCH_ITEMS) return `At most ${MAX_MATCH_ITEMS} films at a time.`;
  const out: MatchQuery[] = [];
  const keys = new Set<string>();
  for (const raw of films) {
    if (!raw || typeof raw !== "object") return "Each film must be an object.";
    const f = raw as Record<string, unknown>;
    if (typeof f.key !== "string" || !f.key || f.key.length > 200) return "Each film needs a key.";
    if (keys.has(f.key)) continue;
    keys.add(f.key);
    const imdbId = typeof f.imdbId === "string" && IMDB_ID.test(f.imdbId) ? f.imdbId : null;
    const title = typeof f.title === "string" ? f.title.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    const year = typeof f.year === "number" && Number.isInteger(f.year) && f.year >= 1870 && f.year <= 2100 ? f.year : null;
    if (!imdbId && !title) return "Each film needs an IMDb id or a title.";
    out.push({ key: f.key, imdbId, title: title || null, year });
  }
  return out;
}
