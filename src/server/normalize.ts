/**
 * Map raw TMDB payloads into the app's normalized movie types.
 * Every field is defensively validated: TMDB frequently omits values
 * (missing posters, empty release dates, null runtimes, etc.).
 */
import type {
  CastMember,
  CompanyResult,
  CrewCredit,
  Country,
  FilmFacts,
  Genre,
  KeywordResult,
  Language,
  MovieDetails,
  MovieFacts,
  MovieSummary,
  PersonResult,
  Trailer,
  WatchAvailability,
  WatchProvider,
  WatchRegion,
} from "@/src/types/movies";

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
const num = (value: unknown, fallback = 0): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;
const positiveInt = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
const imagePath = (value: unknown): string | null =>
  typeof value === "string" && /^\/[\w\-.]+\.(jpe?g|png|webp|svg)$/i.test(value) ? value : null;
const round1 = (value: number) => Math.round(value * 10) / 10;

function releaseDate(value: unknown): string | null {
  const date = str(value);
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

export function toMovieSummary(raw: unknown): MovieSummary | null {
  if (!isObject(raw)) return null;
  if (raw.adult === true) return null;
  const id = positiveInt(raw.id);
  const title = str(raw.title) ?? str(raw.original_title);
  if (!id || !title) return null;
  const date = releaseDate(raw.release_date);
  const genreIds = Array.isArray(raw.genre_ids)
    ? raw.genre_ids.filter((g): g is number => typeof g === "number" && Number.isInteger(g))
    : Array.isArray(raw.genres)
      ? raw.genres.map((g) => (isObject(g) ? positiveInt(g.id) : null)).filter((g): g is number => g !== null)
      : [];
  const originalTitle = str(raw.original_title);
  return {
    id,
    title,
    originalTitle: originalTitle && originalTitle !== title ? originalTitle : null,
    overview: str(raw.overview) ?? "",
    posterPath: imagePath(raw.poster_path),
    backdropPath: imagePath(raw.backdrop_path),
    releaseDate: date,
    year: date ? Number(date.slice(0, 4)) : null,
    genreIds,
    voteAverage: round1(Math.min(10, Math.max(0, num(raw.vote_average)))),
    voteCount: Math.max(0, Math.round(num(raw.vote_count))),
    popularity: Math.max(0, round1(num(raw.popularity))),
    originalLanguage: str(raw.original_language),
  };
}

export function toMovieSummaries(rawList: unknown): MovieSummary[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<number>();
  const out: MovieSummary[] = [];
  for (const raw of rawList) {
    const movie = toMovieSummary(raw);
    if (!movie || seen.has(movie.id)) continue;
    seen.add(movie.id);
    out.push(movie);
  }
  return out;
}

export function toGenres(raw: unknown): Genre[] {
  const list = isObject(raw) && Array.isArray(raw.genres) ? raw.genres : [];
  return list
    .map((g) => (isObject(g) && positiveInt(g.id) && str(g.name) ? { id: g.id as number, name: str(g.name)! } : null))
    .filter((g): g is Genre => g !== null);
}

/** Languages most people filter by, shown first. */
export const POPULAR_LANGUAGE_CODES = [
  "en", "es", "fr", "de", "it", "ja", "ko", "zh", "cn", "hi", "pt", "ru", "sv", "da", "no", "nl", "pl", "tr", "ar", "fa", "th", "id", "ta", "te", "ml", "he",
];

export function toLanguages(raw: unknown): Language[] {
  if (!Array.isArray(raw)) return [];
  const langs = raw
    .map((l) =>
      isObject(l) && typeof l.iso_639_1 === "string" && /^[a-z]{2}$/.test(l.iso_639_1) && l.iso_639_1 !== "xx"
        ? { code: l.iso_639_1, name: str(l.english_name) ?? str(l.name) ?? l.iso_639_1 }
        : null,
    )
    .filter((l): l is Language => l !== null);
  return sortLanguages(langs);
}

export function sortLanguages(langs: Language[]): Language[] {
  const rank = (code: string) => {
    const index = POPULAR_LANGUAGE_CODES.indexOf(code);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return [...langs].sort((a, b) => rank(a.code) - rank(b.code) || a.name.localeCompare(b.name));
}

function names(list: unknown, filter: (item: Raw) => boolean, max: number): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const item of list) {
    if (!isObject(item) || !filter(item)) continue;
    const name = str(item.name);
    if (name && !out.includes(name)) out.push(name);
    if (out.length >= max) break;
  }
  return out;
}

function pickTrailer(videos: unknown): Trailer | null {
  const results = isObject(videos) && Array.isArray(videos.results) ? videos.results.filter(isObject) : [];
  const playable = results.filter(
    (v) => (v.site === "YouTube" || v.site === "Vimeo") && typeof v.key === "string" && /^[\w-]{5,32}$/.test(v.key),
  );
  const score = (v: Raw) => (v.type === "Trailer" ? 2 : v.type === "Teaser" ? 1 : 0) + (v.official === true ? 0.5 : 0);
  const best = playable.sort((a, b) => score(b) - score(a))[0];
  if (!best || score(best) < 1) return null;
  return { key: best.key as string, site: best.site as Trailer["site"], name: str(best.name) ?? "Trailer" };
}

function usCertification(releaseDates: unknown): string | null {
  const results = isObject(releaseDates) && Array.isArray(releaseDates.results) ? releaseDates.results : [];
  const us = results.find((r) => isObject(r) && r.iso_3166_1 === "US");
  if (!isObject(us) || !Array.isArray(us.release_dates)) return null;
  const dated = us.release_dates.filter(isObject);
  const preferred = [...dated].sort((a, b) => (a.type === 3 ? -1 : 0) - (b.type === 3 ? -1 : 0));
  for (const entry of preferred) {
    const cert = str(entry.certification);
    if (cert) return cert;
  }
  return null;
}

const ids = (list: unknown): number[] =>
  Array.isArray(list) ? Array.from(new Set(list.map((item) => (isObject(item) ? positiveInt(item.id) : null)).filter((id): id is number => id !== null))) : [];
const countryCode = (value: unknown): string | null => (typeof value === "string" && /^[A-Z]{2}$/.test(value) ? value : null);

/**
 * Filterable facts from a /movie/{id}?append_to_response=release_dates,keywords
 * payload: runtime, US age rating, theme keywords, studios, countries of origin.
 */
export function toMovieFacts(raw: unknown): MovieFacts {
  if (!isObject(raw)) return { runtime: null, certification: null, keywordIds: [], companyIds: [], countries: [] };
  const origin = Array.isArray(raw.origin_country) ? raw.origin_country.map(countryCode) : [];
  const produced = Array.isArray(raw.production_countries) ? raw.production_countries.map((c) => (isObject(c) ? countryCode(c.iso_3166_1) : null)) : [];
  return {
    runtime: positiveInt(raw.runtime),
    certification: usCertification(raw.release_dates),
    keywordIds: ids(isObject(raw.keywords) ? raw.keywords.keywords : null),
    companyIds: ids(raw.production_companies),
    countries: Array.from(new Set([...origin, ...produced].filter((c): c is string => c !== null))),
  };
}

/**
 * A film's summary and filterable facts from one
 * /movie/{id}?append_to_response=release_dates,keywords payload; null when
 * it isn't a film that can be listed (no id or title, or an adult title).
 */
export function toFilmFacts(raw: unknown): FilmFacts | null {
  const summary = toMovieSummary(raw);
  if (!summary) return null;
  const { id, title, posterPath, releaseDate, year, genreIds, voteAverage, voteCount, popularity, originalLanguage } = summary;
  return { id, title, posterPath, releaseDate, year, genreIds, voteAverage, voteCount, popularity, originalLanguage, ...toMovieFacts(raw) };
}

/** /search/person results, most relevant first. */
export function toPeopleResults(raw: unknown, max = 8): PersonResult[] {
  const results = isObject(raw) && Array.isArray(raw.results) ? raw.results.filter(isObject) : [];
  const out: PersonResult[] = [];
  for (const person of results) {
    const id = positiveInt(person.id);
    const name = str(person.name);
    if (!id || !name || person.adult === true) continue;
    const knownFor = Array.isArray(person.known_for)
      ? person.known_for
          .filter(isObject)
          .map((m) => str(m.title) ?? str(m.name))
          .filter((t): t is string => t !== null)
          .slice(0, 3)
      : [];
    out.push({ id, name, department: str(person.known_for_department), profilePath: imagePath(person.profile_path), knownFor });
    if (out.length >= max) break;
  }
  return out;
}

/** /search/keyword results; exact name matches first. */
export function toKeywordResults(raw: unknown, query = "", max = 10): KeywordResult[] {
  const results = isObject(raw) && Array.isArray(raw.results) ? raw.results.filter(isObject) : [];
  const q = query.trim().toLowerCase();
  const out: KeywordResult[] = [];
  for (const item of results) {
    const id = positiveInt(item.id);
    const name = str(item.name);
    if (id && name && !out.some((k) => k.id === id)) out.push({ id, name });
  }
  return out.sort((a, b) => Number(b.name.toLowerCase() === q) - Number(a.name.toLowerCase() === q)).slice(0, max);
}

/** /search/company results; exact name matches first. */
export function toCompanyResults(raw: unknown, query = "", max = 8): CompanyResult[] {
  const results = isObject(raw) && Array.isArray(raw.results) ? raw.results.filter(isObject) : [];
  const q = query.trim().toLowerCase();
  const out: CompanyResult[] = [];
  for (const item of results) {
    const id = positiveInt(item.id);
    const name = str(item.name);
    if (id && name && !out.some((c) => c.id === id)) out.push({ id, name, country: countryCode(item.origin_country), logoPath: imagePath(item.logo_path) });
  }
  return out.sort((a, b) => Number(b.name.toLowerCase() === q) - Number(a.name.toLowerCase() === q)).slice(0, max);
}

/** /configuration/countries, sorted by name. */
export function toCountries(raw: unknown): Country[] {
  if (!Array.isArray(raw)) return [];
  const out: Country[] = [];
  for (const item of raw) {
    if (!isObject(item)) continue;
    const code = countryCode(item.iso_3166_1);
    const name = str(item.english_name) ?? str(item.native_name);
    if (code && name) out.push({ code, name });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** A TMDB watch provider; `region` picks its display priority there when the payload has per-region priorities. */
function toWatchProvider(raw: unknown, region?: string): WatchProvider | null {
  if (!isObject(raw)) return null;
  const id = positiveInt(raw.provider_id);
  const name = str(raw.provider_name);
  if (!id || !name) return null;
  const regional = region && isObject(raw.display_priorities) ? raw.display_priorities[region] : undefined;
  const priority = typeof regional === "number" && Number.isFinite(regional) ? regional : num(raw.display_priority, 999);
  return { id, name, logoPath: imagePath(raw.logo_path), priority };
}

/** Providers de-duplicated by id (keeping the most prominent entry), most prominent first. */
function providerList(rawList: unknown[], region?: string): WatchProvider[] {
  const byId = new Map<number, WatchProvider>();
  for (const raw of rawList) {
    const provider = toWatchProvider(raw, region);
    if (!provider) continue;
    const existing = byId.get(provider.id);
    if (!existing || provider.priority < existing.priority) byId.set(provider.id, provider);
  }
  return [...byId.values()].sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
}

const watchLink = (value: unknown): string | null =>
  typeof value === "string" && /^https:\/\/(www\.)?themoviedb\.org\/[^\s]*$/.test(value) ? value : null;

/**
 * Offers for one country from a /movie/{id}/watch/providers payload (or the
 * `watch/providers` part of a details payload). Free and ad-supported offers
 * are merged into `free`.
 */
export function toWatchAvailability(raw: unknown, region: string): WatchAvailability {
  const results = isObject(raw) && isObject(raw.results) ? raw.results : {};
  const entry = Object.prototype.hasOwnProperty.call(results, region) && isObject(results[region]) ? (results[region] as Raw) : {};
  const offers = (...kinds: string[]) => providerList(kinds.flatMap((kind) => (Array.isArray(entry[kind]) ? (entry[kind] as unknown[]) : [])));
  return {
    region,
    link: watchLink(entry.link),
    stream: offers("flatrate"),
    free: offers("free", "ads"),
    rent: offers("rent"),
    buy: offers("buy"),
  };
}

/** /watch/providers/movie?watch_region=XX: the services available in a country, most prominent first. */
export function toWatchProviders(raw: unknown, region: string): WatchProvider[] {
  return providerList(isObject(raw) && Array.isArray(raw.results) ? raw.results : [], region);
}

/** /watch/providers/regions, sorted by name. */
export function toWatchRegions(raw: unknown): WatchRegion[] {
  return toCountries(isObject(raw) && Array.isArray(raw.results) ? raw.results : []);
}

/** A person's or keyword's display name from /person/{id}, /keyword/{id}, /company/{id}. */
export function toNamed(raw: unknown): { name: string; department: string | null } | null {
  if (!isObject(raw)) return null;
  const name = str(raw.name);
  return name ? { name, department: str(raw.known_for_department) } : null;
}

/** /person/{id}/movie_credits entries with what the person did on each film. */
export function toPersonCredits(raw: unknown): { movie: MovieSummary; kind: "cast" | "crew"; job: string | null; department: string | null }[] {
  if (!isObject(raw)) return [];
  const out: { movie: MovieSummary; kind: "cast" | "crew"; job: string | null; department: string | null }[] = [];
  for (const kind of ["cast", "crew"] as const) {
    const list = Array.isArray(raw[kind]) ? (raw[kind] as unknown[]) : [];
    for (const entry of list) {
      const movie = toMovieSummary(entry);
      if (!movie || !isObject(entry)) continue;
      out.push({ movie, kind, job: str(entry.job), department: str(entry.department) });
    }
  }
  return out;
}

const CREW_ROLES: { role: CrewCredit["role"]; matches: (c: Raw) => boolean }[] = [
  { role: "director", matches: (c) => c.job === "Director" },
  { role: "writer", matches: (c) => c.department === "Writing" },
  { role: "cinematography", matches: (c) => c.job === "Director of Photography" },
  { role: "composer", matches: (c) => c.job === "Original Music Composer" || c.job === "Music" },
  { role: "editor", matches: (c) => c.job === "Editor" },
];

/** Directors, writers, cinematographers, composers and editors (up to 3 each). */
function keyCrew(crew: unknown): CrewCredit[] {
  const list = Array.isArray(crew) ? crew.filter(isObject) : [];
  const out: CrewCredit[] = [];
  for (const { role, matches } of CREW_ROLES) {
    let count = 0;
    for (const c of list) {
      const id = positiveInt(c.id);
      const name = str(c.name);
      if (!id || !name || !matches(c) || out.some((o) => o.id === id && o.role === role)) continue;
      out.push({ id, name, role });
      if (++count >= 3) break;
    }
  }
  return out;
}

export function toMovieDetails(raw: unknown): MovieDetails | null {
  const summary = toMovieSummary(raw);
  if (!summary || !isObject(raw)) return null;
  const credits = isObject(raw.credits) ? raw.credits : {};
  const cast: CastMember[] = (Array.isArray(credits.cast) ? credits.cast : [])
    .filter(isObject)
    .map((c) => ({
      id: positiveInt(c.id) ?? 0,
      name: str(c.name) ?? "",
      character: str(c.character),
      profilePath: imagePath(c.profile_path),
      order: num(c.order, 999),
    }))
    .filter((c) => c.id > 0 && c.name)
    .sort((a, b) => a.order - b.order)
    .slice(0, 12)
    .map(({ order: _order, ...rest }) => rest);
  const genres = (Array.isArray(raw.genres) ? raw.genres : [])
    .map((g) => (isObject(g) && positiveInt(g.id) && str(g.name) ? { id: g.id as number, name: str(g.name)! } : null))
    .filter((g): g is Genre => g !== null);
  const recommendations = toMovieSummaries(isObject(raw.recommendations) ? raw.recommendations.results : []).slice(0, 12);
  const budget = num(raw.budget);
  const revenue = num(raw.revenue);
  const runtime = positiveInt(raw.runtime);
  const imdbId = str(raw.imdb_id);
  const homepage = str(raw.homepage);
  return {
    ...summary,
    genreIds: summary.genreIds.length ? summary.genreIds : genres.map((g) => g.id),
    tagline: str(raw.tagline),
    runtime,
    genres,
    status: str(raw.status),
    budget: budget > 0 ? budget : null,
    revenue: revenue > 0 ? revenue : null,
    homepage: homepage && /^https?:\/\//.test(homepage) ? homepage : null,
    imdbId: imdbId && /^tt\d+$/.test(imdbId) ? imdbId : null,
    spokenLanguages: names(
      Array.isArray(raw.spoken_languages)
        ? raw.spoken_languages.map((l) => (isObject(l) ? { name: l.english_name ?? l.name } : l))
        : [],
      () => true,
      6,
    ),
    productionCountries: names(raw.production_countries, () => true, 6),
    directors: names(credits.crew, (c) => c.job === "Director", 3),
    writers: names(credits.crew, (c) => c.department === "Writing", 3),
    crew: keyCrew(credits.crew),
    cast,
    keywords: (isObject(raw.keywords) && Array.isArray(raw.keywords.keywords) ? raw.keywords.keywords : [])
      .filter(isObject)
      .map((k) => ({ id: positiveInt(k.id) ?? 0, name: str(k.name) ?? "" }))
      .filter((k) => k.id > 0 && k.name)
      .slice(0, 12),
    companies: (Array.isArray(raw.production_companies) ? raw.production_companies : [])
      .filter(isObject)
      .map((c) => ({ id: positiveInt(c.id) ?? 0, name: str(c.name) ?? "" }))
      .filter((c) => c.id > 0 && c.name)
      .slice(0, 4),
    originCountries: toMovieFacts(raw).countries,
    trailer: pickTrailer(raw.videos),
    certification: usCertification(raw.release_dates),
    recommendations: recommendations.filter((m) => m.id !== summary.id),
  };
}
