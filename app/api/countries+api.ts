import { CACHE, handle, json } from "@/src/server/http";
import { getCountries } from "@/src/server/lookups";

/** Countries of origin for the filter: GET /api/countries */
export function GET(request: Request) {
  return handle(request, async () => {
    const { countries, fallback } = await getCountries();
    return json({ countries, fallback }, { cache: fallback ? CACHE.list : CACHE.reference });
  });
}
