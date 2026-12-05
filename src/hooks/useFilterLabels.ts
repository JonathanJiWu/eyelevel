/**
 * Names for the people, themes and studios in the current filters (their
 * ids live in the URL). Names already known (picked in the filter sheet, or
 * fetched before) are cached for the session; the rest come from /api/labels.
 */
import { useEffect, useMemo, useState } from "react";
import { lookupApi } from "@/src/lib/api";
import type { MovieFilters } from "@/src/lib/filters";

type Kind = "people" | "keywords" | "companies";
const known: Record<Kind, Map<number, string>> = { people: new Map(), keywords: new Map(), companies: new Map() };
const listeners = new Set<() => void>();

/** Remember a name picked in the UI, so its chip renders without a request. */
export function rememberLabel(kind: Kind, id: number, name: string) {
  if (known[kind].get(id) === name) return;
  known[kind].set(id, name);
  listeners.forEach((l) => l());
}

export function useFilterLabels(filters: MovieFilters) {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const listener = () => setVersion((v) => v + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const missing = useMemo(
    () => ({
      people: filters.people.map((p) => p.id).filter((id) => !known.people.has(id)),
      keywords: filters.keywords.filter((id) => !known.keywords.has(id)),
      companies: filters.companies.filter((id) => !known.companies.has(id)),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filters.people, filters.keywords, filters.companies, version],
  );
  const missingKey = JSON.stringify(missing);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!missing.people.length && !missing.keywords.length && !missing.companies.length) return;
    let cancelled = false;
    lookupApi
      .labels(missing)
      .then((labels) => {
        if (cancelled) return;
        for (const [id, value] of Object.entries(labels.people)) known.people.set(Number(id), value.name);
        for (const [id, name] of Object.entries(labels.keywords)) known.keywords.set(Number(id), name);
        for (const [id, name] of Object.entries(labels.companies)) known.companies.set(Number(id), name);
        listeners.forEach((l) => l());
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingKey]);

  return useMemo(
    () => ({
      person: (id: number) => known.people.get(id),
      keyword: (id: number) => known.keywords.get(id),
      company: (id: number) => known.companies.get(id),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version],
  );
}
