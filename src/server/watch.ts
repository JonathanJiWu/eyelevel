/**
 * Where to watch: subscription, free, rental and purchase offers per country.
 * The data is JustWatch's, served through TMDB; wherever it is shown, the UI
 * credits JustWatch (a condition of using it) and links to TMDB's watch page
 * rather than deep-linking into each service.
 */
import { LruCache } from "@/src/lib/cache";
import type { WatchAvailability, WatchProvider, WatchRegion } from "@/src/types/movies";
import { lookupEach } from "./batch";
import { FALLBACK_COUNTRIES } from "./lookups";
import { toWatchAvailability, toWatchProviders, toWatchRegions } from "./normalize";
import { tmdbGet, TmdbError, TTL } from "./tmdb";

/** Most movies one availability request may ask about. */
export const MAX_AVAILABILITY_IDS = 50;
/** Offers change at most daily upstream; well within TMDB's caching limits. */
const OFFERS_TTL = TTL.details;
const LOOKUP_CONCURRENCY = 10;

/**
 * Offers per movie and country. A movie's upstream payload covers every
 * country (often 100 KB+), so it bypasses the shared response cache and only
 * the requested country is kept. `null` = TMDB doesn't have the movie.
 */
const offersCache = new LruCache<WatchAvailability | null>(10000);

/** Test helper: forget cached offers. */
export function __resetWatchCaches() {
  offersCache.clear();
}

const cacheKey = (id: number, region: string) => `${id}:${region}`;

/** Cached offers for a movie in a country, without fetching: undefined when not cached. */
export function peekWatchAvailability(id: number, region: string): WatchAvailability | null | undefined {
  return offersCache.get(cacheKey(id, region));
}

/**
 * Whether TMDB has where-to-watch data for a country: one of its watch
 * regions (the built-in list if TMDB can't say). Checked before any lookup,
 * so a made-up country code can't make the server fetch films afresh.
 */
export async function isWatchRegion(region: string): Promise<boolean> {
  const { regions } = await getWatchRegions();
  return regions.some((r) => r.code === region);
}

/** How many of these movies' offers in a country would have to be fetched (for the per-film budget). */
export function countUncachedOffers(ids: number[], region: string): number {
  return ids.filter((id) => offersCache.get(cacheKey(id, region)) === undefined).length;
}

/** Offers for a movie in a country, or null if TMDB doesn't have the movie. */
export async function getWatchAvailability(id: number, region: string): Promise<WatchAvailability | null> {
  const key = cacheKey(id, region);
  const cached = offersCache.get(key);
  if (cached !== undefined) return cached;
  // Nowhere to watch in a country TMDB doesn't cover: nothing to fetch (and nothing cached, so junk codes don't fill the cache).
  if (!(await isWatchRegion(region))) return toWatchAvailability(null, region);
  try {
    const raw = await tmdbGet(`/movie/${id}/watch/providers`, { language: null }, OFFERS_TTL, { cache: false });
    const offers = toWatchAvailability(raw, region);
    offersCache.set(key, offers, OFFERS_TTL);
    return offers;
  } catch (error) {
    if (error instanceof TmdbError && error.status === 404) {
      offersCache.set(key, null, OFFERS_TTL);
      return null;
    }
    const stale = offersCache.getStale(key);
    if (stale !== undefined) return stale;
    throw error;
  }
}

/**
 * Offers for several movies in one country, a few lookups at a time. Movies
 * whose lookup failed are left out and `complete` is false; if every lookup
 * failed, the first error is thrown.
 */
export async function getAvailabilityBatch(
  ids: number[],
  region: string,
): Promise<{ region: string; availability: Record<string, WatchAvailability | null>; complete: boolean }> {
  const { results, complete } = await lookupEach(ids, (id) => getWatchAvailability(id, region), LOOKUP_CONCURRENCY);
  return { region, availability: results, complete };
}

/** The services available in a country, most prominent first. */
export async function getWatchProviders(region: string): Promise<{ region: string; providers: WatchProvider[] }> {
  const raw = await tmdbGet("/watch/providers/movie", { watch_region: region, language: null }, TTL.reference);
  return { region, providers: toWatchProviders(raw, region) };
}

/** Countries with availability data, with a built-in fallback if TMDB is unavailable. */
export async function getWatchRegions(): Promise<{ regions: WatchRegion[]; fallback: boolean }> {
  try {
    const regions = toWatchRegions(await tmdbGet("/watch/providers/regions", { language: null }, TTL.reference));
    if (regions.length) return { regions, fallback: false };
  } catch (error) {
    console.warn("[watch] region list unavailable, using fallback:", (error as Error).message);
  }
  return { regions: FALLBACK_COUNTRIES, fallback: true };
}
