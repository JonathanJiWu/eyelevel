/**
 * Discover's cards: which films you've decided on, and what a swipe does.
 * Right saves the film to your watchlist (signed out, this device keeps it
 * and it's saved once you sign in); left discards it, and this device
 * remembers not to show it again. Swipes can be taken back, last first.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/src/context/AuthContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useLibrary } from "@/src/context/LibraryContext";
import type { MovieSnapshot } from "@/src/data/types";
import { friendlyError } from "@/src/lib/errors";
import { loadDiscarded, loadHasSwiped, loadPending, saveDiscarded, saveHasSwiped, savePending } from "@/src/lib/exploreStore";

interface Swipe {
  movie: MovieSnapshot;
  liked: boolean;
  /** For a save to the watchlist: the list it went into, once it's there (undefined if it didn't save). */
  saved?: Promise<string | undefined>;
}

/** The swipes kept for taking back. */
const UNDO_DEPTH = 20;

/** Discover's swipes (see useExplore). */
export type Explore = ReturnType<typeof useExplore>;

export function useExplore() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const library = useLibrary();
  const { toast } = useFeedback();
  const [discarded, setDiscarded] = useState<number[]>([]);
  const [pending, setPending] = useState<MovieSnapshot[]>([]);
  const [loaded, setLoaded] = useState(false);
  // Whether any film was ever swiped (kept on this device), for the line that explains the cards.
  const [hasSwiped, setHasSwiped] = useState(false);
  // This visit's swipes: true or false, or null for one taken back (shown
  // again even while the library still has it, as taking it off takes a moment).
  const [swiped, setSwiped] = useState<ReadonlyMap<number, boolean | null>>(new Map());
  const [history, setHistory] = useState<Swipe[]>([]);
  // Saves and their undos for each film, one after another.
  const queue = useRef(new Map<number, Promise<unknown>>());
  const inTurn = useCallback(<T,>(movieId: number, task: () => Promise<T>): Promise<T> => {
    const run = (queue.current.get(movieId) ?? Promise.resolve()).then(task, task);
    queue.current.set(movieId, run.catch(() => undefined));
    return run;
  }, []);

  useEffect(() => {
    let live = true;
    void Promise.all([loadDiscarded(), loadPending(), loadHasSwiped()]).then(([ids, movies, swipedBefore]) => {
      if (!live) return;
      setDiscarded(ids);
      setPending(movies);
      // (A swipe made before this loaded stays counted.)
      setHasSwiped((now) => now || swipedBefore);
      setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, []);

  // Kept on this device as they change (once loaded, so the stored ones aren't overwritten first).
  useEffect(() => {
    if (loaded) void saveDiscarded(discarded);
  }, [loaded, discarded]);
  useEffect(() => {
    if (loaded) void savePending(pending);
  }, [loaded, pending]);

  const discardedIds = useMemo(() => new Set(discarded), [discarded]);
  const pendingIds = useMemo(() => new Set(pending.map((m) => m.movieId)), [pending]);
  const isDecided = useCallback(
    (movieId: number) => {
      const decided = swiped.get(movieId);
      if (decided !== undefined) return decided !== null;
      return discardedIds.has(movieId) || pendingIds.has(movieId) || library.isSaved(movieId);
    },
    [swiped, discardedIds, pendingIds, library],
  );

  const markSwiped = () => {
    setHasSwiped(true);
    void saveHasSwiped();
  };
  const mark = (movieId: number, liked: boolean | null) =>
    setSwiped((current) => {
      const next = new Map(current);
      next.set(movieId, liked);
      return next;
    });
  const remember = (swipe: Swipe) => setHistory((current) => [...current.slice(-(UNDO_DEPTH - 1)), swipe]);

  // Swipes can be taken back only while they're the ones on screen: not after
  // signing in or out (the films kept on the device are saved then), nor
  // after Discover's films change (forget, below).
  useEffect(() => setHistory([]), [uid]);
  const forget = useCallback(() => setHistory([]), []);

  const like = useCallback(
    (movie: MovieSnapshot) => {
      mark(movie.movieId, true);
      markSwiped();
      if (!user) {
        setPending((current) => [...current.filter((m) => m.movieId !== movie.movieId), movie]);
        remember({ movie, liked: true });
        return;
      }
      // Already in a list (the library hadn't said so yet): Undo mustn't take it out.
      const wasSaved = library.isSaved(movie.movieId);
      const saved = inTurn(movie.movieId, () => library.quickAdd(movie)).then(
        (list) => (wasSaved ? undefined : list.id),
        (error: unknown) => {
          mark(movie.movieId, null);
          toast(friendlyError(error, "Couldn't save that film."), { type: "error" });
          return undefined;
        },
      );
      remember({ movie, liked: true, saved });
    },
    [user, library, toast, inTurn],
  );

  const pass = useCallback((movie: MovieSnapshot) => {
    mark(movie.movieId, false);
    markSwiped();
    setDiscarded((current) => [...current.filter((id) => id !== movie.movieId), movie.movieId]);
    remember({ movie, liked: false });
  }, []);

  /** Takes back the last swipe: the film is neither saved nor discarded again, so it's back on top. */
  const undo = useCallback(() => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((current) => current.slice(0, -1));
    const { movie } = last;
    mark(movie.movieId, null);
    if (!last.liked) {
      setDiscarded((current) => current.filter((id) => id !== movie.movieId));
    } else if (last.saved) {
      const saved = last.saved;
      void inTurn(movie.movieId, async () => {
        const listId = await saved;
        if (listId) await library.removeFromList(movie, listId);
      }).catch(() => toast("Couldn't take it off your watchlist.", { type: "error" }));
    } else {
      setPending((current) => current.filter((m) => m.movieId !== movie.movieId));
    }
  }, [history, library, toast, inTurn]);

  /** Shows the films you swiped left on again (this device forgets them). */
  const restoreDiscarded = useCallback(() => {
    setDiscarded([]);
    setSwiped((current) => new Map([...current].filter(([, liked]) => liked !== false)));
    setHistory((current) => current.filter((swipe) => swipe.liked));
  }, []);

  // Signed in with films swiped right before: save them to the watchlist now
  // (once each time you sign in; any that fail wait for the next visit).
  const flushedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!uid) flushedFor.current = null;
    if (!uid || !library.ready || !pending.length || flushedFor.current === uid) return;
    flushedFor.current = uid;
    const movies = pending;
    void (async () => {
      let added = 0;
      let list = "";
      const left: MovieSnapshot[] = [];
      for (const movie of movies) {
        // After a failure, leave the rest for next time.
        if (left.length) left.push(movie);
        else if (!library.isSaved(movie.movieId)) {
          try {
            list = (await library.quickAdd(movie)).name;
            added += 1;
          } catch {
            left.push(movie);
          }
        }
      }
      // Any swiped right meanwhile (signed out again) wait for next time too.
      setPending((current) => [...left, ...current.filter((m) => !movies.some((done) => done.movieId === m.movieId))]);
      if (added) toast(`Saved the ${added === 1 ? "film" : `${added} films`} you swiped right on to ${list || "your watchlist"}`);
    })();
  }, [uid, library, pending, toast]);

  return {
    loaded,
    hasSwiped,
    isDecided,
    like,
    pass,
    undo,
    canUndo: history.length > 0,
    /** The film the last swipe was on, if it can be taken back. */
    lastSwiped: history[history.length - 1]?.movie.movieId ?? null,
    forget,
    restoreDiscarded,
    discardedCount: discarded.length,
    keptOnDevice: pending.length,
    signedIn: !!user,
  };
}
