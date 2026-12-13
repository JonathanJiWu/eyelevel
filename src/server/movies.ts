/**
 * Movie data operations used by the API routes.
 */
import { LruCache } from "@/src/lib/cache";
import { collectionById, type CollectionDefinition } from "@/src/lib/collections";
import {
  browsesListedFilms,
  DEFAULT_WATCH_REGION,
  discoverLimitMessage,
  FilterValidationError,
  matchesMovieFacts,
  matchesWatchProviders,
  matchesYears,
  needsMovieFacts,
  needsWatchLookup,
  searchNeedsAggregation,
  toTmdbDiscoverQueries,
  type DiscoverQuery,
  type MovieFilters,
  type PersonFilter,
} from "@/src/lib/filters";
import { dedupeMovies, MIN_QUERY_LENGTH, movieMatchScore, normalizeQuery, rankByRelevance, SEARCH_SCAN_PAGES, searchVariants } from "@/src/lib/search";
import type { Genre, Language, MovieDetails, MovieFacts, MoviePage, MovieSummary } from "@/src/types/movies";
import { sortLanguages, toGenres, toLanguages, toMovieDetails, toMovieFacts, toMovieSummaries, toMovieSummary, toPersonCredits } from "./normalize";
import { tmdbGet, TmdbError, TTL } from "./tmdb";
import { __resetWatchCaches, getWatchAvailability, peekWatchAvailability } from "./watch";

export const PAGE_SIZE = 20;
/** TMDB never serves pages beyond 500. */
export const MAX_UPSTREAM_PAGE = 500;
export { SEARCH_SCAN_PAGES };
/** Upstream search pages fetched in parallel while scanning. */
const SCAN_BATCH = 5;
/**
 * Runtime, age rating, themes, studios, country and streaming availability
 * aren't part of search results, so those filters need a lookup per
 * candidate (cached). Lookups that miss the cache are capped per request; the
 * `nextStart` cursor continues from where a request stopped, so every
 * request makes progress even when it is served by an instance with a cold
 * cache.
 */
export const FACT_LOOKUP_BUDGET = 60;
const FACT_CONCURRENCY = 10;
/** Highest `start` cursor accepted: the scan window plus room for fuzzy extras. */
export const MAX_SEARCH_START = SEARCH_SCAN_PAGES * PAGE_SIZE + 100;
/** How far results merged from several TMDB discover queries go. */
export const MERGED_DISCOVER_LIMIT = 1000;
/** Highest `start` cursor accepted by discover (filmographies and merged queries). */
export const MAX_DISCOVER_START = Math.max(MAX_SEARCH_START, MERGED_DISCOVER_LIMIT);
/** Upstream pages fetched at once while merging discover queries. */
const MERGE_CONCURRENCY = 8;

interface RawPage {
  page?: number;
  total_pages?: number;
  total_results?: number;
  results?: unknown;
}

function pageInfo(raw: RawPage) {
  const totalPages = Math.min(MAX_UPSTREAM_PAGE, Math.max(0, Number(raw.total_pages) || 0));
  const totalResults = Math.max(0, Number(raw.total_results) || 0);
  return { totalPages, totalResults };
}

/**
 * Browse with filters (TMDB discover). With people filters or a collection
 * the candidates are filmographies or the collection's films instead
 * (discover can't tell a director from a producer, and knows nothing of
 * hand-picked lists), paged by cursor like filtered search. Filters that
 * TMDB can't combine in one query (several countries, age ratings, or
 * separate decades or lengths) run as several queries, merged and paged by
 * cursor too.
 */
export async function discoverMovies(filters: MovieFilters, page: number, start: number | null = null): Promise<MoviePage> {
  if (browsesListedFilms(filters)) return listedMovies(filters, null, page, start ?? (page - 1) * PAGE_SIZE);
  const tooMany = discoverLimitMessage(filters);
  if (tooMany) throw new FilterValidationError(tooMany);
  const queries = toTmdbDiscoverQueries(filters);
  if (!queries.length) return { page, totalPages: 0, totalResults: 0, results: [], mode: "discover", truncated: false, fuzzy: false };
  if (queries.length > 1) {
    // Decades and lengths split into ranges that don't overlap; countries and age ratings can.
    const overlapping = filters.countries.length > 1 || filters.certifications.length > 1;
    return mergedDiscover(queries, filters.sort, page, start ?? (page - 1) * PAGE_SIZE, overlapping);
  }
  const raw = await tmdbGet<RawPage>("/discover/movie", { ...queries[0], page }, TTL.list);
  const { totalPages, totalResults } = pageInfo(raw);
  return {
    page,
    totalPages,
    totalResults,
    results: toMovieSummaries(raw.results),
    mode: "discover",
    truncated: Number(raw.total_pages) > MAX_UPSTREAM_PAGE,
    fuzzy: false,
  };
}

/** Runs async tasks with at most `max` at a time. */
function limiter(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active < max) active++;
    else await new Promise<void>((resolve) => waiting.push(resolve)); // a finishing task hands over its slot
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

/** One TMDB discover query, read page by page while merging. */
interface DiscoverStream {
  query: DiscoverQuery;
  /** Fetched films not merged yet, in TMDB's order. */
  buffer: MovieSummary[];
  fetched: number;
  /** Known once the first page is in. */
  totalPages: number;
  totalResults: number;
  truncated: boolean;
}

/**
 * Several discover queries merged into one list in the sort order, without
 * duplicates (a film can match two queries, e.g. a co-production of two
 * chosen countries). Paged by cursor: `start` is a position in the merged
 * list, which is rebuilt from the top on each request (TMDB pages are cached).
 * `overlapping`: whether a film can match more than one query, which makes
 * the summed total an estimate.
 */
async function mergedDiscover(queries: DiscoverQuery[], sort: MovieFilters["sort"], page: number, start: number, overlapping: boolean): Promise<MoviePage> {
  const order = movieOrder(sort);
  const end = Math.min(start + PAGE_SIZE, MERGED_DISCOVER_LIMIT);
  const limit = limiter(MERGE_CONCURRENCY);
  const streams: DiscoverStream[] = queries.map((query) => ({ query, buffer: [], fetched: 0, totalPages: 1, totalResults: 0, truncated: false }));

  /** Fetch a stream's next pages: as many as the rest of this request could need, a few at a time. */
  const refill = async (stream: DiscoverStream, needed: number) => {
    const from = stream.fetched + 1;
    const to = Math.min(stream.totalPages, stream.fetched + Math.min(SCAN_BATCH, Math.max(1, Math.ceil(needed / PAGE_SIZE))));
    const pages = await Promise.all(
      Array.from({ length: to - from + 1 }, (_, i) => limit(() => tmdbGet<RawPage>("/discover/movie", { ...stream.query, page: from + i }, TTL.list))),
    );
    pages.forEach((raw, i) => {
      if (from + i === 1) {
        Object.assign(stream, pageInfo(raw));
        stream.truncated = Number(raw.total_pages) > MAX_UPSTREAM_PAGE;
      }
      stream.buffer.push(...toMovieSummaries(raw.results));
    });
    stream.fetched = to;
    // Nothing on pages TMDB counted: it has no more for this query.
    if (!stream.buffer.length) stream.totalPages = stream.fetched;
  };

  const seen = new Set<number>();
  const results: MovieSummary[] = [];
  let position = 0;
  while (position < end) {
    // Streams that ran dry fetch more first, so every head is compared.
    const dry = streams.filter((s) => !s.buffer.length && s.fetched < s.totalPages);
    if (dry.length) await Promise.all(dry.map((s) => refill(s, end - position)));
    let best: DiscoverStream | null = null;
    for (const s of streams) if (s.buffer.length && (!best || order(s.buffer[0], best.buffer[0]) < 0)) best = s;
    if (!best) break;
    const movie = best.buffer.shift()!;
    if (seen.has(movie.id)) continue;
    seen.add(movie.id);
    if (position >= start) results.push(movie);
    position++;
  }

  const exhausted = streams.every((s) => !s.buffer.length && s.fetched >= s.totalPages);
  // TMDB's counts add up, less any film found twice; exact once everything is merged.
  const total = exhausted ? position : streams.reduce((sum, s) => sum + s.totalResults, 0);
  return {
    page,
    totalPages: Math.max(page, Math.ceil(Math.min(total, MERGED_DISCOVER_LIMIT) / PAGE_SIZE)),
    totalResults: total,
    results,
    mode: "discover",
    truncated: streams.some((s) => s.truncated) || total > MERGED_DISCOVER_LIMIT,
    fuzzy: false,
    estimatedTotal: !exhausted && overlapping,
    nextStart: exhausted || position >= MERGED_DISCOVER_LIMIT ? null : position,
  };
}

async function searchPage(query: string, page: number): Promise<RawPage> {
  return tmdbGet<RawPage>("/search/movie", { query, page, include_adult: false }, TTL.list);
}

/** Filters that can be checked on search results directly (everything but runtime and age rating). */
function applyFilters(movies: MovieSummary[], filters: MovieFilters): MovieSummary[] {
  return movies.filter((m) => {
    if (filters.genres.length) {
      const matches = filters.genres.filter((g) => m.genreIds.includes(g)).length;
      if (filters.genreMode === "all" ? matches < filters.genres.length : matches === 0) return false;
    }
    if (filters.excludeGenres.length && filters.excludeGenres.some((g) => m.genreIds.includes(g))) return false;
    if (!matchesYears(m.year, filters)) return false;
    if (filters.ratingMin !== null && m.voteAverage < filters.ratingMin) return false;
    // A film nobody has voted on has no score to be low.
    if (filters.ratingMax !== null && (m.voteCount === 0 || m.voteAverage > filters.ratingMax)) return false;
    if (filters.votesMin !== null && m.voteCount < filters.votesMin) return false;
    if (filters.votesMax !== null && m.voteCount > filters.votesMax) return false;
    if (filters.languages.length && !(m.originalLanguage && filters.languages.includes(m.originalLanguage))) return false;
    return true;
  });
}

/** How a sort orders movies. TMDB's popularity stands in for "relevance" when browsing. */
function movieOrder(sort: MovieFilters["sort"]): (a: MovieSummary, b: MovieSummary) => number {
  const byDate = (m: MovieSummary) => m.releaseDate ?? "";
  switch (sort) {
    case "rating":
      return (a, b) => b.voteAverage - a.voteAverage || b.voteCount - a.voteCount;
    case "newest":
      return (a, b) => byDate(b).localeCompare(byDate(a));
    case "oldest":
      // Undated films last.
      return (a, b) => (a.releaseDate && b.releaseDate ? a.releaseDate.localeCompare(b.releaseDate) : Number(!a.releaseDate) - Number(!b.releaseDate));
    case "title":
      return (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
    default:
      return (a, b) => b.popularity - a.popularity;
  }
}

function sortMovies(movies: MovieSummary[], sort: MovieFilters["sort"]): MovieSummary[] {
  return sort === "relevance" ? [...movies] : [...movies].sort(movieOrder(sort));
}

/** Movie facts (runtime, US age rating). `null` = TMDB no longer has the movie. */
const factsCache = new LruCache<MovieFacts | null>(20000);
/** Summaries of the films in collections. `null` = TMDB no longer has the movie. */
const listedCache = new LruCache<MovieSummary | null>(2000);

/** Test helper: forget cached movie facts, collection films and streaming offers. */
export function __resetMovieCaches() {
  factsCache.clear();
  listedCache.clear();
  __resetWatchCaches();
}

/** Runtime and US age rating of one movie, or null if TMDB doesn't have it. Cached for a day. */
export async function getMovieFacts(id: number): Promise<MovieFacts | null> {
  const key = String(id);
  const cached = factsCache.get(key);
  if (cached !== undefined) return cached;
  try {
    // Not stored in the shared response cache: only the extracted facts are kept.
    const raw = await tmdbGet(`/movie/${id}`, { append_to_response: "release_dates,keywords" }, TTL.reference, { cache: false });
    const facts = toMovieFacts(raw);
    factsCache.set(key, facts, TTL.reference);
    return facts;
  } catch (error) {
    if (error instanceof TmdbError && error.status === 404) {
      factsCache.set(key, null, TTL.details);
      return null;
    }
    const stale = factsCache.getStale(key);
    if (stale !== undefined) return stale;
    throw error;
  }
}

/**
 * One film of a collection, as a summary, or null if TMDB doesn't have it.
 * The same request gives its facts, so filters on a collection need no more
 * lookups. Cached (popularity and votes move, so not as long as facts).
 */
async function getListedMovie(id: number): Promise<MovieSummary | null> {
  const key = String(id);
  const cached = listedCache.get(key);
  if (cached !== undefined) return cached;
  try {
    const raw = await tmdbGet(`/movie/${id}`, { append_to_response: "release_dates,keywords" }, TTL.details, { cache: false });
    const movie = toMovieSummary(raw);
    listedCache.set(key, movie, TTL.details);
    factsCache.set(key, movie ? toMovieFacts(raw) : null, TTL.reference);
    return movie;
  } catch (error) {
    if (error instanceof TmdbError && error.status === 404) {
      listedCache.set(key, null, TTL.details);
      factsCache.set(key, null, TTL.details);
      return null;
    }
    const stale = listedCache.getStale(key);
    if (stale !== undefined) return stale;
    throw error;
  }
}

/** A collection's films in its order, without any TMDB no longer has. */
async function collectionFilms(collection: CollectionDefinition): Promise<MovieSummary[]> {
  const limit = limiter(FACT_CONCURRENCY);
  const films = await Promise.all(collection.films.map((id) => limit(() => getListedMovie(id))));
  return dedupeMovies(films.filter((m): m is MovieSummary => m !== null));
}

/** Facts for each movie in order; `undefined` where the lookup budget ran out first. */
async function lookupFacts(movies: MovieSummary[], budget: { remaining: number }) {
  return Promise.all(
    movies.map((m): Promise<MovieFacts | null | undefined> => {
      const cached = factsCache.get(String(m.id));
      if (cached !== undefined) return Promise.resolve(cached);
      if (budget.remaining <= 0) return Promise.resolve(undefined);
      budget.remaining--;
      return getMovieFacts(m.id);
    }),
  );
}

const watchRegionOf = (filters: MovieFilters) => filters.watchRegion ?? DEFAULT_WATCH_REGION;

/**
 * Whether each candidate passes the detail-level filters, in order;
 * `undefined` where the lookup budget ran out first. Streaming offers are
 * only looked up for candidates whose facts already match.
 */
async function checkCandidates(movies: MovieSummary[], filters: MovieFilters, budget: { remaining: number }): Promise<(boolean | undefined)[]> {
  const verdicts: (boolean | undefined)[] = movies.map(() => true);
  if (needsMovieFacts(filters)) {
    const facts = await lookupFacts(movies, budget);
    facts.forEach((found, i) => {
      verdicts[i] = found === undefined ? undefined : Boolean(found && matchesMovieFacts(found, filters));
    });
  }
  if (needsWatchLookup(filters)) {
    const region = watchRegionOf(filters);
    const offers = await Promise.all(
      movies.map((m, i) => {
        if (verdicts[i] !== true) return Promise.resolve(undefined);
        const cached = peekWatchAvailability(m.id, region);
        if (cached !== undefined) return Promise.resolve(cached);
        if (budget.remaining <= 0) return Promise.resolve(undefined);
        budget.remaining--;
        return getWatchAvailability(m.id, region);
      }),
    );
    offers.forEach((found, i) => {
      if (verdicts[i] === true) verdicts[i] = found === undefined ? undefined : matchesWatchProviders(found, filters);
    });
  }
  return verdicts;
}

/** A candidate's verdict from cached lookups alone; undefined when something isn't cached yet. */
function cachedVerdict(m: MovieSummary, filters: MovieFilters): boolean | undefined {
  if (needsMovieFacts(filters)) {
    const facts = factsCache.get(String(m.id));
    if (facts === undefined) return undefined;
    if (!facts || !matchesMovieFacts(facts, filters)) return false;
  }
  if (needsWatchLookup(filters)) {
    const offers = peekWatchAvailability(m.id, watchRegionOf(filters));
    if (offers === undefined) return undefined;
    if (!matchesWatchProviders(offers, filters)) return false;
  }
  return true;
}

/**
 * Upstream search results in TMDB relevance order, deduplicated. Pages are
 * fetched on demand, a few in parallel, up to SEARCH_SCAN_PAGES.
 */
async function openSearchScan(query: string) {
  const first = await searchPage(query, 1);
  const { totalPages, totalResults } = pageInfo(first);
  const lastPage = Math.min(SEARCH_SCAN_PAGES, totalPages);
  const movies: MovieSummary[] = [];
  const seen = new Set<number>();
  const add = (list: MovieSummary[]) => {
    for (const m of list) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      movies.push(m);
    }
  };
  let initial = toMovieSummaries(first.results);
  let fuzzy = false;
  if (lastPage <= 1 && initial.length < 5) {
    const expanded = await withVariants(query, initial);
    fuzzy = expanded.length > initial.length;
    initial = expanded;
  }
  add(initial);
  let fetched = 1;
  return {
    movies,
    fuzzy,
    /** More upstream matches exist than the scan window covers. */
    truncated: totalPages > SEARCH_SCAN_PAGES,
    /** Upstream results in the scan window (TMDB's own count). */
    windowSize: Math.min(totalResults, SEARCH_SCAN_PAGES * PAGE_SIZE),
    exhausted: () => fetched >= lastPage,
    /** Fetch the next batch of upstream pages. False when the window is exhausted. */
    async more(): Promise<boolean> {
      if (fetched >= lastPage) return false;
      const from = fetched + 1;
      const to = Math.min(lastPage, fetched + SCAN_BATCH);
      const pages = await Promise.all(Array.from({ length: to - from + 1 }, (_, i) => searchPage(query, from + i)));
      fetched = to;
      for (const raw of pages) add(toMovieSummaries(raw.results));
      return true;
    },
  };
}

/**
 * Text search. Without filters or a custom sort this is a straight
 * pass-through of TMDB pages (with spelling-tolerant variants when the first
 * page has very few hits).
 *
 * With filters or a custom sort, the server scans up to SEARCH_SCAN_PAGES of
 * TMDB matches, keeps those passing the filters (runtime and age rating are
 * checked against each candidate's details), orders them and returns them
 * by cursor: `start` is a position in that ordered candidate list and the
 * response's `nextStart` continues after the last candidate checked.
 */
export async function searchMovies(
  rawQuery: string,
  filters: MovieFilters,
  page: number,
  start: number | null = null,
): Promise<MoviePage> {
  const query = normalizeQuery(rawQuery);
  if (query.length < MIN_QUERY_LENGTH) {
    throw new TmdbError(400, "invalid_query", `Search needs at least ${MIN_QUERY_LENGTH} characters.`);
  }

  if (browsesListedFilms(filters)) return listedMovies(filters, query, page, start ?? (page - 1) * PAGE_SIZE);

  if (!searchNeedsAggregation(filters)) {
    const raw = await searchPage(query, page);
    const { totalPages, totalResults } = pageInfo(raw);
    let results = toMovieSummaries(raw.results);
    let fuzzy = false;
    if (page === 1 && results.length < 5) {
      const expanded = await withVariants(query, results);
      if (expanded.length > results.length) {
        fuzzy = expanded.length > results.length;
        results = expanded;
      }
    }
    return {
      page,
      totalPages: fuzzy ? Math.max(1, totalPages) : totalPages,
      totalResults: fuzzy ? Math.max(totalResults, results.length) : totalResults,
      results,
      mode: "search",
      truncated: false,
      fuzzy,
    };
  }
  return filteredSearch(query, filters, page, start ?? (page - 1) * PAGE_SIZE);
}

/** Movies to filter, in source order, fetched as needed (search results or a filmography). */
interface CandidateSource {
  movies: MovieSummary[];
  /** Fetch more candidates; false when there are no more. */
  more(): Promise<boolean>;
  exhausted(): boolean;
  /** Expected number of candidates in the whole source. */
  windowSize: number;
  truncated: boolean;
  fuzzy: boolean;
}

async function filteredSearch(query: string, filters: MovieFilters, page: number, start: number): Promise<MoviePage> {
  return filteredPage(await openSearchScan(query), filters, page, start, "search");
}

/**
 * One cursor page of candidates that pass the filters. Summary-level filters
 * apply directly; runtime, age rating, themes, studios, country and
 * streaming services need each candidate's details or offers (cached, with a
 * per-request lookup budget).
 */
async function filteredPage(source: CandidateSource, filters: MovieFilters, page: number, start: number, mode: MoviePage["mode"]): Promise<MoviePage> {
  const relevance = filters.sort === "relevance";
  const withLookups = needsMovieFacts(filters) || needsWatchLookup(filters);
  // A custom sort orders the whole source, so all of it is needed up front;
  // source order is scanned only as far as needed.
  if (!relevance) while (await source.more());
  const order = () => (relevance ? applyFilters(source.movies, filters) : sortMovies(applyFilters(source.movies, filters), filters.sort));

  let candidates = order();
  const results: MovieSummary[] = [];
  const budget = { remaining: FACT_LOOKUP_BUDGET };
  let index = start;
  fill: while (results.length < PAGE_SIZE) {
    if (index >= candidates.length) {
      if (relevance && (await source.more())) {
        candidates = order();
        continue;
      }
      break;
    }
    if (!withLookups) {
      results.push(candidates[index++]);
      continue;
    }
    const chunk = candidates.slice(index, index + FACT_CONCURRENCY);
    const verdicts = await checkCandidates(chunk, filters, budget);
    for (let i = 0; i < chunk.length; i++) {
      if (results.length >= PAGE_SIZE) break fill;
      const verdict = verdicts[i];
      if (verdict === undefined) break fill; // lookup budget spent: continue in the next request
      index++;
      if (verdict) results.push(chunk[i]);
    }
  }

  const exhausted = index >= candidates.length && source.exhausted();
  const total = estimateMatches(candidates, source, filters, withLookups);
  return {
    page,
    totalPages: Math.max(page, Math.ceil(total.count / PAGE_SIZE)),
    totalResults: total.count,
    results,
    mode,
    truncated: source.truncated,
    fuzzy: source.fuzzy,
    estimatedTotal: total.estimated,
    nextStart: exhausted ? null : index,
  };
}

/** Whether a filmography credit is the given role. */
function creditMatchesRole(credit: { kind: "cast" | "crew"; job: string | null; department: string | null }, role: PersonFilter["role"]): boolean {
  switch (role) {
    case "any":
      return true;
    case "cast":
      return credit.kind === "cast";
    case "director":
      return credit.kind === "crew" && credit.job === "Director";
    case "writer":
      return credit.kind === "crew" && credit.department === "Writing";
    case "cinematography":
      return credit.kind === "crew" && credit.job === "Director of Photography";
    case "composer":
      return credit.kind === "crew" && (credit.job === "Original Music Composer" || credit.job === "Music");
    case "editor":
      return credit.kind === "crew" && credit.job === "Editor";
  }
}

/** Movies a person made in the given role (from their TMDB filmography). */
export async function personFilmography(person: PersonFilter): Promise<MovieSummary[]> {
  const raw = await tmdbGet(`/person/${person.id}/movie_credits`, {}, TTL.details);
  return dedupeMovies(
    toPersonCredits(raw)
      .filter((credit) => creditMatchesRole(credit, person.role))
      .map((credit) => credit.movie),
  );
}

/**
 * Films from lists the server builds itself, optionally matching a title
 * query, filtered and paged like search: a collection's films, or films made
 * by every selected person (in their roles), or both. Default order: the
 * collection's own, otherwise popularity.
 */
async function listedMovies(filters: MovieFilters, rawQuery: string | null, page: number, start: number): Promise<MoviePage> {
  const collection = collectionById(filters.collection);
  const [listed, filmographies] = await Promise.all([
    collection ? collectionFilms(collection) : null,
    Promise.all(
      filters.people.map((person) =>
        personFilmography(person).catch((error) => {
          if (error instanceof TmdbError && error.status === 404) return [] as MovieSummary[];
          throw error;
        }),
      ),
    ),
  ]);
  let movies = listed ?? [...filmographies[0]].sort((a, b) => b.popularity - a.popularity);
  for (const list of listed ? filmographies : filmographies.slice(1)) {
    const ids = new Set(list.map((m) => m.id));
    movies = movies.filter((m) => ids.has(m.id));
  }
  const query = rawQuery ? normalizeQuery(rawQuery) : "";
  if (query) movies = movies.filter((m) => movieMatchScore(query, m) >= 0.6);
  const source: CandidateSource = {
    movies,
    more: async () => false,
    exhausted: () => true,
    windowSize: movies.length,
    truncated: false,
    fuzzy: false,
  };
  return filteredPage(source, filters, page, start, query ? "search" : "discover");
}

/**
 * Number of matches over the whole scan window. Exact once every candidate
 * has been scanned (and, for detail-level filters, looked up); otherwise
 * extrapolated from what is known so far.
 */
function estimateMatches(
  candidates: MovieSummary[],
  scan: { movies: MovieSummary[]; windowSize: number; exhausted: () => boolean },
  filters: MovieFilters,
  withLookups: boolean,
): { count: number; estimated: boolean } {
  // Candidates expected in the part of the window not fetched yet.
  const unscanned = scan.exhausted()
    ? 0
    : Math.max(0, scan.windowSize - scan.movies.length) * (scan.movies.length ? candidates.length / scan.movies.length : 0);
  if (!withLookups) return { count: Math.round(candidates.length + unscanned), estimated: unscanned > 0 };
  let known = 0;
  let matched = 0;
  for (const m of candidates) {
    const verdict = cachedVerdict(m, filters);
    if (verdict === undefined) continue;
    known++;
    if (verdict) matched++;
  }
  const unknown = candidates.length - known + unscanned;
  if (unknown <= 0) return { count: matched, estimated: false };
  const rate = known ? matched / known : 0.5;
  return { count: Math.round(matched + unknown * rate), estimated: true };
}

/** Merge results for spelling-tolerant query variants and re-rank by similarity. */
async function withVariants(query: string, initial: MovieSummary[]): Promise<MovieSummary[]> {
  const variants = searchVariants(query);
  if (!variants.length) return initial;
  const pages = await Promise.all(
    variants.map((variant) =>
      searchPage(variant, 1).catch((error) => {
        if (error instanceof TmdbError && error.status === 404) return { results: [] } as RawPage;
        throw error;
      }),
    ),
  );
  const extra = pages.flatMap((raw) => toMovieSummaries(raw.results));
  const extraIds = new Set(initial.map((m) => m.id));
  const relevantExtra = rankByRelevance(
    query,
    extra.filter((m) => !extraIds.has(m.id)),
    0.45,
  );
  return dedupeMovies([...initial, ...relevantExtra]).slice(0, 40);
}

export async function getMovieDetails(id: number): Promise<MovieDetails> {
  const raw = await tmdbGet(
    `/movie/${id}`,
    { append_to_response: "credits,videos,recommendations,release_dates,keywords" },
    TTL.details,
  );
  const details = toMovieDetails(raw);
  if (!details) throw new TmdbError(404, "not_found", "That movie could not be found.");
  return details;
}

export const FALLBACK_GENRES: Genre[] = [
  { id: 28, name: "Action" },
  { id: 12, name: "Adventure" },
  { id: 16, name: "Animation" },
  { id: 35, name: "Comedy" },
  { id: 80, name: "Crime" },
  { id: 99, name: "Documentary" },
  { id: 18, name: "Drama" },
  { id: 10751, name: "Family" },
  { id: 14, name: "Fantasy" },
  { id: 36, name: "History" },
  { id: 27, name: "Horror" },
  { id: 10402, name: "Music" },
  { id: 9648, name: "Mystery" },
  { id: 10749, name: "Romance" },
  { id: 878, name: "Science Fiction" },
  { id: 10770, name: "TV Movie" },
  { id: 53, name: "Thriller" },
  { id: 10752, name: "War" },
  { id: 37, name: "Western" },
];

export const FALLBACK_LANGUAGES: Language[] = sortLanguages([
  { code: "en", name: "English" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "it", name: "Italian" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
  { code: "zh", name: "Mandarin" },
  { code: "cn", name: "Cantonese" },
  { code: "hi", name: "Hindi" },
  { code: "pt", name: "Portuguese" },
  { code: "ru", name: "Russian" },
  { code: "sv", name: "Swedish" },
  { code: "da", name: "Danish" },
  { code: "no", name: "Norwegian" },
  { code: "nl", name: "Dutch" },
  { code: "pl", name: "Polish" },
  { code: "tr", name: "Turkish" },
  { code: "ar", name: "Arabic" },
  { code: "fa", name: "Persian" },
  { code: "th", name: "Thai" },
  { code: "id", name: "Indonesian" },
  { code: "ta", name: "Tamil" },
  { code: "te", name: "Telugu" },
  { code: "ml", name: "Malayalam" },
  { code: "he", name: "Hebrew" },
]);

/** Genres with a static fallback so filters keep working if TMDB is down. */
export async function getGenres(): Promise<{ genres: Genre[]; fallback: boolean }> {
  try {
    const genres = toGenres(await tmdbGet("/genre/movie/list", {}, TTL.reference));
    if (genres.length) return { genres, fallback: false };
  } catch (error) {
    console.warn("[movies] genre list unavailable, using fallback:", (error as Error).message);
  }
  return { genres: FALLBACK_GENRES, fallback: true };
}

export async function getLanguages(): Promise<{ languages: Language[]; fallback: boolean }> {
  try {
    const languages = toLanguages(await tmdbGet("/configuration/languages", { language: null }, TTL.reference));
    if (languages.length) return { languages, fallback: false };
  } catch (error) {
    console.warn("[movies] language list unavailable, using fallback:", (error as Error).message);
  }
  return { languages: FALLBACK_LANGUAGES, fallback: true };
}
