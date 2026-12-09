import { CACHE, handle, json } from "@/src/server/http";
import { getWatchRegions } from "@/src/server/watch";

/** Countries with streaming availability data: GET /api/watch/regions */
export function GET(request: Request) {
  return handle(request, async () => {
    const { regions, fallback } = await getWatchRegions();
    return json({ regions, fallback }, { cache: fallback ? CACHE.list : CACHE.reference });
  });
}
