/** The playable trailers of one film, best first (see moviesApi.trailers). */
import { useCallback, useEffect, useState } from "react";
import { moviesApi } from "@/src/lib/api";
import type { TrailerCandidate } from "@/src/types/movies";

type State = { movieId: number | null; status: "loading" | "ready" | "error"; trailers: TrailerCandidate[] };
const NONE: TrailerCandidate[] = [];

export function useTrailers(movieId: number | null) {
  const [state, setState] = useState<State>({ movieId: null, status: "loading", trailers: NONE });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (movieId === null) return;
    const controller = new AbortController();
    moviesApi.trailers(movieId, controller.signal).then(
      (list) => setState({ movieId, status: "ready", trailers: list.trailers }),
      (error) => {
        if (!controller.signal.aborted && (error as Error)?.name !== "AbortError") setState({ movieId, status: "error", trailers: NONE });
      },
    );
    return () => controller.abort();
  }, [movieId, attempt]);
  const retry = useCallback(() => {
    setState((current) => ({ ...current, status: "loading" }));
    setAttempt((n) => n + 1);
  }, []);
  if (movieId === null) return { status: "idle" as const, trailers: NONE, retry };
  // A state left over from another film (or a retry in flight) counts as loading.
  if (state.movieId !== movieId) return { status: "loading" as const, trailers: NONE, retry };
  return { status: state.status, trailers: state.trailers, retry };
}
