import type { PersonRole } from "@/src/lib/filters";

/**
 * Normalized movie shapes returned by the eyelevel API (/api/*).
 * The server maps raw TMDB payloads into these types so the client never has
 * to deal with missing or inconsistent upstream fields.
 */
export interface MovieSummary {
  id: number;
  title: string;
  originalTitle: string | null;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  releaseDate: string | null;
  year: number | null;
  genreIds: number[];
  voteAverage: number;
  voteCount: number;
  popularity: number;
  originalLanguage: string | null;
}

/** A film from an IMDb or Letterboxd export, as found in the movie database. */
export type MatchedFilm = Pick<MovieSummary, "id" | "title" | "posterPath" | "releaseDate" | "year" | "genreIds" | "voteAverage" | "originalLanguage">;

export interface Genre {
  id: number;
  name: string;
}

export interface Language {
  code: string;
  name: string;
}

export interface CastMember {
  id: number;
  name: string;
  character: string | null;
  profilePath: string | null;
}

export interface CrewCredit {
  id: number;
  name: string;
  role: Exclude<PersonRole, "any" | "cast">;
}

export interface Trailer {
  key: string;
  site: "YouTube" | "Vimeo";
  name: string;
}

/** One YouTube trailer the server found for a film, best first in a TrailerList. */
export interface TrailerCandidate {
  key: string;
  name: string;
  type: "Trailer" | "Teaser" | "Clip";
  official: boolean;
  language: string | null;
  publishedAt: string | null;
  source: "tmdb" | "youtube";
}

export interface TrailerList {
  trailers: TrailerCandidate[];
}

export interface MovieDetails extends MovieSummary {
  tagline: string | null;
  runtime: number | null;
  genres: Genre[];
  status: string | null;
  budget: number | null;
  revenue: number | null;
  homepage: string | null;
  imdbId: string | null;
  spokenLanguages: string[];
  productionCountries: string[];
  directors: string[];
  writers: string[];
  /** Key crew with ids, for linking to their filmographies. */
  crew: CrewCredit[];
  cast: CastMember[];
  /** Themes (TMDB keywords). */
  keywords: { id: number; name: string }[];
  /** Production companies / studios. */
  companies: { id: number; name: string }[];
  /** ISO 3166-1 codes of the countries of origin. */
  originCountries: string[];
  trailer: Trailer | null;
  certification: string | null;
  recommendations: MovieSummary[];
}

/**
 * Per-movie details that search results and filmographies lack, used to
 * filter them: runtime (minutes), US age rating, theme keywords, studios and
 * countries of origin.
 */
export interface MovieFacts {
  runtime: number | null;
  certification: string | null;
  keywordIds: number[];
  companyIds: number[];
  countries: string[];
}

/**
 * A film's summary and filterable facts together, as served by
 * /api/movies/facts. Lists of films kept elsewhere (friends' watchlists) carry
 * only titles and years, so this lets them be filtered and sorted like Discover.
 */
export interface FilmFacts extends MovieFacts {
  id: number;
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  year: number | null;
  /** Every genre (watchlists shared by friends keep only the first few). */
  genreIds: number[];
  voteAverage: number;
  voteCount: number;
  popularity: number;
  originalLanguage: string | null;
}

/** A film suggested from several seed films, with the seeds that suggested it, strongest first. */
export interface Recommendation extends MovieSummary {
  because: number[];
}

/** A person found by name, for the "who made it" filter. */
export interface PersonResult {
  id: number;
  name: string;
  /** TMDB's known-for department: Directing, Acting, Writing, Camera, Sound, Editing… */
  department: string | null;
  profilePath: string | null;
  /** A few titles they are known for. */
  knownFor: string[];
}

/** A TMDB keyword: a theme, movement or style (e.g. "neo-noir"). */
export interface KeywordResult {
  id: number;
  name: string;
}

/** A studio or production company. */
export interface CompanyResult {
  id: number;
  name: string;
  country: string | null;
  logoPath: string | null;
}

export interface Country {
  code: string;
  name: string;
}

/** Names for ids that appear in filter URLs. */
export interface FilterLabels {
  people: Record<string, { name: string; department: string | null }>;
  keywords: Record<string, string>;
  companies: Record<string, string>;
}

/** A curated, one-tap filter preset ("lens"), e.g. Hidden gems or Neo-noir. */
export interface Lens {
  id: string;
  title: string;
  blurb: string;
  /** URL filter params (same format as the Discover URL). */
  params: Record<string, string>;
}

/** Curated suggestions for the filter sheet, resolved to TMDB ids. */
export interface FilterSuggestions {
  themes: KeywordResult[];
  studios: CompanyResult[];
}

/** A streaming service, rental store or free service (TMDB watch provider). */
export interface WatchProvider {
  id: number;
  name: string;
  logoPath: string | null;
  /** TMDB's display order for the region: lower is more prominent. */
  priority: number;
}

/** A country with streaming availability data. */
export interface WatchRegion {
  code: string;
  name: string;
}

/**
 * Where a movie can be watched in one country (JustWatch data via TMDB).
 * Each list is ordered by display priority; empty lists mean no offers.
 */
export interface WatchAvailability {
  region: string;
  /** TMDB's watch page for the movie in this region, which links out to each service. */
  link: string | null;
  /** Included with a subscription. */
  stream: WatchProvider[];
  /** Free, with or without ads. */
  free: WatchProvider[];
  rent: WatchProvider[];
  buy: WatchProvider[];
}

export interface MoviePage {
  page: number;
  totalPages: number;
  totalResults: number;
  results: MovieSummary[];
  /** "search" when a text query was used, otherwise "discover". */
  mode: "search" | "discover";
  /** True when results come from a capped window of upstream results. */
  truncated: boolean;
  /** Set when the original query had few matches and spelling-tolerant variants were used. */
  fuzzy: boolean;
  /** True when totalResults is an estimate (not every candidate has been checked yet). */
  estimatedTotal?: boolean;
  /**
   * Filtered text search pages by cursor instead of page number: pass this
   * value as `start` to continue, or stop when it is null. A page can hold
   * fewer than 20 results while more remain. Absent for page-numbered results.
   */
  nextStart?: number | null;
}
