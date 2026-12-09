import { CACHE, handle, json, parseRegion } from "@/src/server/http";
import { getWatchProviders } from "@/src/server/watch";

/** Streaming services and stores in a country, most prominent first: GET /api/watch/providers?region=US */
export function GET(request: Request) {
  return handle(request, async (url) => {
    const region = parseRegion(url.searchParams.get("region"));
    return json(await getWatchProviders(region), { cache: CACHE.reference });
  });
}
