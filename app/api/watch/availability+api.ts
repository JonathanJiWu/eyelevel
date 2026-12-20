import { BadRequestError, CACHE, handle, json, parseIdList, parseRegion, spendFactsBudget } from "@/src/server/http";
import { countUncachedOffers, getAvailabilityBatch, isWatchRegion, MAX_AVAILABILITY_IDS } from "@/src/server/watch";

/**
 * Where movies can be watched in a country (JustWatch data via TMDB):
 *   GET /api/watch/availability?region=US&ids=27205,843
 * → { region, availability: { "27205": { stream, free, rent, buy, link } | null }, complete }
 * `null` means TMDB doesn't know the movie. When some lookups fail they are
 * left out, `complete` is false and the response isn't cached. Each movie
 * that must be looked up spends one of the client's per-film budget, as film
 * facts do, so one client can't turn requests into a flood of TMDB calls.
 */
export function GET(request: Request) {
  return handle(request, async (url) => {
    const region = parseRegion(url.searchParams.get("region"));
    const ids = parseIdList(url.searchParams.get("ids"), "ids", MAX_AVAILABILITY_IDS);
    if (!ids.length) throw new BadRequestError('"ids" is required: comma-separated movie ids.');
    if (await isWatchRegion(region)) spendFactsBudget(request, countUncachedOffers(ids, region));
    const result = await getAvailabilityBatch(ids, region);
    return json(result, { cache: result.complete ? CACHE.details : CACHE.none });
  });
}
