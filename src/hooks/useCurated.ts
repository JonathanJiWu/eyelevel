/** Curated lenses and filter suggestions (fetched once per session). */
import { useEffect, useState } from "react";
import { lookupApi } from "@/src/lib/api";
import type { FilterSuggestions, Lens } from "@/src/types/movies";

let cached: { lenses: Lens[]; suggestions: FilterSuggestions } | null = null;

export function useCurated() {
  const [data, setData] = useState(cached);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (cached || typeof window === "undefined") return;
    let cancelled = false;
    lookupApi.curated().then(
      (result) => {
        cached = result;
        if (!cancelled) setData(result);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return {
    lenses: data?.lenses ?? [],
    suggestions: data?.suggestions ?? { themes: [], studios: [] },
    /** True until the lenses arrive (or can't be fetched), so their space can be held. */
    loading: !data && !failed,
  };
}
