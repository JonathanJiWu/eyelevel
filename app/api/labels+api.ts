import { CACHE, handle, json, parseIdList } from "@/src/server/http";
import { getLabels } from "@/src/server/lookups";

/** Names for ids in a filter URL: GET /api/labels?people=525&keywords=207268&companies=41077 */
export function GET(request: Request) {
  return handle(request, async (url) => {
    const ids = {
      people: parseIdList(url.searchParams.get("people"), "people", 5),
      keywords: parseIdList(url.searchParams.get("keywords"), "keywords", 5),
      companies: parseIdList(url.searchParams.get("companies"), "companies", 5),
    };
    return json(await getLabels(ids), { cache: CACHE.reference });
  });
}
