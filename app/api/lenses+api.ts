import { CACHE, handle, json } from "@/src/server/http";
import { LENS_DEFINITIONS } from "@/src/server/lenses";
import { getCurated } from "@/src/server/lookups";

/**
 * Curated lenses (one-tap filter presets) and theme / studio suggestions:
 * GET /api/lenses. If TMDB can't resolve names right now, the lenses that
 * need no lookups are still returned.
 */
export function GET(request: Request) {
  return handle(request, async () => {
    try {
      return json(await getCurated(), { cache: CACHE.reference });
    } catch (error) {
      console.warn("[lenses] could not resolve curated lenses:", (error as Error).message);
      const lenses = LENS_DEFINITIONS.filter((l) => !l.keywords && !l.companies).map((l) => ({ id: l.id, title: l.title, blurb: l.blurb, params: l.params ?? {} }));
      return json({ lenses, suggestions: { themes: [], studios: [] } }, { cache: CACHE.list });
    }
  });
}
