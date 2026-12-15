import { BadRequestError, CACHE, handle, json, parseIdList, spendFactsBudget } from "@/src/server/http";
import { getRecommendations, MAX_RECOMMENDATION_SEEDS } from "@/src/server/movies";

/**
 * Films suggested by several seed films at once, strongest first:
 *   GET /api/movies/recommendations?ids=27205,843   (≤ 20 seeds, the ones that matter most first)
 * → { results: [{ ...movie, because: [seed ids] }], complete }
 * Seeds whose lookup failed are skipped, `complete` is false and the
 * response isn't cached.
 */
export function GET(request: Request) {
  return handle(request, async (url) => {
    const ids = parseIdList(url.searchParams.get("ids"), "ids", MAX_RECOMMENDATION_SEEDS);
    if (!ids.length) throw new BadRequestError('"ids" is required: comma-separated movie ids.');
    spendFactsBudget(request, ids.length);
    const result = await getRecommendations(ids);
    return json(result, { cache: result.complete ? CACHE.details : CACHE.none });
  });
}
