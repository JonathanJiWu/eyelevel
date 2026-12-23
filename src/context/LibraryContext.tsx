/**
 * The signed-in user's watchlists and library, kept live with Firestore
 * listeners (writes show up instantly via latency compensation and persist
 * across refreshes, devices and sessions).
 */
import { onSnapshot, Timestamp } from "@/src/lib/firestore";
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { deleteLog as deleteLogOp, logFilm as logFilmOp, updateLog as updateLogOp } from "@/src/data/diary";
import { writeFeed } from "@/src/data/feed";
import { fetchImportedLogIds, planImport, saveImport, type ImportOptions, type ImportPlan, type Matches } from "@/src/data/imports";
import {
  createCollection as createCollectionOp,
  createList as createListOp,
  deleteList as deleteListOp,
  LibraryError,
  setLiked as setLikedOp,
  setMovieLists as setMovieListsOp,
  setRating as setRatingOp,
  setWatched as setWatchedOp,
  syncSharedIndex,
  updateList as updateListOp,
  type CollectionInput,
  type LibraryState,
  type ListInput,
} from "@/src/data/library";
import { refs, toLibraryEntry, toSharedFeed, toSharedIndex, toWatchlist } from "@/src/data/refs";
import {
  DEFAULT_PRIVACY,
  LIMITS,
  type DiaryEntry,
  type DiaryInput,
  type FeedEvent,
  type LibraryEntry,
  type MovieSnapshot,
  type SharedFeed,
  type SharedIndex,
  type Watchlist,
} from "@/src/data/types";
import { cleanDiaryInput } from "@/src/lib/diary";
import { friendlyError } from "@/src/lib/errors";
import {
  dropEvents,
  importedEvent,
  likedEvent,
  listedEvent,
  logEvent,
  putEvent,
  ratedEvent,
  sameEvents,
  shareableEvents,
  watchedEvent,
} from "@/src/lib/feed";
import { getFirebase } from "@/src/lib/firebase";
import type { ParsedImport } from "@/src/lib/imports";
import { computeSharedIndex, sameSharedIndex } from "@/src/lib/sharedIndex";
import { readDocs, withFlag } from "@/src/lib/snapshots";
import { sanitizeText } from "@/src/lib/validation";
import { useAuth } from "./AuthContext";

export interface ListSummary extends Watchlist {
  count: number;
  posters: (string | null)[];
}

interface LibraryValue {
  ready: boolean;
  error: string | null;
  /** Your lists and your collections, oldest first. */
  lists: ListSummary[];
  /** The lists that are collections (made from sent lists). */
  collections: ListSummary[];
  library: LibraryEntry[];
  entryFor: (movieId: number) => LibraryEntry | undefined;
  isSaved: (movieId: number) => boolean;
  /** Where a quick save goes: your oldest plain list (never a collection). */
  defaultList: ListSummary | null;
  /** Create a list; optionally add `movie` to it atomically (keeping `keepListIds`). */
  createList: (input: ListInput, addMovie?: { movie: MovieSnapshot; keepListIds: string[] }) => Promise<string>;
  /** Makes a collection (private); null when one was already made from the same source. */
  createCollection: (input: CollectionInput) => Promise<string | null>;
  updateList: (listId: string, input: ListInput) => Promise<void>;
  deleteList: (listId: string) => Promise<void>;
  setMovieLists: (movie: MovieSnapshot, listIds: string[]) => Promise<void>;
  /** Add to the default list (creating "Watchlist" if the user has none). */
  quickAdd: (movie: MovieSnapshot) => Promise<ListSummary>;
  removeFromList: (movie: MovieSnapshot, listId: string) => Promise<void>;
  setWatched: (movie: MovieSnapshot, watched: boolean) => Promise<void>;
  setRating: (movie: MovieSnapshot, rating: number | null) => Promise<void>;
  /** The heart (liking a film also marks it watched). */
  setLiked: (movie: MovieSnapshot, liked: boolean) => Promise<void>;
  /** Logs a viewing in the diary; returns the entry's id. */
  logFilm: (movie: MovieSnapshot, input: Partial<DiaryInput>) => Promise<string>;
  updateLog: (entry: DiaryEntry, input: Partial<DiaryInput>) => Promise<void>;
  deleteLog: (entry: DiaryEntry) => Promise<void>;
  /** What friends see of you in their feeds, newest first. */
  feed: FeedEvent[];
  /**
   * "blocked" until the database rules with the diary and feed are
   * published (the diary, likes and comments can't be used before then).
   */
  feedStatus: FeedStatus;
  /** Your lists, library and privacy settings as they are now (to preview an import). */
  currentState: () => LibraryState;
  /**
   * Saves an import (see `planImport`) and tells friends about it; returns
   * what was saved.
   */
  runImport: (parsed: ParsedImport, matches: Matches, options: ImportOptions, onProgress?: (done: number, total: number) => void) => Promise<ImportPlan>;
}

export type FeedStatus = "loading" | "ready" | "blocked";

type Film = Pick<MovieSnapshot, "movieId" | "title" | "posterPath" | "year">;
const film = (movie: Film) => ({ movieId: movie.movieId, title: movie.title, posterPath: movie.posterPath, year: movie.year });

/** The lists a film is in now. */
function listIdsOf(state: LibraryState, movieId: number): string[] {
  const known = new Set(state.lists.map((l) => l.id));
  return (state.library.find((e) => e.movieId === movieId)?.listIds ?? []).filter((id) => known.has(id));
}

/** A list as it will be stored, for the feed (before its listener catches up). */
function newListFor(id: string, input: ListInput): Watchlist {
  const now = Timestamp.now();
  return {
    id,
    name: sanitizeText(input.name, LIMITS.listName),
    description: "",
    visibility: input.visibility === "friends" ? "friends" : "private",
    collection: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** The feed after a film went into some lists and out of others. */
function listFeedChange(movie: Film, before: readonly string[], after: readonly string[], lists: readonly Watchlist[]) {
  const added = after.filter((id) => !before.includes(id));
  const removed = before.filter((id) => !after.includes(id));
  const at = Date.now();
  return (events: FeedEvent[]) => {
    let next = dropEvents(events, removed.map((id) => `listed:${id}:${movie.movieId}`));
    for (const id of added) {
      const list = lists.find((l) => l.id === id);
      if (list) next = putEvent(next, listedEvent(film(movie), list, at));
    }
    return next;
  };
}

const LibraryContext = createContext<LibraryValue | null>(null);

const millis = (value: { toMillis(): number } | null | undefined) => (value ? value.toMillis() : Number.MAX_SAFE_INTEGER);

export function LibraryProvider({ children }: { children: React.ReactNode }) {
  const { user, userDoc, accountReady } = useAuth();
  const [lists, setLists] = useState<Watchlist[]>([]);
  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const [storedIndex, setStoredIndex] = useState<SharedIndex | null>(null);
  const [storedFeed, setStoredFeed] = useState<SharedFeed | null>(null);
  const [feedStatus, setFeedStatus] = useState<FeedStatus>("loading");
  const [loaded, setLoaded] = useState({ lists: false, library: false, index: false });
  const [pendingWrites, setPendingWrites] = useState({ lists: false, library: false, index: false, feed: false });
  const [error, setError] = useState<string | null>(null);
  const uid = user?.uid ?? null;
  const privacy = userDoc?.privacy ?? DEFAULT_PRIVACY;
  // The stored feed as of the latest snapshot or write, and changes waiting
  // for it to load.
  const feedRef = useRef<FeedEvent[]>([]);
  const queuedFeed = useRef<{ change: (events: FeedEvent[]) => FeedEvent[]; after?: Partial<LibraryState> }[]>([]);

  useEffect(() => {
    setLists([]);
    setLibrary([]);
    setStoredIndex(null);
    setStoredFeed(null);
    setFeedStatus("loading");
    feedRef.current = [];
    queuedFeed.current = [];
    setLoaded({ lists: false, library: false, index: false });
    setError(null);
    if (!uid || !accountReady) return;
    const { db } = getFirebase();
    const onError = (e: unknown) => setError(friendlyError(e, "We couldn't load your watchlists."));
    // Each listener also hears when a write reaches the server (to know what's
    // still pending). Those snapshots change no document: nothing to redraw.
    let listsById: Map<string, Watchlist> | null = null;
    let libraryById: Map<string, LibraryEntry> | null = null;
    const unsubs = [
      onSnapshot(
        refs.watchlists(db, uid),
        { includeMetadataChanges: true },
        (snap) => {
          setPendingWrites(withFlag("lists", snap.metadata.hasPendingWrites));
          if (listsById && snap.docChanges().length === 0) return;
          listsById = readDocs(snap, listsById ?? new Map(), toWatchlist);
          setLists([...listsById.values()]);
          setLoaded(withFlag("lists", true));
        },
        onError,
      ),
      onSnapshot(
        refs.library(db, uid),
        { includeMetadataChanges: true },
        (snap) => {
          setPendingWrites(withFlag("library", snap.metadata.hasPendingWrites));
          if (libraryById && snap.docChanges().length === 0) return;
          libraryById = readDocs(snap, libraryById ?? new Map(), toLibraryEntry);
          setLibrary([...libraryById.values()]);
          setLoaded(withFlag("library", true));
        },
        onError,
      ),
      onSnapshot(
        refs.sharedIndex(db, uid),
        { includeMetadataChanges: true },
        (snap) => {
          setStoredIndex(toSharedIndex(snap));
          setLoaded(withFlag("index", true));
          setPendingWrites(withFlag("index", snap.metadata.hasPendingWrites));
        },
        () => setLoaded(withFlag("index", true)),
      ),
      onSnapshot(
        refs.sharedFeed(db, uid),
        { includeMetadataChanges: true },
        (snap) => {
          const feed = toSharedFeed(snap);
          feedRef.current = feed?.events ?? [];
          // The same events (often the write just reaching the server) keep
          // the feed shown, so screens using the library don't redraw.
          setStoredFeed((current) => (current && feed && sameEvents(current.events, feed.events) ? current : feed));
          setFeedStatus("ready");
          setPendingWrites(withFlag("feed", snap.metadata.hasPendingWrites));
        },
        // Refused until the rules that include the feed are published.
        () => setFeedStatus("blocked"),
      ),
    ];
    return () => unsubs.forEach((u) => u());
  }, [uid, accountReady]);

  const ready = Boolean(uid && accountReady && loaded.lists && loaded.library);

  // Always hand mutations the freshest state (avoids stale closures).
  const stateRef = useRef<LibraryState>({ lists, library, privacy });
  useLayoutEffect(() => {
    stateRef.current = { lists, library, privacy };
  });

  // Actions triggered while the library is still loading (e.g. right after
  // signing up) wait for it instead of failing.
  const readyRef = useRef(ready);
  const uidRef = useRef(uid);
  useLayoutEffect(() => {
    readyRef.current = ready;
    uidRef.current = uid;
  });

  // What friends see in their feeds. Written after each change, on its own
  // and best-effort: a feed that can't be written never fails the change.
  const feedStatusRef = useRef<FeedStatus>(feedStatus);
  useLayoutEffect(() => {
    feedStatusRef.current = feedStatus;
  });
  const pushFeed = useCallback((change: (events: FeedEvent[]) => FeedEvent[], after?: Partial<LibraryState>) => {
    const id = uidRef.current;
    if (!id || feedStatusRef.current === "blocked") return;
    // Until the stored feed has loaded, changes wait (so they add to it
    // rather than replace it).
    if (feedStatusRef.current === "loading") {
      queuedFeed.current.push({ change, after });
      return;
    }
    const state = { ...stateRef.current, ...after };
    const next = shareableEvents(change(feedRef.current), state.privacy, state.lists);
    if (sameEvents(next, feedRef.current)) return;
    feedRef.current = next;
    writeFeed(getFirebase().db, id, next).catch((e) => console.warn("[feed] couldn't update", e));
  }, []);
  useEffect(() => {
    if (feedStatus === "loading") return;
    const queued = queuedFeed.current;
    queuedFeed.current = [];
    for (const { change, after } of queued) pushFeed(change, after);
  }, [feedStatus, pushFeed]);

  // Keep the feed to what's shared now (after a privacy change, a list made
  // private or renamed, or a change on another device).
  useEffect(() => {
    if (!uid || !ready || feedStatus !== "ready") return;
    if (pendingWrites.lists || pendingWrites.feed) return;
    const events = storedFeed?.events ?? [];
    if (sameEvents(shareableEvents(events, privacy, lists), events)) return;
    const timer = setTimeout(() => pushFeed((e) => e), 1200);
    return () => clearTimeout(timer);
  }, [uid, ready, feedStatus, pendingWrites, storedFeed, privacy, lists, pushFeed]);

  // Self-heal the friends-visible index (e.g. after edits on another device
  // or a privacy change). Only runs when everything is synced with the server.
  useEffect(() => {
    if (!uid || !ready || !loaded.index) return;
    if (pendingWrites.lists || pendingWrites.library || pendingWrites.index) return;
    const expected = computeSharedIndex(lists, library, privacy);
    if (storedIndex && sameSharedIndex(expected, storedIndex)) return;
    const timer = setTimeout(() => {
      syncSharedIndex(getFirebase().db, uid, stateRef.current).catch((e) => console.warn("[library] index sync failed", e));
    }, 1200);
    return () => clearTimeout(timer);
  }, [uid, ready, loaded.index, pendingWrites, lists, library, privacy, storedIndex]);

  const summaries = useMemo<ListSummary[]>(() => {
    const byList = new Map<string, LibraryEntry[]>();
    for (const entry of library) {
      for (const id of entry.listIds) {
        if (!byList.has(id)) byList.set(id, []);
        byList.get(id)!.push(entry);
      }
    }
    return lists
      .map((list) => {
        const entries = (byList.get(list.id) ?? []).sort((a, b) => millis(b.addedAt) - millis(a.addedAt));
        return { ...list, count: entries.length, posters: entries.slice(0, 4).map((e) => e.posterPath) };
      })
      .sort((a, b) => millis(a.createdAt) - millis(b.createdAt));
  }, [lists, library]);

  const summariesRef = useRef(summaries);
  useLayoutEffect(() => {
    summariesRef.current = summaries;
  });
  const byMovie = useMemo(() => new Map(library.map((e) => [e.movieId, e])), [library]);
  const listIds = useMemo(() => new Set(lists.map((l) => l.id)), [lists]);
  const collections = useMemo(() => summaries.filter((l) => l.collection), [summaries]);
  const defaultList = useMemo(() => summaries.find((l) => !l.collection) ?? null, [summaries]);

  const waiters = useRef<(() => void)[]>([]);
  useEffect(() => {
    if (!ready) return;
    const pending = waiters.current;
    waiters.current = [];
    pending.forEach((resolve) => resolve());
  }, [ready]);

  const requireUid = useCallback(async (): Promise<string> => {
    if (!uidRef.current) throw new LibraryError("Sign in to manage your watchlists.");
    if (!readyRef.current) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new LibraryError("Your watchlists are still loading. Please try again.")), 15000);
        waiters.current.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    if (!uidRef.current) throw new LibraryError("Sign in to manage your watchlists.");
    return uidRef.current;
  }, []);

  const createList = useCallback(
    async (input: ListInput, addMovie?: { movie: MovieSnapshot; keepListIds: string[] }) => {
      const id = await requireUid();
      const before = stateRef.current;
      const listId = await createListOp(getFirebase().db, id, before, input, addMovie ? { movie: addMovie.movie, listIds: addMovie.keepListIds } : undefined);
      if (addMovie) {
        const lists = [...before.lists, newListFor(listId, input)];
        pushFeed(listFeedChange(addMovie.movie, listIdsOf(before, addMovie.movie.movieId), [...addMovie.keepListIds, listId], lists), { lists });
      }
      return listId;
    },
    [requireUid, pushFeed],
  );
  const createCollection = useCallback(
    async (input: CollectionInput) => createCollectionOp(getFirebase().db, await requireUid(), stateRef.current, input),
    [requireUid],
  );
  const updateList = useCallback(
    async (listId: string, input: ListInput) => {
      await updateListOp(getFirebase().db, await requireUid(), stateRef.current, listId, input);
      // Renamed or made private: the feed follows.
      const changed = newListFor(listId, input);
      const lists = stateRef.current.lists.map((l) => (l.id === listId ? { ...l, name: changed.name, visibility: changed.visibility } : l));
      pushFeed((events) => events, { lists });
    },
    [requireUid, pushFeed],
  );
  const deleteList = useCallback(
    async (listId: string) => {
      await deleteListOp(getFirebase().db, await requireUid(), stateRef.current, listId);
      pushFeed((events) => events.filter((e) => e.listId !== listId), { lists: stateRef.current.lists.filter((l) => l.id !== listId) });
    },
    [requireUid, pushFeed],
  );
  const setMovieLists = useCallback(
    async (movie: MovieSnapshot, ids: string[]) => {
      const id = await requireUid();
      const before = stateRef.current;
      await setMovieListsOp(getFirebase().db, id, before, movie, ids);
      pushFeed(listFeedChange(movie, listIdsOf(before, movie.movieId), ids, before.lists));
    },
    [requireUid, pushFeed],
  );
  const setWatched = useCallback(
    async (movie: MovieSnapshot, watched: boolean) => {
      const id = await requireUid();
      const was = stateRef.current.library.find((e) => e.movieId === movie.movieId)?.watched ?? false;
      await setWatchedOp(getFirebase().db, id, stateRef.current, movie, watched);
      if (was === watched) return;
      pushFeed((events) => (watched ? putEvent(events, watchedEvent(film(movie), Date.now())) : dropEvents(events, [`watched:${movie.movieId}`])));
    },
    [requireUid, pushFeed],
  );
  const setRating = useCallback(
    async (movie: MovieSnapshot, rating: number | null) => {
      const id = await requireUid();
      const was = stateRef.current.library.find((e) => e.movieId === movie.movieId)?.rating ?? null;
      await setRatingOp(getFirebase().db, id, stateRef.current, movie, rating);
      if (was === rating) return;
      pushFeed((events) => (rating === null ? dropEvents(events, [`rated:${movie.movieId}`]) : putEvent(events, ratedEvent(film(movie), rating, Date.now()))));
    },
    [requireUid, pushFeed],
  );
  const setLiked = useCallback(
    async (movie: MovieSnapshot, liked: boolean) => {
      const id = await requireUid();
      const was = stateRef.current.library.find((e) => e.movieId === movie.movieId)?.liked ?? false;
      await setLikedOp(getFirebase().db, id, stateRef.current, movie, liked);
      if (was === liked) return;
      pushFeed((events) => (liked ? putEvent(events, likedEvent(film(movie), Date.now())) : dropEvents(events, [`liked:${movie.movieId}`])));
    },
    [requireUid, pushFeed],
  );

  const logFilm = useCallback(
    async (movie: MovieSnapshot, raw: Partial<DiaryInput>) => {
      const id = await requireUid();
      const input = cleanDiaryInput(raw);
      const entryId = await logFilmOp(getFirebase().db, id, stateRef.current, movie, input);
      if (input.visibility === "friends") pushFeed((events) => putEvent(events, logEvent({ ...film(movie), ...input, id: entryId }, Date.now())));
      return entryId;
    },
    [requireUid, pushFeed],
  );
  const updateLog = useCallback(
    async (entry: DiaryEntry, raw: Partial<DiaryInput>) => {
      const id = await requireUid();
      const input = cleanDiaryInput({ ...entry, ...raw }, { visibility: entry.visibility });
      await updateLogOp(getFirebase().db, id, stateRef.current, entry, input);
      const eventId = `log:${entry.id}`;
      pushFeed((events) => {
        if (input.visibility !== "friends") return dropEvents(events, [eventId]);
        // An edit keeps its place in the feed.
        const at = events.find((e) => e.id === eventId)?.at ?? entry.createdAt?.toMillis() ?? Date.now();
        return putEvent(events, logEvent({ ...entry, ...input }, at));
      });
    },
    [requireUid, pushFeed],
  );
  const deleteLog = useCallback(
    async (entry: DiaryEntry) => {
      await deleteLogOp(getFirebase().db, await requireUid(), entry.id);
      pushFeed((events) => dropEvents(events, [`log:${entry.id}`]));
    },
    [requireUid, pushFeed],
  );
  const currentState = useCallback(() => stateRef.current, []);
  const runImport = useCallback(
    async (parsed: ParsedImport, matches: Matches, options: ImportOptions, onProgress?: (done: number, total: number) => void) => {
      const id = await requireUid();
      const { db } = getFirebase();
      // Planned from the latest state, so nothing is imported twice.
      const before = options.logs && parsed.logs.length ? await fetchImportedLogIds(db, id, parsed.source) : new Set<string>();
      const plan = planImport(stateRef.current, parsed, matches, options, before);
      await saveImport(db, id, plan, onProgress);
      if (plan.films > 0 && options.visibility === "friends") {
        pushFeed((events) => putEvent(events, importedEvent(parsed.source, plan.films, Date.now())), { lists: plan.after.lists });
      }
      return plan;
    },
    [requireUid, pushFeed],
  );

  const quickAdd = useCallback(
    async (movie: MovieSnapshot) => {
      const id = await requireUid();
      const { db } = getFirebase();
      const before = stateRef.current;
      const existing = listIdsOf(before, movie.movieId);
      const target = summariesRef.current.find((l) => !l.collection) ?? null;
      if (!target) {
        // No lists yet: create "Watchlist" and add the movie in one batch.
        const newId = await createListOp(db, id, before, { name: "Watchlist", visibility: "friends" }, { movie, listIds: existing });
        const now = Timestamp.now();
        const created: ListSummary = { id: newId, name: "Watchlist", description: "", visibility: "friends", collection: null, createdAt: now, updatedAt: now, count: 1, posters: [movie.posterPath] };
        const lists = [...before.lists, created];
        pushFeed(listFeedChange(movie, existing, [...existing, newId], lists), { lists });
        return created;
      }
      if (!existing.includes(target.id)) {
        await setMovieListsOp(db, id, before, movie, [...existing, target.id]);
        pushFeed(listFeedChange(movie, existing, [...existing, target.id], before.lists));
      }
      return target;
    },
    [requireUid, pushFeed],
  );

  const removeFromList = useCallback(
    async (movie: MovieSnapshot, listId: string) => {
      const current = stateRef.current.library.find((e) => e.movieId === movie.movieId);
      if (!current) return;
      await setMovieListsOp(getFirebase().db, await requireUid(), stateRef.current, movie, current.listIds.filter((l) => l !== listId));
      pushFeed((events) => dropEvents(events, [`listed:${listId}:${movie.movieId}`]));
    },
    [requireUid, pushFeed],
  );

  const feed = useMemo(() => storedFeed?.events ?? [], [storedFeed]);

  const value = useMemo<LibraryValue>(
    () => ({
      ready,
      error,
      lists: summaries,
      collections,
      library,
      entryFor: (movieId) => byMovie.get(movieId),
      isSaved: (movieId) => (byMovie.get(movieId)?.listIds ?? []).some((id) => listIds.has(id)),
      defaultList,
      createList,
      createCollection,
      updateList,
      deleteList,
      setMovieLists,
      quickAdd,
      removeFromList,
      setWatched,
      setRating,
      setLiked,
      logFilm,
      updateLog,
      deleteLog,
      feed,
      feedStatus,
      currentState,
      runImport,
    }),
    [
      ready,
      error,
      summaries,
      collections,
      library,
      byMovie,
      listIds,
      defaultList,
      createList,
      createCollection,
      updateList,
      deleteList,
      setMovieLists,
      quickAdd,
      removeFromList,
      setWatched,
      setRating,
      setLiked,
      logFilm,
      updateLog,
      deleteLog,
      feed,
      feedStatus,
      currentState,
      runImport,
    ],
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryValue {
  const value = useContext(LibraryContext);
  if (!value) throw new Error("useLibrary must be used inside LibraryProvider");
  return value;
}
