import { defaultFilters } from "@/src/lib/filters";
import { discoverMovies } from "@/src/server/movies";

/** Discover queries sent upstream, by origin country. */
const mockCalls: { country: unknown; page: unknown }[] = [];

// A TMDB that over-counts one query: France reports 400 pages but only page 1
// has films (TMDB's counts can include entries it later filters out).
jest.mock("@/src/server/tmdb", () => {
  const actual = jest.requireActual("@/src/server/tmdb");
  const film = (id: number, popularity: number) => ({ id, title: `Film ${id}`, release_date: "2001-01-01", popularity, genre_ids: [], vote_average: 7, vote_count: 100 });
  return {
    ...actual,
    tmdbGet: jest.fn(async (path: string, params: Record<string, unknown>) => {
      if (path !== "/discover/movie") throw new Error(`unexpected ${path}`);
      mockCalls.push({ country: params.with_origin_country, page: params.page });
      if (params.with_origin_country === "FR") {
        return params.page === 1
          ? { page: 1, total_pages: 400, total_results: 8000, results: [film(1, 90), film(2, 50), film(3, 10)] }
          : { page: params.page, total_pages: 400, total_results: 8000, results: [] };
      }
      // Italy shares film 2 with France (a co-production).
      return { page: 1, total_pages: 1, total_results: 3, results: [film(4, 70), film(2, 50), film(5, 5)] };
    }),
  };
});

describe("merged discover queries", () => {
  it("merges in order without duplicates, and stops at an empty page instead of reading every counted page", async () => {
    const result = await discoverMovies({ ...defaultFilters(), countries: ["FR", "IT"] }, 1);
    expect(result.results.map((m) => m.id)).toEqual([1, 4, 2, 3, 5]);
    expect(result.nextStart).toBeNull();
    expect(result.totalResults).toBe(5);
    expect(result.estimatedTotal).toBe(false);
    const frenchPages = mockCalls.filter((c) => c.country === "FR").map((c) => c.page);
    expect(frenchPages).toEqual([1, 2]);
  });
});
