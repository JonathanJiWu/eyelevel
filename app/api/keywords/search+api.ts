import { CACHE, handle, json, parseLookupQuery } from "@/src/server/http";
import { searchKeywords } from "@/src/server/lookups";

/** Find themes, movements and styles (TMDB keywords): GET /api/keywords/search?q=noir */
export function GET(request: Request) {
  return handle(request, async (url) => json({ results: await searchKeywords(parseLookupQuery(url)) }, { cache: CACHE.details }));
}
