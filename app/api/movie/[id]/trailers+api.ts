import { CACHE, handle, json, parseMovieId } from "@/src/server/http";
import { getTrailers } from "@/src/server/trailers";
import type { TrailerList } from "@/src/types/movies";

/** A film's YouTube trailers, best first: GET /api/movie/603/trailers */
export function GET(request: Request, params: Record<string, string>) {
  return handle(request, async () => {
    const id = parseMovieId(params?.id);
    const { trailers, cacheable } = await getTrailers(id);
    const body: TrailerList = { trailers };
    return json(body, { cache: trailers.length ? CACHE.trailersFound : cacheable ? CACHE.trailersNone : CACHE.none });
  });
}
