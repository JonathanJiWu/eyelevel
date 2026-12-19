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
import { loadDiscarded, loadPending, saveDiscarded, savePending } from "@/src/lib/exploreStore";

interface Swipe {
  movie: MovieSnapshot;
  liked: boolean;
  /** For a save to the watchlist: the list it went into, once it's there (undefined if it didn't save). */
  saved?: Promise<string | undefined>;
}

/** The swipes kept for taking back. */
const UNDO_DEPTH = 20;

export function useExplore() {
  const { user } = useAuth();
  const library = useLibrary();
  const { toast } = useFeedback();
  const [discarded, setDiscarded] = useState<number[]>([]);
  const [pending, setPending] = useState<MovieSnapshot[]>([]);
  const [loaded, setLoaded] = useState(false);
  // This visit's swipes: the library takes a moment to show a save.
  const [swiped, setSwiped] = useState<ReadonlyMap<number, boolean>>(new Map());
  const [history, setHistory] = useState<Swipe[]>([]);

  useEffect(() => {
    let live = true;
    void Promise.all([loadDiscarded(), loadPending()]).then(([ids, movies]) => {
      if (!live) return;
      setDiscarded(ids);
      setPending(movies);
      setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, []);

  const discardedIds = useMemo(() => new Set(discarded), [discarded]);
  const pendingIds = useMemo(() => new Set(pending.map((m) => m.movieId)), [pending]);
  const isDecided = useCallback(
    (movieId: number) => swiped.has(movieId) || discardedIds.has(movieId) || pendingIds.has(movieId) || library.isSaved(movieId),
    [swiped, discardedIds, pendingIds, library],
  );

  const mark = (movieId: number, liked: boolean | null) =>
    setSwiped((current) => {
      const next = new Map(current);
      if (liked === null) next.delete(movieId);
      else next.set(movieId, liked);
      return next;
    });
  const remember = (swipe: Swipe) => setHistory((current) => [...current.slice(-(UNDO_DEPTH - 1)), swipe]);

  const like = useCallback(
    (movie: MovieSnapshot) => {
      mark(movie.movieId, true);
      if (!user) {
        setPending((current) => {
          const next = [...current.filter((m) => m.movieId !== movie.movieId), movie];
          void savePending(next);
          return next;
        });
        remember({ movie, liked: true });
        return;
      }
      const saved = library.quickAdd(movie).then(
        (list) => list.id,
        (error: unknown) => {
          mark(movie.movieId, null);
          toast(friendlyError(error, "Couldn't save that film."), { type: "error" });
          return undefined;
        },
      );
      remember({ movie, liked: true, saved });
    },
    [user, library, toast],
  );

  const pass = useCallback((movie: MovieSnapshot) => {
    mark(movie.movieId, false);
    setDiscarded((current) => {
      const next = [...current.filter((id) => id !== movie.movieId), movie.movieId];
      void saveDiscarded(next);
      return next;
    });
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
      setDiscarded((current) => {
        const next = current.filter((id) => id !== movie.movieId);
        void saveDiscarded(next);
        return next;
      });
    } else if (last.saved) {
      void last.saved.then((listId) => {
        if (listId) return library.removeFromList(movie, listId).catch(() => toast("Couldn't take it off your watchlist.", { type: "error" }));
      });
    } else {
      setPending((current) => {
        const next = current.filter((m) => m.movieId !== movie.movieId);
        void savePending(next);
        return next;
      });
    }
  }, [history, library, toast]);

  // Signed in with films swiped right before: save them to the watchlist now.
  const flushing = useRef(false);
  useEffect(() => {
    if (!user || !library.ready || !pending.length || flushing.current) return;
    flushing.current = true;
    const movies = pending;
    void (async () => {
      let added = 0;
      let list = "";
      let failed = false;
      const left: MovieSnapshot[] = [];
      for (const movie of movies) {
        // After a failure, leave the rest for next time.
        if (failed) left.push(movie);
        else if (!library.isSaved(movie.movieId)) {
          try {
            list = (await library.quickAdd(movie)).name;
            added += 1;
          } catch {
            failed = true;
            left.push(movie);
          }
        }
      }
      setPending(left);
      await savePending(left);
      if (added) toast(`Saved the ${added === 1 ? "film" : `${added} films`} you swiped right on to ${list || "your watchlist"}`);
      flushing.current = false;
    })();
  }, [user, library, pending, toast]);

  return { loaded, isDecided, like, pass, undo, canUndo: history.length > 0, keptOnDevice: pending.length, signedIn: !!user };
}
