import { CACHE, handle, json, parseLookupQuery } from "@/src/server/http";
import { searchCompanies } from "@/src/server/lookups";

/** Find studios and production companies: GET /api/companies/search?q=a24 */
export function GET(request: Request) {
  return handle(request, async (url) => json({ results: await searchCompanies(parseLookupQuery(url)) }, { cache: CACHE.details }));
}
