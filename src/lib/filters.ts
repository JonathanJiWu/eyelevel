/**
 * Movie filter model shared by the client (UI + URL state) and the server
 * (validation + translation to TMDB query parameters).
 *
 * Every list filter takes several values. Within a filter a film matches any
 * of them (genres and themes can ask for all instead; people must all
 * match); different filters all apply. In URLs a list is comma-separated,
 * e.g. `language=en,ja,zh`.
 */

export type SortKey = "relevance" | "popularity" | "rating" | "newest" | "oldest" | "title";
export type GenreMode = "any" | "all";
export type RuntimeBucket = "short" | "medium" | "long";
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
  /** Era chips (DECADE_OPTIONS keys, e.g. "1970s", "silent"): released in any of them. */
  decades: string[];
  /** A custom release-year range (applies together with `decades`). */
  yearFrom: number | null;
  yearTo: number | null;
  /** Minimum TMDB review score, 0-10. */
  ratingMin: number | null;
  /** Maximum TMDB review score, for the films voters disliked. Films nobody has voted on never match. */
  ratingMax: number | null;
  /** Minimum number of TMDB votes (a proxy for popularity / notability). */
  votesMin: number | null;
  /** Maximum number of TMDB votes, for lesser-known films. */
  votesMax: number | null;
  /** ISO 639-1 original languages: in any of them. */
  languages: string[];
  /** ISO 3166-1 countries of origin, e.g. "JP": made in any of them. */
  countries: string[];
  /** TMDB keyword ids: themes, movements, styles (e.g. neo-noir). */
  keywords: number[];
  keywordMode: GenreMode;
  /** TMDB company ids: studios and production companies (any of them). */
  companies: number[];
  /** People who made the film; every one must match (in the given role). */
  people: PersonFilter[];
  /** Lengths: in any of these buckets. */
  runtimes: RuntimeBucket[];
  /** US age ratings (certifications), e.g. "PG-13": rated any of them. */
  certifications: string[];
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

/** Length buckets, shortest first. */
export const RUNTIME_OPTIONS: { key: RuntimeBucket; label: string; min?: number; max?: number }[] = [
  { key: "short", label: "Under 90 min", max: 89 },
  { key: "medium", label: "90–150 min", min: 90, max: 150 },
  { key: "long", label: "Over 150 min", min: 151 },
];

/** US age ratings, mildest first. */
export const CERTIFICATIONS = ["G", "PG", "PG-13", "R", "NC-17"] as const;

/** Era chips, oldest first: the silent era (everything before 1930), then decades. */
export const DECADE_OPTIONS: { key: string; label: string; from: number | null; to: number }[] = [
  { key: "silent", label: "Silent era", from: null, to: 1929 },
  ...[1930, 1940, 1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020].map((d) => ({ key: `${d}s`, label: `${d}s`, from: d, to: d + 9 })),
];

export const RATING_OPTIONS = [null, 5, 6, 7, 8] as const;
/** The other end of the score: films voters disliked. */
export const RATING_MAX_OPTIONS = [null, 6, 5, 4] as const;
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
export const FILTER_LIMITS = {
  genres: 10,
  excludeGenres: 10,
  keywords: 5,
  companies: 5,
  people: 3,
  providers: 20,
  languages: 10,
  countries: 10,
} as const;

export const DEFAULT_FILTERS: MovieFilters = Object.freeze({
  genres: [],
  genreMode: "any",
  excludeGenres: [],
  decades: [],
  yearFrom: null,
  yearTo: null,
  ratingMin: null,
  ratingMax: null,
  votesMin: null,
  votesMax: null,
  languages: [],
  countries: [],
  keywords: [],
  keywordMode: "any",
  companies: [],
  people: [],
  runtimes: [],
  certifications: [],
  providers: [],
  watchRegion: null,
  sort: "relevance",
}) as MovieFilters;

export function defaultFilters(): MovieFilters {
  return {
    ...DEFAULT_FILTERS,
    genres: [],
    excludeGenres: [],
    decades: [],
    languages: [],
    countries: [],
    keywords: [],
    companies: [],
    people: [],
    runtimes: [],
    certifications: [],
    providers: [],
  };
}

/** Every URL parameter the filters use (for clearing them from a URL). */
export const FILTER_PARAM_NAMES = [
  "genres",
  "genreMode",
  "exclude",
  "decades",
  "yearFrom",
  "yearTo",
  "ratingMin",
  "ratingMax",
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
const RUNTIME_KEYS = RUNTIME_OPTIONS.map((o) => o.key);
const DECADE_KEYS = DECADE_OPTIONS.map((o) => o.key);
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

/** Comma (or pipe) separated 2-letter codes, de-duplicated and sorted. */
function parseCodes(raw: string, name: string, kind: string, max: number, upperCase = false): string[] {
  const codes = raw.split(/[,|]/).filter(Boolean);
  if (codes.some((code) => !(upperCase ? /^[A-Za-z]{2}$/ : /^[a-z]{2}$/).test(code))) {
    throw new FilterValidationError(`"${name}" must be 2-letter ${kind} codes.`);
  }
  const unique = Array.from(new Set(codes.map((code) => (upperCase ? code.toUpperCase() : code)))).sort();
  if (unique.length > max) throw new FilterValidationError(`Select at most ${max} for "${name}".`);
  return unique;
}

/** Comma (or pipe) separated choices from a fixed list, de-duplicated, in the list's order. */
function parseChoices<T extends string>(raw: string, name: string, choices: readonly T[], ignore: string[] = []): T[] {
  const picked = raw.split(/[,|]/).filter((part) => part && !ignore.includes(part));
  if (picked.some((part) => !(choices as readonly string[]).includes(part))) {
    throw new FilterValidationError(`"${name}" must be among ${choices.join(", ")}.`);
  }
  return choices.filter((choice) => picked.includes(choice));
}

/** `values` in the order of `order` (for stable URLs). */
function inOrder<T>(order: readonly T[], values: readonly T[]): T[] {
  return order.filter((value) => values.includes(value));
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
    const raw = read(source, "decades");
    if (!raw) return;
    filters.decades = parseChoices(raw, "decades", DECADE_KEYS);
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
    const raw = read(source, "ratingMax");
    if (!raw) return;
    const rating = parseNumber(raw, "ratingMax");
    if (rating <= 0 || rating > 10) throw new FilterValidationError('"ratingMax" must be more than 0 and at most 10.');
    filters.ratingMax = rating === 10 ? null : rating;
  });
  attempt(() => {
    if (filters.ratingMin !== null && filters.ratingMax !== null && filters.ratingMin > filters.ratingMax) {
      throw new FilterValidationError('"ratingMin" cannot be more than "ratingMax".');
    }
  });
  if (!strict && filters.ratingMin !== null && filters.ratingMax !== null && filters.ratingMin > filters.ratingMax) {
    filters.ratingMax = null;
  }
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
    filters.languages = parseCodes(raw, "language", "ISO 639-1 language", FILTER_LIMITS.languages);
  });
  attempt(() => {
    const raw = read(source, "country");
    if (!raw) return;
    filters.countries = parseCodes(raw, "country", "ISO 3166-1 country", FILTER_LIMITS.countries, true);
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
    // "any" is what older links used for no length filter. Every length is no filter too.
    const runtimes = parseChoices(raw, "runtime", RUNTIME_KEYS, ["any"]);
    filters.runtimes = runtimes.length === RUNTIME_KEYS.length ? [] : runtimes;
  });
  attempt(() => {
    const raw = read(source, "certification");
    if (!raw) return;
    filters.certifications = parseChoices(raw, "certification", CERTIFICATIONS);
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
  if (filters.decades.length) params.decades = inOrder(DECADE_KEYS, filters.decades).join(",");
  if (filters.yearFrom !== null) params.yearFrom = String(filters.yearFrom);
  if (filters.yearTo !== null) params.yearTo = String(filters.yearTo);
  if (filters.ratingMin !== null) params.ratingMin = String(filters.ratingMin);
  if (filters.ratingMax !== null) params.ratingMax = String(filters.ratingMax);
  if (filters.votesMin !== null) params.votesMin = String(filters.votesMin);
  if (filters.votesMax !== null) params.votesMax = String(filters.votesMax);
  if (filters.languages.length) params.language = [...filters.languages].sort().join(",");
  if (filters.countries.length) params.country = [...filters.countries].sort().join(",");
  if (filters.keywords.length) params.keywords = [...filters.keywords].sort((a, b) => a - b).join(",");
  if (filters.keywords.length > 1 && filters.keywordMode !== "any") params.keywordMode = filters.keywordMode;
  if (filters.companies.length) params.companies = [...filters.companies].sort((a, b) => a - b).join(",");
  if (filters.people.length) params.people = filters.people.map((p) => `${p.id}-${p.role}`).join(",");
  if (filters.runtimes.length) params.runtime = inOrder(RUNTIME_KEYS, filters.runtimes).join(",");
  if (filters.certifications.length) params.certification = inOrder<string>(CERTIFICATIONS, filters.certifications).join(",");
  if (filters.providers.length) {
    params.providers = [...filters.providers].sort((a, b) => a - b).join(",");
    if (filters.watchRegion) params.watchRegion = filters.watchRegion;
  }
  if (filters.sort !== DEFAULT_FILTERS.sort) params.sort = filters.sort;
  return params;
}

/**
 * The same filters with each list filter in its URL order (and all three
 * lengths meaning any length), so the page reads the same before and after a
 * reload: "Made in Japan or South Korea" whichever chip was picked first.
 */
export function normalizeFilters(filters: MovieFilters): MovieFilters {
  return {
    ...filters,
    decades: inOrder(DECADE_KEYS, filters.decades),
    languages: [...filters.languages].sort(),
    countries: [...filters.countries].sort(),
    runtimes: filters.runtimes.length === RUNTIME_KEYS.length ? [] : inOrder(RUNTIME_KEYS, filters.runtimes),
    certifications: inOrder<string>(CERTIFICATIONS, filters.certifications),
  };
}

/** Number of user-set filter criteria (sort excluded). */
export function countActiveFilters(filters: MovieFilters): number {
  let count = 0;
  if (filters.genres.length) count++;
  if (filters.excludeGenres.length) count++;
  if (filters.decades.length || filters.yearFrom !== null || filters.yearTo !== null) count++;
  if (filters.ratingMin !== null) count++;
  if (filters.ratingMax !== null) count++;
  if (filters.votesMin !== null) count++;
  if (filters.votesMax !== null) count++;
  if (filters.languages.length) count++;
  if (filters.countries.length) count++;
  if (filters.keywords.length) count++;
  if (filters.companies.length) count++;
  count += filters.people.length;
  if (filters.runtimes.length) count++;
  if (filters.certifications.length) count++;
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

export type DiscoverQuery = Record<string, string | number | boolean>;

/** Consecutive runs of the selected options, in option order. */
function runsOf<T>(options: readonly T[], selected: (option: T) => boolean): T[][] {
  const runs: T[][] = [];
  let run: T[] = [];
  for (const option of options) {
    if (selected(option)) {
      run.push(option);
    } else if (run.length) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length) runs.push(run);
  return runs;
}

export interface YearRange {
  from: number | null;
  to: number | null;
}

/**
 * Release years a film may fall in: each run of adjacent decades is one
 * range, narrowed to the custom from/to years. Empty when they don't
 * overlap; one open range when no years are set.
 */
export function yearRanges(filters: Pick<MovieFilters, "decades" | "yearFrom" | "yearTo">): YearRange[] {
  const custom = { from: filters.yearFrom, to: filters.yearTo };
  if (!filters.decades.length) return [custom];
  const ranges: YearRange[] = [];
  for (const run of runsOf(DECADE_OPTIONS, (o) => filters.decades.includes(o.key))) {
    const starts = [run[0].from, custom.from].filter((y): y is number => y !== null);
    const ends = [run[run.length - 1].to, custom.to].filter((y): y is number => y !== null);
    const range = { from: starts.length ? Math.max(...starts) : null, to: ends.length ? Math.min(...ends) : null };
    if (range.from === null || range.to === null || range.from <= range.to) ranges.push(range);
  }
  return ranges;
}

/** Whether a release year passes the decades and from/to years. Unknown years never match a year filter. */
export function matchesYears(year: number | null, filters: Pick<MovieFilters, "decades" | "yearFrom" | "yearTo">): boolean {
  if (!filters.decades.length && filters.yearFrom === null && filters.yearTo === null) return true;
  if (year === null) return false;
  return yearRanges(filters).some((r) => (r.from === null || year >= r.from) && (r.to === null || year <= r.to));
}

/** Whether a runtime (minutes) is in one of the selected length buckets. */
export function matchesRuntimes(runtime: number | null, runtimes: readonly RuntimeBucket[]): boolean {
  if (!runtimes.length) return true;
  if (runtime === null) return false;
  return RUNTIME_OPTIONS.some((o) => runtimes.includes(o.key) && (o.min === undefined || runtime >= o.min) && (o.max === undefined || runtime <= o.max));
}

/**
 * Most TMDB queries one discover request may combine. TMDB takes one value
 * per request for some filters (see toTmdbDiscoverQueries).
 */
export const MAX_DISCOVER_QUERIES = 24;

/** Why browsing can't combine these filters, or null when it can. Filmographies (people filters) have no limit. */
export function discoverLimitMessage(filters: MovieFilters): string | null {
  if (filters.people.length || toTmdbDiscoverQueries(filters).length <= MAX_DISCOVER_QUERIES) return null;
  return "That combination is too broad to search at once. Choose fewer countries, age ratings, or separate decades or lengths.";
}

/**
 * Translate filters into TMDB /discover/movie queries (without `page`).
 *
 * TMDB matches any of several original languages, genres, themes, studios
 * or services in one query, but takes a single release-date range, a single
 * runtime range, a single age rating and a single country. A choice of
 * several of those becomes one query per separate range or value (adjacent
 * decades or lengths share a range), and the films found by any of the
 * queries are the results. Empty when the decades and the from/to years
 * can't overlap.
 *
 * Adds sensible vote-count floors so "highest rated" / "oldest" are not
 * dominated by entries with a single vote.
 */
export function toTmdbDiscoverQueries(filters: MovieFilters): DiscoverQuery[] {
  const params: DiscoverQuery = {
    include_adult: false,
    include_video: false,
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
  if (filters.ratingMin !== null) params["vote_average.gte"] = filters.ratingMin;
  if (filters.ratingMax !== null) params["vote_average.lte"] = filters.ratingMax;

  // Automatic floors keep near-unrated entries out of score / date / title
  // orderings (and out of a maximum score, which every unrated film would
  // pass). With a "lesser-known" cap they stay well below it, and an
  // explicit minimum inside a range is used as is.
  let votesFloor = 0;
  if (filters.sort === "rating") votesFloor = Math.max(votesFloor, 200);
  if (filters.sort === "oldest" || filters.sort === "title") votesFloor = Math.max(votesFloor, 10);
  if (filters.ratingMin !== null || filters.ratingMax !== null) votesFloor = Math.max(votesFloor, 25);
  if (filters.votesMax !== null) votesFloor = Math.min(votesFloor, Math.floor(filters.votesMax / 2));
  if (filters.votesMin !== null) votesFloor = filters.votesMax !== null ? filters.votesMin : Math.max(votesFloor, filters.votesMin);
  if (votesFloor > 0) params["vote_count.gte"] = votesFloor;
  if (filters.votesMax !== null) params["vote_count.lte"] = filters.votesMax;

  if (filters.languages.length) params.with_original_language = [...filters.languages].sort().join("|");
  if (filters.keywords.length) params.with_keywords = filters.keywords.join(filters.keywordMode === "all" ? "," : "|");
  if (filters.companies.length) params.with_companies = filters.companies.join("|");
  if (filters.providers.length) {
    params.with_watch_providers = filters.providers.join("|");
    params.watch_region = filters.watchRegion ?? DEFAULT_WATCH_REGION;
    params.with_watch_monetization_types = STREAMING_MONETIZATION;
  }

  // One entry per separate range or value; [{}] = no such filter.
  const today = isoToday();
  const years = yearRanges(filters).map(({ from, to }) => {
    const range: DiscoverQuery = {};
    // Undated entries have no place in a date order: "Oldest" starts at the
    // first films ever made, and "Newest" ends today.
    const gte = from ?? (filters.sort === "oldest" ? MIN_YEAR : null);
    if (gte !== null) range["primary_release_date.gte"] = `${gte}-01-01`;
    let lte = to !== null ? `${to}-12-31` : null;
    if (filters.sort === "newest" && (!lte || lte > today)) lte = today;
    if (lte) range["primary_release_date.lte"] = lte;
    return range;
  });
  const runtimes = filters.runtimes.length
    ? runsOf(RUNTIME_OPTIONS, (o) => filters.runtimes.includes(o.key)).map((run) => {
        const range: DiscoverQuery = {};
        if (run[0].min !== undefined) range["with_runtime.gte"] = run[0].min;
        if (run[run.length - 1].max !== undefined) range["with_runtime.lte"] = run[run.length - 1].max!;
        return range;
      })
    : [{}];
  const ratings = filters.certifications.length
    ? inOrder<string>(CERTIFICATIONS, filters.certifications).map((certification) => ({ certification_country: "US", certification }))
    : [{}];
  const countries = filters.countries.length ? [...filters.countries].sort().map((country) => ({ with_origin_country: country })) : [{}];

  let queries: DiscoverQuery[] = [params];
  for (const choices of [years, runtimes, ratings, countries]) {
    queries = queries.flatMap((query) => choices.map((choice) => ({ ...query, ...choice })));
  }
  return queries;
}

/**
 * TMDB's search endpoint cannot filter or sort, so when a text query is
 * combined with filters or a non-default sort the server scans the top
 * search results and filters/sorts them itself.
 */
export function searchNeedsAggregation(filters: MovieFilters): boolean {
  return (
    filters.genres.length > 0 ||
    filters.decades.length > 0 ||
    filters.yearFrom !== null ||
    filters.yearTo !== null ||
    filters.ratingMin !== null ||
    filters.ratingMax !== null ||
    filters.votesMin !== null ||
    filters.languages.length > 0 ||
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
    filters.runtimes.length > 0 ||
    filters.certifications.length > 0 ||
    filters.keywords.length > 0 ||
    filters.companies.length > 0 ||
    filters.countries.length > 0
  );
}

/** The parts of a film that the summary-level filters look at. */
export interface FilterableSummary {
  genreIds: number[];
  year: number | null;
  voteAverage: number;
  voteCount: number;
  originalLanguage: string | null;
}

/** Whether a film passes the filters its summary answers: genres, years, rating, votes and original language. */
export function matchesSummary(m: FilterableSummary, filters: MovieFilters): boolean {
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
  if (!matchesRuntimes(facts.runtime, filters.runtimes)) return false;
  if (filters.certifications.length && (facts.certification === null || !filters.certifications.includes(facts.certification))) return false;
  if (filters.keywords.length) {
    const ids = facts.keywordIds ?? [];
    const hits = filters.keywords.filter((k) => ids.includes(k)).length;
    if (filters.keywordMode === "all" ? hits < filters.keywords.length : hits === 0) return false;
  }
  if (filters.companies.length && !filters.companies.some((c) => (facts.companyIds ?? []).includes(c))) return false;
  if (filters.countries.length && !(facts.countries ?? []).some((c) => filters.countries.includes(c))) return false;
  return true;
}

/** Display text for a person filter, e.g. "Directed by Agnès Varda". */
export function personFilterLabel(person: PersonFilter, name: string | undefined): string {
  const role = PERSON_ROLES.find((r) => r.key === person.role) ?? PERSON_ROLES[PERSON_ROLES.length - 1];
  return `${role.credit} ${name ?? `person #${person.id}`}`;
}
