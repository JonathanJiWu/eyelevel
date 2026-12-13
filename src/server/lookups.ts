/**
 * Lookups behind the cinephile filters: find people, themes (TMDB keywords)
 * and studios by name, list countries, name the ids in a filter URL, and the
 * curated lenses and suggestions (resolved from names to TMDB ids).
 */
import { LENS_DEFINITIONS, STUDIO_SUGGESTIONS, THEME_SUGGESTIONS } from "@/src/server/lenses";
import type { CompanyResult, Country, FilterLabels, FilterSuggestions, KeywordResult, Lens, PersonResult } from "@/src/types/movies";
import { toCompanyResults, toCountries, toKeywordResults, toNamed, toPeopleResults } from "./normalize";
import { tmdbGet, TmdbError, TTL } from "./tmdb";

export async function searchPeople(query: string): Promise<PersonResult[]> {
  return toPeopleResults(await tmdbGet("/search/person", { query, include_adult: false }, TTL.list));
}

export async function searchKeywords(query: string): Promise<KeywordResult[]> {
  return toKeywordResults(await tmdbGet("/search/keyword", { query, language: null }, TTL.details), query);
}

export async function searchCompanies(query: string): Promise<CompanyResult[]> {
  return toCompanyResults(await tmdbGet("/search/company", { query, language: null }, TTL.details), query);
}

export const FALLBACK_COUNTRIES: Country[] = [
  ["AR", "Argentina"], ["AU", "Australia"], ["AT", "Austria"], ["BE", "Belgium"], ["BR", "Brazil"], ["CA", "Canada"],
  ["CL", "Chile"], ["CN", "China"], ["CO", "Colombia"], ["CZ", "Czech Republic"], ["DK", "Denmark"], ["EG", "Egypt"],
  ["FI", "Finland"], ["FR", "France"], ["DE", "Germany"], ["GR", "Greece"], ["HK", "Hong Kong"], ["HU", "Hungary"],
  ["IN", "India"], ["ID", "Indonesia"], ["IR", "Iran"], ["IE", "Ireland"], ["IL", "Israel"], ["IT", "Italy"],
  ["JP", "Japan"], ["MX", "Mexico"], ["NL", "Netherlands"], ["NZ", "New Zealand"], ["NG", "Nigeria"], ["NO", "Norway"],
  ["PH", "Philippines"], ["PL", "Poland"], ["PT", "Portugal"], ["RO", "Romania"], ["RU", "Russia"], ["SN", "Senegal"],
  ["KR", "South Korea"], ["ES", "Spain"], ["SE", "Sweden"], ["CH", "Switzerland"], ["TW", "Taiwan"], ["TH", "Thailand"],
  ["TR", "Turkey"], ["GB", "United Kingdom"], ["US", "United States of America"],
].map(([code, name]) => ({ code, name }));

/** Countries of origin, with a built-in fallback if TMDB is unavailable. */
export async function getCountries(): Promise<{ countries: Country[]; fallback: boolean }> {
  try {
    const countries = toCountries(await tmdbGet("/configuration/countries", { language: null }, TTL.reference));
    if (countries.length) return { countries, fallback: false };
  } catch (error) {
    console.warn("[lookups] country list unavailable, using fallback:", (error as Error).message);
  }
  return { countries: FALLBACK_COUNTRIES, fallback: true };
}

/** Names for the people, themes and studios in a filter URL. Unknown ids are left out. */
export async function getLabels(ids: { people: number[]; keywords: number[]; companies: number[] }): Promise<FilterLabels> {
  const named = async (path: string) => {
    try {
      return toNamed(await tmdbGet(path, { language: null }, TTL.reference));
    } catch (error) {
      if (error instanceof TmdbError && error.status === 404) return null;
      throw error;
    }
  };
  const [people, keywords, companies] = await Promise.all([
    Promise.all(ids.people.map((id) => named(`/person/${id}`))),
    Promise.all(ids.keywords.map((id) => named(`/keyword/${id}`))),
    Promise.all(ids.companies.map((id) => named(`/company/${id}`))),
  ]);
  const labels: FilterLabels = { people: {}, keywords: {}, companies: {} };
  ids.people.forEach((id, i) => {
    if (people[i]) labels.people[id] = people[i]!;
  });
  ids.keywords.forEach((id, i) => {
    if (keywords[i]) labels.keywords[id] = keywords[i]!.name;
  });
  ids.companies.forEach((id, i) => {
    if (companies[i]) labels.companies[id] = companies[i]!.name;
  });
  return labels;
}

/** How many films TMDB lists for a theme or studio. */
async function filmCount(param: "with_keywords" | "with_companies", id: number): Promise<number> {
  const raw = await tmdbGet<{ total_results?: unknown }>("/discover/movie", { [param]: id, include_adult: false }, TTL.reference);
  return Number(raw.total_results) || 0;
}

/**
 * The result named exactly `name` (case-insensitive), if TMDB has one. TMDB
 * has namesakes (two studios called "A24", one of them with a single film),
 * so when several match, the one with the most films wins.
 */
async function named<T extends { id: number; name: string }>(results: T[], name: string, param: "with_keywords" | "with_companies"): Promise<T | null> {
  const exact = results.filter((r) => r.name.toLowerCase() === name.toLowerCase());
  if (exact.length < 2) return exact[0] ?? null;
  const counts = await Promise.all(exact.map((r) => filmCount(param, r.id)));
  return exact[counts.indexOf(Math.max(...counts))];
}

async function keywordNamed(name: string): Promise<KeywordResult | null> {
  return named(await searchKeywords(name), name, "with_keywords");
}
async function companyNamed(name: string): Promise<CompanyResult | null> {
  return named(await searchCompanies(name), name, "with_companies");
}

let curated: { value: { lenses: Lens[]; suggestions: FilterSuggestions }; expiresAt: number } | null = null;
let curatedInflight: Promise<{ lenses: Lens[]; suggestions: FilterSuggestions }> | null = null;

/** Test helper. */
export function __resetCurated() {
  curated = null;
  curatedInflight = null;
}

/**
 * Curated lenses and suggestions, with theme and studio names resolved to
 * TMDB ids. Anything TMDB doesn't know (by exact name) is left out, and so is
 * a lens any of whose names TMDB doesn't know. Cached for a day; failures are
 * not cached.
 */
export async function getCurated(): Promise<{ lenses: Lens[]; suggestions: FilterSuggestions }> {
  if (curated && curated.expiresAt > Date.now()) return curated.value;
  if (curatedInflight) return curatedInflight;
  curatedInflight = (async () => {
    const keywordNames = Array.from(new Set([...THEME_SUGGESTIONS, ...LENS_DEFINITIONS.flatMap((l) => l.keywords ?? [])]));
    const companyNames = Array.from(new Set([...STUDIO_SUGGESTIONS, ...LENS_DEFINITIONS.flatMap((l) => l.companies ?? [])]));
    const [keywords, companies] = await Promise.all([Promise.all(keywordNames.map(keywordNamed)), Promise.all(companyNames.map(companyNamed))]);
    const keywordId = new Map(keywordNames.map((name, i) => [name, keywords[i]]));
    const companyId = new Map(companyNames.map((name, i) => [name, companies[i]]));

    const lenses: Lens[] = [];
    for (const def of LENS_DEFINITIONS) {
      const params: Record<string, string> = { ...(def.params ?? {}) };
      if (def.keywords?.length) {
        const found = def.keywords.map((name) => keywordId.get(name));
        if (found.some((k) => !k)) continue;
        params.keywords = found.map((k) => k!.id).join(",");
      }
      if (def.companies?.length) {
        const found = def.companies.map((name) => companyId.get(name));
        if (found.some((c) => !c)) continue;
        params.companies = found.map((c) => c!.id).join(",");
      }
      lenses.push({ id: def.id, title: def.title, blurb: def.blurb, params });
    }
    const suggestions: FilterSuggestions = {
      themes: THEME_SUGGESTIONS.map((name) => keywordId.get(name)).filter((k): k is KeywordResult => !!k),
      studios: STUDIO_SUGGESTIONS.map((name) => companyId.get(name)).filter((c): c is CompanyResult => !!c),
    };
    const value = { lenses, suggestions };
    curated = { value, expiresAt: Date.now() + TTL.reference };
    return value;
  })();
  try {
    return await curatedInflight;
  } finally {
    curatedInflight = null;
  }
}
