/**
 * Client for the eyelevel API (/api/*). Adds a short-lived response cache,
 * de-duplicates identical in-flight requests, supports cancellation and
 * retries transient failures once.
 */
import Constants from "expo-constants";
import { Platform } from "react-native";
import { apiBaseUrl } from "@/src/config/env";
import { filtersToParams, type MovieFilters, type PersonFilter } from "@/src/lib/filters";
import { LruCache } from "@/src/lib/cache";
import type {
  CompanyResult,
  Country,
  FilmFacts,
  FilterLabels,
  FilterSuggestions,
  Genre,
  KeywordResult,
  Language,
  Lens,
  MatchedFilm,
  MovieDetails,
  MoviePage,
  PersonResult,
  Recommendation,
  TrailerList,
  WatchAvailability,
  WatchProvider,
  WatchRegion,
} from "@/src/types/movies";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    /** Seconds to wait before asking again (a 429's Retry-After). */
    public readonly retryAfter: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const cache = new LruCache<unknown>(200);
const inflight = new Map<string, Promise<unknown>>();
const CLIENT_TTL = 5 * 60 * 1000;

function resolveBaseUrl(): string {
  if (apiBaseUrl) return apiBaseUrl;
  if (Platform.OS === "web") return "";
  // Native development: talk to the Metro dev server that also serves /api.
  const hostUri = Constants.expoConfig?.hostUri;
  return hostUri ? `http://${hostUri}` : "";
}

/**
 * An address on eyelevel's site: same-origin on the web, the site's address
 * (apiBaseUrl) in the app. Used for pages the app's web view loads.
 */
export function siteUrl(path: string): string {
  return `${resolveBaseUrl()}${path}`;
}

function buildUrl(path: string, params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params).sort(([a], [b]) => a.localeCompare(b))) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  const query = search.toString();
  return `${resolveBaseUrl()}${path}${query ? `?${query}` : ""}`;
}

async function request<T>(url: string, signal?: AbortSignal, post?: unknown): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(
        url,
        post === undefined
          ? { signal, headers: { Accept: "application/json" } }
          : { signal, method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(post) },
      );
      const text = await response.text();
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = null;
      }
      if (!response.ok) {
        const err = (body as { error?: { code?: string; message?: string } } | null)?.error;
        const wait = Number(response.headers.get("Retry-After"));
        const apiError = new ApiError(
          response.status,
          err?.code ?? "http_error",
          err?.message ?? `Request failed (${response.status}).`,
          Number.isFinite(wait) && wait > 0 ? wait : null,
        );
        // Retry once on transient upstream problems.
        if ((response.status === 502 || response.status === 503 || response.status === 504) && attempt === 0) {
          lastError = apiError;
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        throw apiError;
      }
      if (body === null) throw new ApiError(502, "invalid_response", "The server returned an invalid response.");
      return body as T;
    } catch (error) {
      if ((error as Error)?.name === "AbortError") throw error;
      if (error instanceof ApiError) throw error;
      lastError = error;
      if (attempt === 0 && !signal?.aborted) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
    }
  }
  if (lastError instanceof ApiError) throw lastError;
  throw new ApiError(0, "network_error", "Network error. Check your connection and try again.");
}

export async function apiGet<T>(
  path: string,
  params: Record<string, string | number | undefined> = {},
  { signal, ttl = CLIENT_TTL, cacheIf }: { signal?: AbortSignal; ttl?: number; cacheIf?: (data: T) => boolean } = {},
): Promise<T> {
  const url = buildUrl(path, params);
  const cached = cache.get(url);
  if (cached !== undefined) return cached as T;
  let pending = inflight.get(url) as Promise<T> | undefined;
  if (!pending) {
    // The shared request is not tied to any single caller's AbortSignal.
    pending = request<T>(url).then((data) => {
      if (!cacheIf || cacheIf(data)) cache.set(url, data, ttl);
      return data;
    });
    inflight.set(url, pending);
    pending.finally(() => inflight.delete(url)).catch(() => undefined);
  }
  if (!signal) return pending;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
    pending!.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

export const moviesApi = {
  /** `start` continues cursor-paged results (MoviePage.nextStart), e.g. filmographies. */
  discover(filters: MovieFilters, page: number, signal?: AbortSignal, start?: number) {
    return apiGet<MoviePage>("/api/movies/discover", { ...filtersToParams(filters), page, start }, { signal });
  },
  /** `start` continues filtered results (MoviePage.nextStart). */
  search(query: string, filters: MovieFilters, page: number, signal?: AbortSignal, start?: number) {
    return apiGet<MoviePage>("/api/movies/search", { q: query, ...filtersToParams(filters), page, start }, { signal });
  },
  details(id: number, signal?: AbortSignal) {
    return apiGet<MovieDetails>(`/api/movie/${id}`, {}, { signal, ttl: 30 * 60 * 1000 });
  },
  /** Playable YouTube trailers, best first. Only non-empty lists are kept, so "none found" is asked again. */
  trailers(id: number, signal?: AbortSignal) {
    return apiGet<TrailerList>(`/api/movie/${id}/trailers`, {}, { signal, ttl: 30 * 60 * 1000, cacheIf: (list) => list.trailers.length > 0 });
  },
  genres() {
    return apiGet<{ genres: Genre[]; fallback: boolean }>("/api/genres", {}, { ttl: 24 * 60 * 60 * 1000 });
  },
  languages() {
    return apiGet<{ languages: Language[]; fallback: boolean }>("/api/languages", {}, { ttl: 24 * 60 * 60 * 1000 });
  },
  countries() {
    return apiGet<{ countries: Country[]; fallback: boolean }>("/api/countries", {}, { ttl: 24 * 60 * 60 * 1000 });
  },
  /**
   * Summaries and filterable facts of up to FACTS_BATCH films. Not kept in
   * the response cache: callers keep each film's facts (see useFilmLookups).
   */
  facts(ids: number[], signal?: AbortSignal) {
    const list = Array.from(new Set(ids)).sort((a, b) => a - b).join(",");
    return apiGet<{ facts: Record<string, FilmFacts | null>; complete: boolean }>("/api/movies/facts", { ids: list }, { signal, cacheIf: () => false });
  },
  /** Films suggested by up to 20 seed films, the seeds that matter most first. */
  recommendations(seeds: number[], signal?: AbortSignal) {
    return apiGet<{ results: Recommendation[]; complete: boolean }>(
      "/api/movies/recommendations",
      { ids: seeds.join(",") },
      { signal, ttl: 30 * 60 * 1000, cacheIf: (data) => data.complete },
    );
  },
};

/** Most films per facts request (the server's limit). */
export const FACTS_BATCH = 50;

const DAY = 24 * 60 * 60 * 1000;

/** Lookups for the cinephile filters. */
export const lookupApi = {
  people(query: string, signal?: AbortSignal) {
    return apiGet<{ results: PersonResult[] }>("/api/people/search", { q: query }, { signal });
  },
  keywords(query: string, signal?: AbortSignal) {
    return apiGet<{ results: KeywordResult[] }>("/api/keywords/search", { q: query }, { signal, ttl: DAY });
  },
  companies(query: string, signal?: AbortSignal) {
    return apiGet<{ results: CompanyResult[] }>("/api/companies/search", { q: query }, { signal, ttl: DAY });
  },
  labels(ids: { people: number[]; keywords: number[]; companies: number[] }) {
    const list = (values: number[]) => (values.length ? [...values].sort((a, b) => a - b).join(",") : undefined);
    return apiGet<FilterLabels>("/api/labels", { people: list(ids.people), keywords: list(ids.keywords), companies: list(ids.companies) }, { ttl: DAY });
  },
  curated() {
    return apiGet<{ lenses: Lens[]; suggestions: FilterSuggestions }>("/api/lenses", {}, { ttl: DAY });
  },
  /** The films someone made in a role, for the "who made it" filter on lists the server doesn't hold. */
  filmography(person: PersonFilter, signal?: AbortSignal) {
    return apiGet<{ id: number; role: string; ids: number[] }>(`/api/people/${person.id}/films`, { role: person.role }, { signal, ttl: DAY });
  },
};

/** Most films per import match request (the server's limit). */
export const IMPORT_MATCH_BATCH = 50;

export interface MatchRequest {
  key: string;
  imdbId?: string | null;
  title?: string | null;
  year?: number | null;
}

/** Waits, unless the signal says stop. */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
  });
}

/** Finding the films of IMDb and Letterboxd exports in the movie database. */
export const importApi = {
  /** `null` for a film that isn't there; films left out couldn't be looked up just now. */
  match(films: MatchRequest[], signal?: AbortSignal) {
    return request<{ matches: Record<string, MatchedFilm | null>; complete: boolean }>(buildUrl("/api/import/match", {}), signal, { films });
  },

  /**
   * Looks up every film, a batch at a time (two at once), waiting when the
   * server asks to and asking again about lookups that failed. Films still
   * missing at the end couldn't be looked up just now.
   */
  async matchAll(films: MatchRequest[], options: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void; rounds?: number } = {}) {
    const { signal, onProgress, rounds = 3 } = options;
    const matches: Record<string, MatchedFilm | null> = {};
    let pending = films;
    onProgress?.(0, films.length);
    for (let round = 0; round < rounds && pending.length; round++) {
      const batches: MatchRequest[][] = [];
      for (let i = 0; i < pending.length; i += IMPORT_MATCH_BATCH) batches.push(pending.slice(i, i + IMPORT_MATCH_BATCH));
      const failed: MatchRequest[] = [];
      let next = 0;
      const worker = async () => {
        while (next < batches.length) {
          const batch = batches[next++];
          for (let attempt = 0; ; attempt++) {
            try {
              const result = await importApi.match(batch, signal);
              Object.assign(matches, result.matches);
              failed.push(...batch.filter((f) => !(f.key in result.matches)));
              break;
            } catch (error) {
              if ((error as Error)?.name === "AbortError") throw error;
              // Too many at once: wait as long as the server says.
              if (error instanceof ApiError && error.status === 429 && attempt < 20) {
                await pause(Math.min(error.retryAfter ?? 5, 60) * 1000, signal);
                continue;
              }
              if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 429) throw error;
              failed.push(...batch);
              break;
            }
          }
          onProgress?.(Object.keys(matches).length, films.length);
        }
      };
      await Promise.all([worker(), worker()]);
      pending = failed;
      if (pending.length && round < rounds - 1) await pause(1500 * (round + 1), signal);
    }
    return { matches, missing: pending };
  },
};

/** Most movies per availability request (the server's limit). */
export const AVAILABILITY_BATCH = 50;

/** Where to watch (JustWatch data via TMDB). */
export const watchApi = {
  regions() {
    return apiGet<{ regions: WatchRegion[]; fallback: boolean }>("/api/watch/regions", {}, { ttl: DAY });
  },
  providers(region: string) {
    return apiGet<{ region: string; providers: WatchProvider[] }>("/api/watch/providers", { region }, { ttl: DAY });
  },
  /** Offers for up to AVAILABILITY_BATCH movies; ids are sorted so equal sets share a cache entry. */
  availability(ids: number[], region: string, signal?: AbortSignal) {
    const list = Array.from(new Set(ids)).sort((a, b) => a - b).join(",");
    return apiGet<{ region: string; availability: Record<string, WatchAvailability | null>; complete: boolean }>(
      "/api/watch/availability",
      { ids: list, region },
      // Partial answers (some lookups failed upstream) aren't kept.
      { signal, ttl: 30 * 60 * 1000, cacheIf: (data) => data.complete },
    );
  },
};
