import { PERSON_ROLES, type PersonRole } from "@/src/lib/filters";
import { BadRequestError, CACHE, handle, json, parsePersonId } from "@/src/server/http";
import { personFilmography } from "@/src/server/movies";
import { TmdbError } from "@/src/server/tmdb";

const ROLES = new Set<string>(PERSON_ROLES.map((r) => r.key));

/**
 * The films a person made in a role (from their filmography), for the "who
 * made it" filter on lists the server doesn't hold, such as friends' watchlists:
 *   GET /api/people/525/films?role=director     (role defaults to any)
 * → { id, role, ids: [movie ids] }
 */
export function GET(request: Request, params: Record<string, string>) {
  return handle(request, async (url) => {
    const id = parsePersonId(params?.id);
    const raw = url.searchParams.get("role") || "any";
    if (!ROLES.has(raw)) throw new BadRequestError(`"role" must be one of: ${[...ROLES].join(", ")}.`);
    const role = raw as PersonRole;
    const films = await personFilmography({ id, role }).catch((error) => {
      // Someone TMDB doesn't know made no films.
      if (error instanceof TmdbError && error.status === 404) return [];
      throw error;
    });
    return json({ id, role, ids: films.map((m) => m.id) }, { cache: CACHE.details });
  });
}
