/**
 * Data hooks for "where to watch": the countries and services to choose from
 * and movies' offers in a country (JustWatch data via TMDB).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useStreaming } from "@/src/context/StreamingContext";
import { AVAILABILITY_BATCH, watchApi } from "@/src/lib/api";
import { friendlyError } from "@/src/lib/errors";
import { DEFAULT_WATCH_REGION, isProvidersFilter, type MovieFilters } from "@/src/lib/filters";
import type { WatchAvailability, WatchProvider, WatchRegion } from "@/src/types/movies";

/** Countries with availability data. */
export function useWatchRegions(enabled = true) {
  const [regions, setRegions] = useState<WatchRegion[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    watchApi
      .regions()
      .then((r) => !cancelled && setRegions(r.regions))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return regions;
}

/** The services in a country, most prominent first, with a lookup by id. */
export function useWatchProviders(region: string | null) {
  const [state, setState] = useState<{ region: string | null; providers: WatchProvider[]; error: string | null }>({ region: null, providers: [], error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!region) return;
    let cancelled = false;
    watchApi
      .providers(region)
      .then((r) => !cancelled && setState({ region, providers: r.providers, error: null }))
      .catch((e) => !cancelled && setState({ region, providers: [], error: friendlyError(e, "Couldn't load streaming services.") }));
    return () => {
      cancelled = true;
    };
  }, [region, attempt]);
  const current = state.region === region;
  const providers = useMemo(() => (current ? state.providers : []), [current, state.providers]);
  const byId = useMemo(() => new Map(providers.map((p) => [p.id, p])), [providers]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { providers, byId, loading: Boolean(region) && !current, error: current ? state.error : null, retry };
}

/**
 * Offers for movies in a country, fetched in batches of AVAILABILITY_BATCH.
 * Movies whose lookup failed are missing from `availability`; `null` means
 * TMDB doesn't know the movie.
 */
export function useAvailability(ids: number[], region: string, enabled = true) {
  const key = useMemo(() => Array.from(new Set(ids)).sort((a, b) => a - b).join(","), [ids]);
  const [state, setState] = useState<{ key: string; availability: Record<string, WatchAvailability | null>; error: string | null }>({
    key: "",
    availability: {},
    error: null,
  });
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${region}:${key}`;
  useEffect(() => {
    if (!enabled || !key) return;
    const controller = new AbortController();
    const all = key.split(",").map(Number);
    const batches: number[][] = [];
    for (let i = 0; i < all.length; i += AVAILABILITY_BATCH) batches.push(all.slice(i, i + AVAILABILITY_BATCH));
    Promise.allSettled(batches.map((batch) => watchApi.availability(batch, region, controller.signal))).then((results) => {
      if (controller.signal.aborted) return;
      const availability: Record<string, WatchAvailability | null> = {};
      let error: string | null = null;
      for (const result of results) {
        if (result.status === "fulfilled") Object.assign(availability, result.value.availability);
        else error = friendlyError(result.reason, "Couldn't check where to watch.");
      }
      setState({ key: requestKey, availability, error });
    });
    return () => controller.abort();
  }, [enabled, key, region, requestKey, attempt]);
  const current = state.key === requestKey;
  return {
    availability: current ? state.availability : {},
    loading: enabled && Boolean(key) && !current,
    error: current ? state.error : null,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
  };
}

/** A movie's offers on the given services (subscription or free), most prominent first. */
export function offersOn(offers: WatchAvailability | null | undefined, services: number[]): WatchProvider[] {
  if (!offers || !services.length) return [];
  return [...offers.stream, ...offers.free].filter((p, i, all) => services.includes(p.id) && all.findIndex((o) => o.id === p.id) === i);
}

/** A short label for the providers filter: "On my services", "On Netflix or MUBI", "On Netflix +2". */
export function useProvidersLabel(filters: Pick<MovieFilters, "providers" | "watchRegion">): string | null {
  const streaming = useStreaming();
  const { byId } = useWatchProviders(filters.providers.length ? (filters.watchRegion ?? DEFAULT_WATCH_REGION) : null);
  if (!filters.providers.length) return null;
  if (isProvidersFilter(filters, streaming.services, streaming.region)) return "On my services";
  const names = filters.providers.map((id) => byId.get(id)?.name);
  const first = names.find((n) => n !== undefined);
  if (!first) return filters.providers.length === 1 ? "On 1 service" : `On ${filters.providers.length} services`;
  if (names.length <= 2 && names.every((n) => n !== undefined)) return `On ${names.join(" or ")}`;
  return `On ${first} +${filters.providers.length - 1}`;
}
