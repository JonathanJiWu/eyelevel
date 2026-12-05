import { CACHE, handle, json, parseLookupQuery } from "@/src/server/http";
import { searchPeople } from "@/src/server/lookups";

/** Find directors, actors, cinematographers…: GET /api/people/search?q=varda */
export function GET(request: Request) {
  return handle(request, async (url) => json({ results: await searchPeople(parseLookupQuery(url)) }, { cache: CACHE.list }));
}
