import { BadRequestError, CACHE, handle, json, parseIdList, spendFactsBudget } from "@/src/server/http";
import { countUncachedFacts, getFactsBatch, MAX_FACTS_IDS } from "@/src/server/movies";

/**
 * Films' summaries and filterable facts (every genre, rating and votes,
 * runtime, US age rating, themes, studios, countries of origin):
 *   GET /api/movies/facts?ids=27205,843
 * → { facts: { "27205": FilmFacts | null }, complete }
 * `null` means TMDB doesn't know the film. When some lookups fail they are
 * left out, `complete` is false and the response isn't cached.
 */
export function GET(request: Request) {
  return handle(request, async (url) => {
    const ids = parseIdList(url.searchParams.get("ids"), "ids", MAX_FACTS_IDS);
    if (!ids.length) throw new BadRequestError('"ids" is required: comma-separated movie ids.');
    spendFactsBudget(request, countUncachedFacts(ids));
    const result = await getFactsBatch(ids);
    return json(result, { cache: result.complete ? CACHE.details : CACHE.none });
  });
}
