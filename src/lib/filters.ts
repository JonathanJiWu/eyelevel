/**
 * Movie filter model shared by the client (UI + URL state) and the server
 * (validation + translation to TMDB query parameters).
 */

export type SortKey = "relevance" | "popularity" | "rating" | "newest" | "oldest" | "title";
export type GenreMode = "any" | "all";
export type RuntimeBucket = "any" | "short" | "medium" | "long";
/** What a person did on a film. "any" = cast or crew in any role. */
export type PersonRole = "any" | "director" | "cast" | "writer" | "cinematography" | "composer" | "editor";

export interface PersonFilter {
  /** TMDB person id. */
  id: number;
  role: PersonRole;
}

export interface MovieFilters {
  genres: number[];
  genreMode: GenreMode;
  /** Genres a movie must not have. */
  excludeGenres: number[];
  yearFrom: number | null;
  yearTo: number | null;
  /** Minimum TMDB review score, 0-10. */
  ratingMin: number | null;
  /** Minimum number of TMDB votes (a proxy for popularity / notability). */
  votesMin: number | null;
  /** Maximum number of TMDB votes, for lesser-known films. */
  votesMax: number | null;
  /** ISO 639-1 original language code. */
  language: string | null;
  /** ISO 3166-1 country of origin, e.g. "JP". */
  country: string | null;
  /** TMDB keyword ids: themes, movements, styles (e.g. neo-noir). */
  keywords: number[];
  keywordMode: GenreMode;
  /** TMDB company ids: studios and production companies (any of them). */
  companies: number[];
  /** People who made the film; every one must match (in the given role). */
  people: PersonFilter[];
  runtime: RuntimeBucket;
  /** US age rating (certification), e.g. "PG-13". */
  certification: string | null;
  /**
   * TMDB watch provider ids: streaming on any of these services, with a
   * subscription or free (rentals and purchases don't count).
   */
  providers: number[];
  /** ISO 3166-1 country the `providers` filter applies to (DEFAULT_WATCH_REGION when unset). */
  watchRegion: string | null;
  sort: SortKey;
}

/** Country used for streaming availability when none is chosen. */
export const DEFAULT_WATCH_REGION = "US";
/** TMDB monetization types that count as "streaming on" a service. */
export const STREAMING_MONETIZATION = "flatrate|free|ads";

export const MIN_YEAR = 1874;
export const maxYear = () => new Date().getUTCFullYear() + 5;

/**
 * "relevance" is the default: popularity when browsing, TMDB relevance when
 * searching. Every other key forces that explicit order in both modes.
 */
export const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "relevance", label: "Recommended" },
  { key: "popularity", label: "Most popular" },
  { key: "rating", label: "Highest rated" },
  { key: "newest", label: "Newest" },
  { key: "oldest", label: "Oldest" },
  { key: "title", label: "Title A–Z" },
];

export const RUNTIME_OPTIONS: { key: RuntimeBucket; label: string; min?: number; max?: number }[] = [
  { key: "any", label: "Any length" },
  { key: "short", label: "Under 90 min", max: 89 },
  { key: "medium", label: "90–150 min", min: 90, max: 150 },
  { key: "long", label: "Over 150 min", min: 151 },
];

export const CERTIFICATIONS = ["G", "PG", "PG-13", "R", "NC-17"] as const;

export const RATING_OPTIONS = [null, 5, 6, 7, 8] as const;
export const VOTES_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: "Any" },
  { value: 100, label: "100+ votes" },
  { value: 1000, label: "1k+ votes" },
  { value: 10000, label: "10k+ votes" },
];

/** Cap the "lesser-known" end: films with at most this many TMDB votes. */
export const VOTES_MAX_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: "Any" },
  { value: 10000, label: "Under 10k votes" },
  { value: 1000, label: "Under 1k votes" },
];

export const PERSON_ROLES: { key: PersonRole; label: string; credit: string }[] = [
  { key: "director", label: "Director", credit: "Directed by" },
  { key: "cast", label: "Cast", credit: "Starring" },
  { key: "writer", label: "Writer", credit: "Written by" },
  { key: "cinematography", label: "Cinematographer", credit: "Shot by" },
  { key: "composer", label: "Composer", credit: "Music by" },
  { key: "editor", label: "Editor", credit: "Edited by" },
  { key: "any", label: "Any role", credit: "With" },
];

/** Limits keep URLs and upstream queries reasonable. */
export const FILTER_LIMITS = { genres: 10, excludeGenres: 10, keywords: 5, companies: 5, people: 3, providers: 20 } as const;

export const DEFAULT_FILTERS: MovieFilters = Object.freeze({
  genres: [],
  genreMode: "any",
  excludeGenres: [],
  yearFrom: null,
  yearTo: null,
  ratingMin: null,
  votesMin: null,
  votesMax: null,
  language: null,
  country: null,
  keywords: [],
  keywordMode: "any",
  companies: [],
  people: [],
  runtime: "any",
  certification: null,
  providers: [],
  watchRegion: null,
  sort: "relevance",
}) as MovieFilters;

export function defaultFilters(): MovieFilters {
  return { ...DEFAULT_FILTERS, genres: [], excludeGenres: [], keywords: [], companies: [], people: [], providers: [] };
}

/** Every URL parameter the filters use (for clearing them from a URL). */
export const FILTER_PARAM_NAMES = [
  "genres",
  "genreMode",
  "exclude",
  "yearFrom",
  "yearTo",
  "ratingMin",
  "votesMin",
  "votesMax",
  "language",
  "country",
  "keywords",
  "keywordMode",
  "companies",
  "people",
  "runtime",
  "certification",
  "providers",
  "watchRegion",
  "sort",
] as const;

const SORT_KEYS = new Set<SortKey>(SORT_OPTIONS.map((o) => o.key));
const RUNTIME_KEYS = new Set<RuntimeBucket>(RUNTIME_OPTIONS.map((o) => o.key));
const ROLE_KEYS = new Set<PersonRole>(PERSON_ROLES.map((r) => r.key));

export class FilterValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FilterValidationError";
  }
}

type ParamSource = { get(name: string): string | null } | Record<string, string | string[] | undefined>;

function read(source: ParamSource, name: string): string | null {
  if (typeof (source as { get?: unknown }).get === "function") {
    const value = (source as { get(name: string): string | null }).get(name);
    return value === null || value === "" ? null : value;
  }
  const raw = (source as Record<string, string | string[] | undefined>)[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value === undefined || value === "" ? null : value;
}

function parseIntStrict(value: string, name: string): number {
  if (!/^-?\d+$/.test(value)) throw new FilterValidationError(`"${name}" must be a whole number.`);
  return Number(value);
}

function parseNumber(value: string, name: string): number {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new FilterValidationError(`"${name}" must be a number.`);
  return n;
}

/** Comma (or pipe) separated positive ids, de-duplicated. */
function parseIds(raw: string, name: string, max: number): number[] {
  const ids = raw.split(/[,|]/).filter(Boolean).map((part) => parseIntStrict(part, name));
  if (ids.some((id) => id <= 0 || id > 999_999_999)) throw new FilterValidationError(`"${name}" must be positive ids.`);
  const unique = Array.from(new Set(ids));
  if (unique.length > max) throw new FilterValidationError(`Select at most ${max} for "${name}".`);
  return unique;
}

/**
 * Parse filters from URL search params (or expo-router params).
 * strict=true throws on invalid input (server); strict=false silently drops
 * invalid values (client, so a hand-edited URL never breaks the page).
 */
export function parseFilters(source: ParamSource, { strict = false } = {}): MovieFilters {
  const filters = defaultFilters();
  const attempt = (fn: () => void) => {
    try {
      fn();
    } catch (error) {
      if (strict) throw error;
    }
  };

  attempt(() => {
    const raw = read(source, "genres");
    if (!raw) return;
    filters.genres = parseIds(raw, "genres", FILTER_LIMITS.genres);
  });
  attempt(() => {
    const raw = read(source, "exclude");
    if (!raw) return;
    filters.excludeGenres = parseIds(raw, "exclude", FILTER_LIMITS.excludeGenres).filter((id) => !filters.genres.includes(id));
  });
  attempt(() => {
    const raw = read(source, "genreMode");
    if (!raw) return;
    if (raw !== "any" && raw !== "all") throw new FilterValidationError('"genreMode" must be "any" or "all".');
    filters.genreMode = raw;
  });
  attempt(() => {
    const raw = read(source, "yearFrom");
    if (!raw) return;
    const year = parseIntStrict(raw, "yearFrom");
    if (year < MIN_YEAR || year > maxYear()) throw new FilterValidationError(`"yearFrom" must be between ${MIN_YEAR} and ${maxYear()}.`);
    filters.yearFrom = year;
  });
  attempt(() => {
    const raw = read(source, "yearTo");
    if (!raw) return;
    const year = parseIntStrict(raw, "yearTo");
    if (year < MIN_YEAR || year > maxYear()) throw new FilterValidationError(`"yearTo" must be between ${MIN_YEAR} and ${maxYear()}.`);
    filters.yearTo = year;
  });
  attempt(() => {
    if (filters.yearFrom !== null && filters.yearTo !== null && filters.yearFrom > filters.yearTo) {
      throw new FilterValidationError('"yearFrom" cannot be later than "yearTo".');
    }
  });
  if (!strict && filters.yearFrom !== null && filters.yearTo !== null && filters.yearFrom > filters.yearTo) {
    [filters.yearFrom, filters.yearTo] = [filters.yearTo, filters.yearFrom];
  }
  attempt(() => {
    const raw = read(source, "ratingMin");
    if (!raw) return;
    const rating = parseNumber(raw, "ratingMin");
    if (rating < 0 || rating > 10) throw new FilterValidationError('"ratingMin" must be between 0 and 10.');
    filters.ratingMin = rating === 0 ? null : rating;
  });
  attempt(() => {
    const raw = read(source, "votesMin");
    if (!raw) return;
    const votes = parseIntStrict(raw, "votesMin");
    if (votes < 0 || votes > 1_000_000) throw new FilterValidationError('"votesMin" must be between 0 and 1000000.');
    filters.votesMin = votes === 0 ? null : votes;
  });
  attempt(() => {
    const raw = read(source, "votesMax");
    if (!raw) return;
    const votes = parseIntStrict(raw, "votesMax");
    if (votes < 1 || votes > 10_000_000) throw new FilterValidationError('"votesMax" must be between 1 and 10000000.');
    filters.votesMax = votes;
  });
  attempt(() => {
    if (filters.votesMin !== null && filters.votesMax !== null && filters.votesMin > filters.votesMax) {
      throw new FilterValidationError('"votesMin" cannot be more than "votesMax".');
    }
  });
  if (!strict && filters.votesMin !== null && filters.votesMax !== null && filters.votesMin > filters.votesMax) {
    filters.votesMax = null;
  }
  attempt(() => {
    const raw = read(source, "language");
    if (!raw) return;
    if (!/^[a-z]{2}$/.test(raw)) throw new FilterValidationError('"language" must be a 2-letter ISO 639-1 code.');
    filters.language = raw;
  });
  attempt(() => {
    const raw = read(source, "country");
    if (!raw) return;
    if (!/^[A-Za-z]{2}$/.test(raw)) throw new FilterValidationError('"country" must be a 2-letter ISO 3166-1 code.');
    filters.country = raw.toUpperCase();
  });
  attempt(() => {
    const raw = read(source, "keywords");
    if (!raw) return;
    filters.keywords = parseIds(raw, "keywords", FILTER_LIMITS.keywords);
  });
  attempt(() => {
    const raw = read(source, "keywordMode");
    if (!raw) return;
    if (raw !== "any" && raw !== "all") throw new FilterValidationError('"keywordMode" must be "any" or "all".');
    filters.keywordMode = raw;
  });
  attempt(() => {
    const raw = read(source, "companies");
    if (!raw) return;
    filters.companies = parseIds(raw, "companies", FILTER_LIMITS.companies);
  });
  attempt(() => {
    const raw = read(source, "people");
    if (!raw) return;
    const people: PersonFilter[] = [];
    for (const part of raw.split(",").filter(Boolean)) {
      const match = /^(\d{1,9})(?:-([a-z]+))?$/.exec(part);
      if (!match || Number(match[1]) <= 0) throw new FilterValidationError('"people" must look like 525-director,1158-cast.');
      const role = (match[2] ?? "any") as PersonRole;
      if (!ROLE_KEYS.has(role)) throw new FilterValidationError(`"${role}" is not a supported role.`);
      const id = Number(match[1]);
      if (!people.some((p) => p.id === id && p.role === role)) people.push({ id, role });
    }
    if (people.length > FILTER_LIMITS.people) throw new FilterValidationError(`Select at most ${FILTER_LIMITS.people} people.`);
    filters.people = people;
  });
  attempt(() => {
    const raw = read(source, "runtime");
    if (!raw) return;
    if (!RUNTIME_KEYS.has(raw as RuntimeBucket)) throw new FilterValidationError('"runtime" must be any, short, medium or long.');
    filters.runtime = raw as RuntimeBucket;
  });
  attempt(() => {
    const raw = read(source, "certification");
    if (!raw) return;
    if (!(CERTIFICATIONS as readonly string[]).includes(raw)) {
      throw new FilterValidationError(`"certification" must be one of ${CERTIFICATIONS.join(", ")}.`);
    }
    filters.certification = raw;
  });
  attempt(() => {
    const raw = read(source, "providers");
    if (!raw) return;
    filters.providers = parseIds(raw, "providers", FILTER_LIMITS.providers);
  });
  attempt(() => {
    const raw = read(source, "watchRegion");
    if (!raw) return;
    if (!/^[A-Za-z]{2}$/.test(raw)) throw new FilterValidationError('"watchRegion" must be a 2-letter ISO 3166-1 code.');
    filters.watchRegion = raw.toUpperCase();
  });
  // The region only matters for the providers filter.
  if (!filters.providers.length) filters.watchRegion = null;
  attempt(() => {
    const raw = read(source, "sort");
    if (!raw) return;
    if (!SORT_KEYS.has(raw as SortKey)) throw new FilterValidationError('"sort" is not a supported sort order.');
    filters.sort = raw as SortKey;
  });
  return filters;
}

/** Serialize filters into a flat params object, omitting defaults. */
export function filtersToParams(filters: MovieFilters): Record<string, string> {
  const params: Record<string, string> = {};
  if (filters.genres.length) params.genres = [...filters.genres].sort((a, b) => a - b).join(",");
  if (filters.genres.length > 1 && filters.genreMode !== "any") params.genreMode = filters.genreMode;
  if (filters.excludeGenres.length) params.exclude = [...filters.excludeGenres].sort((a, b) => a - b).join(",");
  if (filters.yearFrom !== null) params.yearFrom = String(filters.yearFrom);
  if (filters.yearTo !== null) params.yearTo = String(filters.yearTo);
  if (filters.ratingMin !== null) params.ratingMin = String(filters.ratingMin);
  if (filters.votesMin !== null) params.votesMin = String(filters.votesMin);
  if (filters.votesMax !== null) params.votesMax = String(filters.votesMax);
  if (filters.language) params.language = filters.language;
  if (filters.country) params.country = filters.country;
  if (filters.keywords.length) params.keywords = [...filters.keywords].sort((a, b) => a - b).join(",");
  if (filters.keywords.length > 1 && filters.keywordMode !== "any") params.keywordMode = filters.keywordMode;
  if (filters.companies.length) params.companies = [...filters.companies].sort((a, b) => a - b).join(",");
  if (filters.people.length) params.people = filters.people.map((p) => `${p.id}-${p.role}`).join(",");
  if (filters.runtime !== "any") params.runtime = filters.runtime;
  if (filters.certification) params.certification = filters.certification;
  if (filters.providers.length) {
    params.providers = [...filters.providers].sort((a, b) => a - b).join(",");
    if (filters.watchRegion) params.watchRegion = filters.watchRegion;
  }
  if (filters.sort !== DEFAULT_FILTERS.sort) params.sort = filters.sort;
  return params;
}

/** Number of user-set filter criteria (sort excluded). */
export function countActiveFilters(filters: MovieFilters): number {
  let count = 0;
  if (filters.genres.length) count++;
  if (filters.excludeGenres.length) count++;
  if (filters.yearFrom !== null || filters.yearTo !== null) count++;
  if (filters.ratingMin !== null) count++;
  if (filters.votesMin !== null) count++;
  if (filters.votesMax !== null) count++;
  if (filters.language) count++;
  if (filters.country) count++;
  if (filters.keywords.length) count++;
  if (filters.companies.length) count++;
  count += filters.people.length;
  if (filters.runtime !== "any") count++;
  if (filters.certification) count++;
  if (filters.providers.length) count++;
  return count;
}

/** True when any filter or a non-default sort is set. */
export function hasActiveCriteria(filters: MovieFilters): boolean {
  return countActiveFilters(filters) > 0 || filters.sort !== "relevance";
}

export function sameFilters(a: MovieFilters, b: MovieFilters): boolean {
  return JSON.stringify(filtersToParams(a)) === JSON.stringify(filtersToParams(b));
}

function isoToday(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Translate filters into TMDB /discover/movie query parameters.
 * Adds sensible vote-count floors so "highest rated" / "oldest" are not
 * dominated by entries with a single vote.
 */
export function toTmdbDiscoverParams(filters: MovieFilters, page: number): Record<string, string | number | boolean> {
  const params: Record<string, string | number | boolean> = {
    include_adult: false,
    include_video: false,
    page,
  };
  const sortMap: Record<SortKey, string> = {
    relevance: "popularity.desc",
    popularity: "popularity.desc",
    rating: "vote_average.desc",
    newest: "primary_release_date.desc",
    oldest: "primary_release_date.asc",
    title: "title.asc",
  };
  params.sort_by = sortMap[filters.sort];

  if (filters.genres.length) params.with_genres = filters.genres.join(filters.genreMode === "all" ? "," : "|");
  if (filters.excludeGenres.length) params.without_genres = filters.excludeGenres.join(",");
  if (filters.yearFrom !== null) params["primary_release_date.gte"] = `${filters.yearFrom}-01-01`;
  if (filters.yearTo !== null) params["primary_release_date.lte"] = `${filters.yearTo}-12-31`;
  if (filters.sort === "newest") {
    const today = isoToday();
    const lte = params["primary_release_date.lte"] as string | undefined;
    if (!lte || lte > today) params["primary_release_date.lte"] = today;
  }
  if (filters.ratingMin !== null) params["vote_average.gte"] = filters.ratingMin;

  // Automatic floors keep near-unrated entries out of score / date / title
  // orderings. With a "lesser-known" cap they stay well below it, and an
  // explicit minimum inside a range is used as is.
  let votesFloor = 0;
  if (filters.sort === "rating") votesFloor = Math.max(votesFloor, 200);
  if (filters.sort === "oldest" || filters.sort === "title") votesFloor = Math.max(votesFloor, 10);
  if (filters.ratingMin !== null) votesFloor = Math.max(votesFloor, 25);
  if (filters.votesMax !== null) votesFloor = Math.min(votesFloor, Math.floor(filters.votesMax / 2));
  if (filters.votesMin !== null) votesFloor = filters.votesMax !== null ? filters.votesMin : Math.max(votesFloor, filters.votesMin);
  if (votesFloor > 0) params["vote_count.gte"] = votesFloor;
  if (filters.votesMax !== null) params["vote_count.lte"] = filters.votesMax;

  if (filters.language) params.with_original_language = filters.language;
  if (filters.country) params.with_origin_country = filters.country;
  if (filters.keywords.length) params.with_keywords = filters.keywords.join(filters.keywordMode === "all" ? "," : "|");
  if (filters.companies.length) params.with_companies = filters.companies.join("|");
  const runtime = RUNTIME_OPTIONS.find((r) => r.key === filters.runtime);
  if (runtime?.min !== undefined) params["with_runtime.gte"] = runtime.min;
  if (runtime?.max !== undefined) params["with_runtime.lte"] = runtime.max;
  if (filters.certification) {
    params.certification_country = "US";
    params.certification = filters.certification;
  }
  if (filters.providers.length) {
    params.with_watch_providers = filters.providers.join("|");
    params.watch_region = filters.watchRegion ?? DEFAULT_WATCH_REGION;
    params.with_watch_monetization_types = STREAMING_MONETIZATION;
  }
  return params;
}

/**
 * TMDB's search endpoint cannot filter or sort, so when a text query is
 * combined with filters or a non-default sort the server scans the top
 * search results and filters/sorts them itself.
 */
export function searchNeedsAggregation(filters: MovieFilters): boolean {
  return (
    filters.genres.length > 0 ||
    filters.yearFrom !== null ||
    filters.yearTo !== null ||
    filters.ratingMin !== null ||
    filters.votesMin !== null ||
    filters.language !== null ||
    filters.excludeGenres.length > 0 ||
    filters.votesMax !== null ||
    needsMovieFacts(filters) ||
    needsWatchLookup(filters) ||
    filters.sort !== "relevance"
  );
}

/**
 * Streaming availability isn't part of search results or filmographies
 * either: outside of browsing, the providers filter needs each candidate's
 * offers in the chosen country.
 */
export function needsWatchLookup(filters: MovieFilters): boolean {
  return filters.providers.length > 0;
}

/** Whether the providers filter is exactly these services, in this country ("On my services"). */
export function isProvidersFilter(filters: Pick<MovieFilters, "providers" | "watchRegion">, services: number[], region: string): boolean {
  const mine = new Set(services);
  if (!filters.providers.length || filters.providers.length !== mine.size) return false;
  return (filters.watchRegion ?? DEFAULT_WATCH_REGION) === region && filters.providers.every((id) => mine.has(id));
}

/** Whether a movie streams (with a subscription or free) on one of the filter's services. Unknown offers never match. */
export function matchesWatchProviders(
  offers: { stream: { id: number }[]; free: { id: number }[] } | null,
  filters: Pick<MovieFilters, "providers">,
): boolean {
  if (!filters.providers.length) return true;
  if (!offers) return false;
  return [...offers.stream, ...offers.free].some((p) => filters.providers.includes(p.id));
}

/**
 * Runtime, age rating, themes, studios and country are not part of TMDB
 * search results or filmographies: outside of browsing, these filters need
 * each candidate's details.
 */
export function needsMovieFacts(filters: MovieFilters): boolean {
  return (
    filters.runtime !== "any" ||
    filters.certification !== null ||
    filters.keywords.length > 0 ||
    filters.companies.length > 0 ||
    filters.country !== null
  );
}

export interface FilterableFacts {
  runtime: number | null;
  certification: string | null;
  keywordIds?: number[];
  companyIds?: number[];
  countries?: string[];
}

/** Whether a movie's details pass the detail-level filters. Unknown values never match. */
export function matchesMovieFacts(facts: FilterableFacts, filters: MovieFilters): boolean {
  if (filters.runtime !== "any") {
    const range = RUNTIME_OPTIONS.find((r) => r.key === filters.runtime);
    if (facts.runtime === null) return false;
    if (range?.min !== undefined && facts.runtime < range.min) return false;
    if (range?.max !== undefined && facts.runtime > range.max) return false;
  }
  if (filters.certification !== null && facts.certification !== filters.certification) return false;
  if (filters.keywords.length) {
    const ids = facts.keywordIds ?? [];
    const hits = filters.keywords.filter((k) => ids.includes(k)).length;
    if (filters.keywordMode === "all" ? hits < filters.keywords.length : hits === 0) return false;
  }
  if (filters.companies.length && !filters.companies.some((c) => (facts.companyIds ?? []).includes(c))) return false;
  if (filters.country !== null && !(facts.countries ?? []).includes(filters.country)) return false;
  return true;
}

/** Display text for a person filter, e.g. "Directed by Agnès Varda". */
export function personFilterLabel(person: PersonFilter, name: string | undefined): string {
  const role = PERSON_ROLES.find((r) => r.key === person.role) ?? PERSON_ROLES[PERSON_ROLES.length - 1];
  return `${role.credit} ${name ?? `person #${person.id}`}`;
}
