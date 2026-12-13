import { BadRequestError, CACHE, handle, json, spendImportBudget } from "@/src/server/http";
import { matchFilms, parseMatchBody } from "@/src/server/imports";

/**
 * Finds the films of an IMDb or Letterboxd export in the movie database:
 *   POST /api/import/match  { films: [{ key, imdbId?, title?, year? }] }   (≤ 50)
 * → { matches: { [key]: film | null }, complete }
 * `null`: no such film. When some lookups fail they're left out and
 * `complete` is false, so the client can ask about them again.
 */
export function POST(request: Request) {
  return handle(request, async () => {
    if (!(request.headers.get("content-type") ?? "").includes("application/json")) throw new BadRequestError("Send JSON.");
    const text = await request.text();
    if (text.length > 64_000) throw new BadRequestError("That request is too large.");
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new BadRequestError("That isn't valid JSON.");
    }
    const films = parseMatchBody(body);
    if (typeof films === "string") throw new BadRequestError(films);
    spendImportBudget(request, films.length);
    return json(await matchFilms(films), { cache: CACHE.none });
  });
}
