/**
 * Data hooks for Watch together. Friends' watchlists aren't on the server,
 * so their films' facts and streaming offers are looked up per film, in
 * batches, as the screen needs them. Each film's answer is kept for half an
 * hour, so changing the group or the filters only fetches films that are
 * new, and answers arrive batch by batch.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { snapshotFromMovie } from "@/src/data/library";
import type { MovieSnapshot } from "@/src/data/types";
import { ApiError, AVAILABILITY_BATCH, FACTS_BATCH, lookupApi, moviesApi, watchApi } from "@/src/lib/api";
import { LruCache } from "@/src/lib/cache";
import { friendlyError } from "@/src/lib/errors";
import type { PersonFilter, PersonRole } from "@/src/lib/filters";
import { parseRecentGroups, personKey, rememberGroup } from "@/src/lib/together";
import type { FilmFacts, Recommendation, WatchAvailability } from "@/src/types/movies";

const KEEP_FOR = 30 * 60 * 1000;
const factsStore = new LruCache<FilmFacts | null>(10000);
const offersStore = new LruCache<WatchAvailability | null>(10000);
/** Batches in flight at once. */
const PARALLEL = 3;
/** Most times one batch waits out "too many requests" before giving up. */
const MAX_WAITS = 6;

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    const stop = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
    };
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
}

interface BatchSource<T> {
  /** Changes when the same ids mean different answers (e.g. another country). */
  scope: string;
  read(id: number): T | undefined;
  write(id: number, value: T): void;
  fetch(ids: number[], signal: AbortSignal): Promise<{ values: Record<string, T>; complete: boolean }>;
  batch: number;
  failure: string;
}

/**
 * Answers for `ids` from `source`: the ones known so far, growing as
 * batches arrive. `error` is set when some couldn't be looked up (`retry`
 * asks again for those).
 */
function useBatchedLookup<T>(source: BatchSource<T>, ids: readonly number[], enabled: boolean) {
  const key = useMemo(() => Array.from(new Set(ids)).sort((a, b) => a - b).join(","), [ids]);
  const requestKey = `${source.scope}|${key}`;
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{ key: string; loading: boolean; error: string | null }>({ key: "", loading: false, error: null });
  const [attempt, setAttempt] = useState(0);

  // `source` is stable per scope (a constant, or memoized on the country).
  useEffect(() => {
    if (!enabled || !key) return;
    const src = source;
    const missing = key
      .split(",")
      .map(Number)
      .filter((id) => src.read(id) === undefined);
    if (!missing.length) {
      setState({ key: requestKey, loading: false, error: null });
      return;
    }
    const controller = new AbortController();
    setState({ key: requestKey, loading: true, error: null });
    const batches: number[][] = [];
    for (let i = 0; i < missing.length; i += src.batch) batches.push(missing.slice(i, i + src.batch));
    let next = 0;
    let error: string | null = null;
    const worker = async () => {
      while (next < batches.length && !controller.signal.aborted) {
        const batch = batches[next++];
        for (let waits = 0; ; waits++) {
          try {
            const result = await src.fetch(batch, controller.signal);
            for (const [id, value] of Object.entries(result.values)) src.write(Number(id), value);
            if (!result.complete) error = src.failure;
            break;
          } catch (e) {
            if (controller.signal.aborted) return;
            // Too many at once: wait as long as the server says, then ask again.
            if (e instanceof ApiError && e.status === 429 && waits < MAX_WAITS) {
              await pause(Math.min(e.retryAfter ?? 5, 30) * 1000, controller.signal).catch(() => undefined);
              if (controller.signal.aborted) return;
              continue;
            }
            error = friendlyError(e, src.failure);
            break;
          }
        }
        if (!controller.signal.aborted) setVersion((v) => v + 1);
      }
    };
    Promise.all(Array.from({ length: Math.min(PARALLEL, batches.length) }, worker)).then(() => {
      if (!controller.signal.aborted) setState({ key: requestKey, loading: false, error });
    });
    return () => controller.abort();
  }, [enabled, key, requestKey, source, attempt]);

  const values = useMemo(() => {
    const map = new Map<number, T>();
    if (!key) return map;
    for (const id of key.split(",").map(Number)) {
      const value = source.read(id);
      if (value !== undefined) map.set(id, value);
    }
    return map;
    // `version` changes as batches arrive (the store is outside React).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, source, version]);

  const current = state.key === requestKey;
  const missing = key ? key.split(",").length - values.size : 0;
  return {
    values,
    loading: enabled && missing > 0 && (!current || state.loading),
    error: current ? state.error : null,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
  };
}

const FACTS_SOURCE: BatchSource<FilmFacts | null> = {
  scope: "facts",
  read: (id) => factsStore.get(String(id)),
  write: (id, value) => factsStore.set(String(id), value, KEEP_FOR),
  fetch: async (ids, signal) => {
    const result = await moviesApi.facts(ids, signal);
    return { values: result.facts, complete: result.complete };
  },
  batch: FACTS_BATCH,
  failure: "Couldn't look up some of the films.",
};

/** Films' summaries and facts (`null`: TMDB doesn't know the film). */
export function useFilmFacts(ids: readonly number[], enabled = true) {
  return useBatchedLookup(FACTS_SOURCE, ids, enabled);
}

/**
 * A watchlist snapshot of a film from a friend's list, with what their list
 * leaves out (release date, every genre, rating, language) looked up first.
 * If the lookup fails the film is saved with what's known: saving shouldn't.
 */
export async function completeSnapshot(partial: MovieSnapshot): Promise<MovieSnapshot> {
  const key = String(partial.movieId);
  let facts = factsStore.get(key);
  if (facts === undefined) {
    try {
      facts = (await moviesApi.facts([partial.movieId])).facts[key];
      if (facts !== undefined) factsStore.set(key, facts, KEEP_FOR);
    } catch {
      facts = undefined;
    }
  }
  return facts ? snapshotFromMovie(facts) : partial;
}

/** Films' streaming offers in a country (`null`: TMDB doesn't know the film). */
export function useFilmOffers(ids: readonly number[], region: string, enabled = true) {
  const source = useMemo<BatchSource<WatchAvailability | null>>(
    () => ({
      scope: `offers:${region}`,
      read: (id) => offersStore.get(`${region}:${id}`),
      write: (id, value) => offersStore.set(`${region}:${id}`, value, KEEP_FOR),
      fetch: async (batch, signal) => {
        const result = await watchApi.availability(batch, region, signal);
        return { values: result.availability, complete: result.complete };
      },
      batch: AVAILABILITY_BATCH,
      failure: "Couldn't check where to watch some of the films.",
    }),
    [region],
  );
  return useBatchedLookup(source, ids, enabled);
}

/** The films each person filter covers, by personKey. */
export function useFilmographies(people: readonly PersonFilter[]) {
  const key = people.map(personKey).sort().join("|");
  const [state, setState] = useState<{ key: string; films: Map<string, Set<number>>; error: string | null }>({ key: "", films: new Map(), error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const list = key.split("|").map((k) => {
      const [id, role] = k.split(":");
      return { id: Number(id), role: role as PersonRole };
    });
    Promise.allSettled(list.map((person) => lookupApi.filmography(person, controller.signal))).then((results) => {
      if (controller.signal.aborted) return;
      const films = new Map<string, Set<number>>();
      let error: string | null = null;
      results.forEach((result, i) => {
        if (result.status === "fulfilled") films.set(personKey(list[i]), new Set(result.value.ids));
        else error = friendlyError(result.reason, "Couldn't look up who made the films.");
      });
      setState({ key, films, error });
    });
    return () => controller.abort();
  }, [key, attempt]);
  const current = state.key === key;
  const empty = useMemo(() => new Map<string, Set<number>>(), []);
  return {
    films: current ? state.films : empty,
    loading: Boolean(key) && !current,
    error: current ? state.error : null,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
  };
}

/** Films suggested by the group's seed films, strongest first. */
export function useGroupRecommendations(seeds: readonly number[], enabled = true) {
  const key = seeds.join(",");
  const [state, setState] = useState<{ key: string; results: Recommendation[]; error: string | null }>({ key: "", results: [], error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled || !key) return;
    const controller = new AbortController();
    moviesApi
      .recommendations(key.split(",").map(Number), controller.signal)
      .then((result) => !controller.signal.aborted && setState({ key, results: result.results, error: null }))
      .catch((e) => {
        if (controller.signal.aborted) return;
        setState({ key, results: [], error: friendlyError(e, "Couldn't load suggestions.") });
      });
    return () => controller.abort();
  }, [enabled, key, attempt]);
  const current = state.key === key;
  return {
    results: current ? state.results : [],
    loading: enabled && Boolean(key) && !current,
    error: current ? state.error : null,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
  };
}

/** The groups this person picked recently on this device, newest first. */
export function useRecentGroups(uid: string | null) {
  const storageKey = uid ? `eyelevel.together.recent.${uid}` : null;
  const [state, setState] = useState<{ key: string | null; groups: string[][] }>({ key: null, groups: [] });
  const groupsRef = useRef<string[][]>([]);
  // Which account's groups are loaded: remembering before then would drop them.
  const loadedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!storageKey) return;
    let cancelled = false;
    AsyncStorage.getItem(storageKey)
      .then((raw) => parseRecentGroups(raw))
      .catch(() => [] as string[][])
      .then((groups) => {
        if (cancelled) return;
        groupsRef.current = groups;
        loadedRef.current = storageKey;
        setState({ key: storageKey, groups });
      });
    return () => {
      cancelled = true;
    };
  }, [storageKey]);
  const remember = useCallback(
    (group: string[]) => {
      if (!storageKey || !group.length || loadedRef.current !== storageKey) return;
      const next = rememberGroup(groupsRef.current, group);
      groupsRef.current = next;
      setState({ key: storageKey, groups: next });
      AsyncStorage.setItem(storageKey, JSON.stringify(next)).catch(() => undefined);
    },
    [storageKey],
  );
  const loaded = state.key === storageKey && storageKey !== null;
  return { groups: loaded ? state.groups : [], loaded, remember };
}
