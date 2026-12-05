import { parseFilters } from "@/src/lib/filters";
import { CACHE, handle, json, parsePage, parseStart } from "@/src/server/http";
import { discoverMovies, MAX_SEARCH_START } from "@/src/server/movies";

/**
 * Browse movies with combinable filters:
 *   GET /api/movies/discover?genres=28,12&yearFrom=1990&sort=rating&page=2
 * With people filters (e.g. people=525-director) results are paged by cursor:
 * pass the response's `nextStart` as `start`.
 */
export function GET(request: Request) {
  return handle(request, async (url) => {
    const page = parsePage(url.searchParams.get("page"));
    const start = parseStart(url.searchParams.get("start"), MAX_SEARCH_START);
    const filters = parseFilters(url.searchParams, { strict: true });
    return json(await discoverMovies(filters, page, start), { cache: CACHE.list });
  });
}
