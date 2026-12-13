import { parseFilters } from "@/src/lib/filters";
import { CACHE, handle, json, parsePage, parseStart } from "@/src/server/http";
import { discoverMovies, MAX_DISCOVER_START } from "@/src/server/movies";

/**
 * Browse movies with combinable filters:
 *   GET /api/movies/discover?genres=28,12&yearFrom=1990&sort=rating&page=2
 * List filters take several values: language=en,ja,zh matches any of them.
 * When the response has a `nextStart` (people filters, a collection, or
 * values that need several TMDB queries such as country=FR,IT), pass it as
 * `start` to continue.
 */
export function GET(request: Request) {
  return handle(request, async (url) => {
    const page = parsePage(url.searchParams.get("page"));
    const start = parseStart(url.searchParams.get("start"), MAX_DISCOVER_START);
    const filters = parseFilters(url.searchParams, { strict: true });
    return json(await discoverMovies(filters, page, start), { cache: CACHE.list });
  });
}
