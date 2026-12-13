/**
 * Cinephile filters end to end through the real API routes, against the mock
 * TMDB server: filmographies by role, themes, studios, countries, obscurity,
 * the lookup endpoints, labels and curated lenses.
 */
import type { Server } from "http";
import type { AddressInfo } from "net";
import { GET as companiesRoute } from "@/app/api/companies/search+api";
import { GET as countriesRoute } from "@/app/api/countries+api";
import { GET as keywordsRoute } from "@/app/api/keywords/search+api";
import { GET as labelsRoute } from "@/app/api/labels+api";
import { GET as lensesRoute } from "@/app/api/lenses+api";
import { GET as discoverRoute } from "@/app/api/movies/discover+api";
import { GET as searchRoute } from "@/app/api/movies/search+api";
import { GET as peopleRoute } from "@/app/api/people/search+api";
import { COLLECTIONS } from "@/src/lib/collections";
import { parseFilters } from "@/src/lib/filters";
import { __resetRateLimits } from "@/src/server/http";
import { __resetCurated } from "@/src/server/lookups";
import { __resetMovieCaches } from "@/src/server/movies";
import { __tmdbInternals } from "@/src/server/tmdb";
import type { CompanyResult, Country, FilterLabels, FilterSuggestions, KeywordResult, Lens, MoviePage, PersonResult } from "@/src/types/movies";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const mock = require("../../scripts/mock-tmdb.js") as { startMockTmdb: (port?: number) => Promise<Server>; MOVIES: { id: number }[]; LISTED: { id: number }[] };
const { startMockTmdb } = mock;
/** Every film the mock TMDB has, including those only reachable by id. */
const KNOWN = new Set([...mock.MOVIES, ...mock.LISTED].map((m) => m.id));

let server: Server;
let base: string;

const req = (path: string) => new Request(`http://localhost${path}`);
const json = async <T>(res: Response) => (await res.json()) as T;
const titles = (page: MoviePage) => page.results.map((m) => m.title).sort();

/** Every result of a cursor-paged (or page-numbered) listing. */
async function collect(route: (r: Request) => Promise<Response> | Response, path: string) {
  const results: MoviePage["results"] = [];
  let start: number | null | undefined = 0;
  let page = 1;
  let last: MoviePage;
  do {
    const sep = path.includes("?") ? "&" : "?";
    const res = await route(req(`${path}${sep}page=${page}${start ? `&start=${start}` : ""}`));
    expect(res.status).toBe(200);
    last = await json<MoviePage>(res);
    results.push(...last.results);
    start = last.nextStart;
    page++;
  } while ((last.nextStart != null || (last.nextStart === undefined && last.page < last.totalPages)) && page < 40);
  return results;
}

beforeAll(async () => {
  server = await startMockTmdb(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(async () => {
  process.env.TMDB_API_BASE_URL = `${base}/3`;
  process.env.TMDB_API_KEY = "test-key";
  delete process.env.TMDB_READ_ACCESS_TOKEN;
  process.env.TMDB_MAX_RETRIES = "0";
  __tmdbInternals.clear();
  __resetMovieCaches();
  __resetCurated();
  __resetRateLimits();
  await fetch(`${base}/__reset`);
});

describe("filmographies by role", () => {
  it("finds the films a person directed, and only those", async () => {
    const directed = await collect(discoverRoute, "/api/movies/discover?people=525-director");
    expect(directed.map((m) => m.title).sort()).toEqual(["Inception", "Interstellar", "Memento", "Oppenheimer", "The Dark Knight", "The Prestige"]);
    // The same person as cinematographer: none. A cinematographer's own credits: theirs.
    expect(await collect(discoverRoute, "/api/movies/discover?people=525-cinematography")).toEqual([]);
    const shot = await collect(discoverRoute, "/api/movies/discover?people=11114-cinematography");
    expect(shot.map((m) => m.title).sort()).toEqual(["Inception", "Memento", "The Dark Knight", "The Prestige"]);
  });

  it("intersects several people and combines with other filters, search and sorting", async () => {
    const together = await collect(discoverRoute, "/api/movies/discover?people=525-director,2037-cast");
    expect(together.map((m) => m.title).sort()).toEqual(["Inception", "Oppenheimer", "The Dark Knight"]);

    const scifi = await collect(discoverRoute, "/api/movies/discover?people=525-director&genres=878");
    expect(scifi.map((m) => m.title).sort()).toEqual(["Inception", "Interstellar", "The Prestige"]);

    const long = await collect(discoverRoute, "/api/movies/discover?people=525-director&runtime=long");
    expect(long.map((m) => m.title).sort()).toEqual(["Interstellar", "Oppenheimer", "The Dark Knight"]);

    const chronological = await collect(discoverRoute, "/api/movies/discover?people=525-director&sort=oldest");
    expect(chronological.map((m) => m.year)).toEqual([...chronological.map((m) => m.year)].sort());

    const searched = await collect(searchRoute, "/api/movies/search?q=dark&people=525-director");
    expect(searched.map((m) => m.title)).toEqual(["The Dark Knight"]);
  });

  it("pages filmographies by cursor and rejects unknown roles", async () => {
    const first = await json<MoviePage>(await discoverRoute(req("/api/movies/discover?people=525-director")));
    expect(first.nextStart).toBeNull();
    expect(first.totalResults).toBe(6);
    expect((await discoverRoute(req("/api/movies/discover?people=525-auteur"))).status).toBe(400);
    expect((await discoverRoute(req("/api/movies/discover?people=1-cast,2-cast,3-cast,4-cast"))).status).toBe(400);
  });
});

describe("themes, studios, countries and obscurity", () => {
  it("browses by theme, studio and country of origin", async () => {
    const neoNoir = await collect(discoverRoute, "/api/movies/discover?keywords=207268");
    expect(neoNoir.map((m) => m.title)).toEqual(expect.arrayContaining(["Blade Runner", "Memento", "Pulp Fiction"]));
    const a24 = await collect(discoverRoute, "/api/movies/discover?companies=41077");
    expect(a24.map((m) => m.title).sort()).toEqual(["Everything Everywhere All at Once", "Hereditary", "Lady Bird", "Midsommar", "Moonlight"]);
    const korean = await collect(discoverRoute, "/api/movies/discover?country=KR&ratingMin=8");
    expect(korean.map((m) => m.title)).toEqual(expect.arrayContaining(["Parasite", "Oldboy", "Memories of Murder"]));
    for (const m of korean) expect(m.voteAverage).toBeGreaterThanOrEqual(8);
  });

  it("excludes genres and caps vote counts", async () => {
    const noAnimation = await collect(discoverRoute, "/api/movies/discover?companies=3,10342&exclude=16");
    expect(noAnimation).toEqual([]); // Pixar and Ghibli only make animation
    const lesserKnown = await collect(discoverRoute, "/api/movies/discover?votesMax=1000&votesMin=10");
    expect(lesserKnown.length).toBeGreaterThan(0);
    for (const m of lesserKnown) expect(m.voteCount).toBeLessThanOrEqual(1000);
  });

  it("applies themes, studios and country to text search too", async () => {
    // Far down a broad search's results: found by following the cursor.
    const noir = await collect(searchRoute, "/api/movies/search?q=the&keywords=9807");
    expect(noir.map((m) => m.title)).toEqual(["The Third Man"]);
    const ghibli = await json<MoviePage>(await searchRoute(req("/api/movies/search?q=castle&companies=10342")));
    expect(titles(ghibli)).toEqual(["Howl's Moving Castle"]);
    const french = await collect(searchRoute, "/api/movies/search?q=the&country=FR");
    expect(french.map((m) => m.title)).toContain("The 400 Blows");
  });
});

describe("lookups", () => {
  it("finds people, themes and studios by name", async () => {
    const people = await json<{ results: PersonResult[] }>(await peopleRoute(req("/api/people/search?q=nolan")));
    expect(people.results[0]).toMatchObject({ id: 525, name: "Christopher Nolan", department: "Directing" });
    expect(people.results[0].knownFor.length).toBeGreaterThan(0);
    const themes = await json<{ results: KeywordResult[] }>(await keywordsRoute(req("/api/keywords/search?q=noir")));
    expect(themes.results.map((k) => k.name)).toEqual(expect.arrayContaining(["neo-noir", "film noir"]));
    const studios = await json<{ results: CompanyResult[] }>(await companiesRoute(req("/api/companies/search?q=ghibli")));
    expect(studios.results[0]).toMatchObject({ id: 10342, name: "Studio Ghibli", country: "JP" });
    expect((await peopleRoute(req("/api/people/search?q=a"))).status).toBe(400);
  });

  it("lists countries and names the ids in a filter URL", async () => {
    const { countries } = await json<{ countries: Country[] }>(await countriesRoute(req("/api/countries")));
    expect(countries).toEqual(expect.arrayContaining([{ code: "JP", name: "Japan" }]));
    const labels = await json<FilterLabels>(await labelsRoute(req("/api/labels?people=525,151&keywords=207268&companies=41077,999")));
    expect(labels.people["525"]).toEqual({ name: "Christopher Nolan", department: "Directing" });
    expect(labels.people["151"].name).toBe("Roger Deakins");
    expect(labels.keywords["207268"]).toBe("neo-noir");
    expect(labels.companies).toEqual({ "41077": "A24" });
    expect((await labelsRoute(req("/api/labels?people=abc"))).status).toBe(400);
    expect((await labelsRoute(req("/api/labels?keywords=1,2,3,4,5,6"))).status).toBe(400);
  });
});

describe("curated lenses", () => {
  it("resolves themes and studios to ids, and every lens is valid and finds films", async () => {
    const { lenses, suggestions } = await json<{ lenses: Lens[]; suggestions: FilterSuggestions }>(await lensesRoute(req("/api/lenses")));
    const byId = Object.fromEntries(lenses.map((l) => [l.id, l]));
    expect(byId["neo-noir"].params.keywords).toBe("207268");
    expect(byId["studio-ghibli"].params.companies).toBe("10342");
    expect(byId["a24"].params.companies).toBe("41077");
    expect(byId["hidden-gems"].params).toMatchObject({ votesMax: "1500", sort: "rating" });
    expect(byId["so-bad-its-good"].params).toEqual({ collection: "so-bad-its-good" });
    expect(byId["internet-hated-it"].params).toEqual({ ratingMax: "4.5", votesMin: "1000" });
    // Namesakes: of the two studios called "A24", the one with films.
    expect(byId["not-boring-arthouse"].params).toEqual({ ratingMin: "7", votesMin: "2000", companies: "41077,127929,43,10146,13184" });
    expect(suggestions.themes.map((t) => t.name)).toEqual(expect.arrayContaining(["neo-noir", "french new wave", "coming of age"]));
    expect(suggestions.studios.map((s) => s.name)).toEqual(expect.arrayContaining(["A24", "Studio Ghibli"]));
    expect(suggestions.studios.map((s) => s.name)).not.toContain("Neon"); // unknown to this TMDB: left out
    for (const lens of lenses) {
      expect(() => parseFilters(new URLSearchParams(lens.params), { strict: true })).not.toThrow();
      const page = await json<MoviePage>(await discoverRoute(req(`/api/movies/discover?${new URLSearchParams(lens.params)}`)));
      expect({ lens: lens.id, found: page.results.length > 0 }).toEqual({ lens: lens.id, found: true });
    }
    const hated = await collect(discoverRoute, `/api/movies/discover?${new URLSearchParams(byId["internet-hated-it"].params)}`);
    expect(hated.length).toBeGreaterThan(0);
    expect(hated.filter((m) => m.voteAverage > 4.5 || m.voteCount < 1000)).toEqual([]);
  });

  it("still offers the lenses that need no lookups when TMDB is down", async () => {
    await fetch(`${base}/__fail`);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const res = await lensesRoute(req("/api/lenses"));
    expect(res.status).toBe(200);
    const { lenses } = await json<{ lenses: Lens[] }>(res);
    expect(lenses.map((l) => l.id)).toEqual(expect.arrayContaining(["hidden-gems", "the-canon", "silent-era", "so-bad-its-good", "internet-hated-it"]));
    expect(lenses.map((l) => l.id)).not.toContain("neo-noir");
    expect(lenses.map((l) => l.id)).not.toContain("not-boring-arthouse");
    jest.restoreAllMocks();
  });
});

describe("collections", () => {
  const ids = (list: MoviePage["results"]) => list.map((m) => m.id);

  it("shows a collection's films in its own order, leaving out any TMDB doesn't have", async () => {
    const page = await json<MoviePage>(await discoverRoute(req("/api/movies/discover?collection=non-english-25")));
    // Bicycle Thieves, Tokyo Story, Seven Samurai, The 400 Blows, Breathless, In the Mood for Love, City of God, Parasite.
    expect(ids(page.results)).toEqual([5156, 18148, 346, 147, 269, 843, 598, 496243]);
    expect(page).toMatchObject({ totalResults: 8, nextStart: null, mode: "discover" });
    for (const collection of COLLECTIONS) {
      const films = await collect(discoverRoute, `/api/movies/discover?collection=${collection.id}`);
      expect({ collection: collection.id, films: ids(films) }).toEqual({ collection: collection.id, films: collection.films.filter((id) => KNOWN.has(id)) });
      expect(films.length).toBeGreaterThan(0);
    }
  });

  it("narrows a collection with other filters, sorts it, and searches within it", async () => {
    expect(ids(await collect(discoverRoute, "/api/movies/discover?collection=non-english-25&language=ja"))).toEqual([18148, 346]);
    expect(ids(await collect(discoverRoute, "/api/movies/discover?collection=non-english-25&runtime=short"))).toEqual([5156]);
    const best = await collect(discoverRoute, "/api/movies/discover?collection=non-english-25&sort=rating");
    expect(best).toHaveLength(8);
    expect(best.map((m) => m.voteAverage)).toEqual([...best.map((m) => m.voteAverage)].sort((a, b) => b - a));
    const directed = await collect(discoverRoute, "/api/movies/discover?collection=sequel-was-better&people=525-director");
    expect(directed.map((m) => m.title)).toEqual(["The Dark Knight"]);
    const searched = await collect(searchRoute, "/api/movies/search?q=samurai&collection=non-english-25");
    expect(searched.map((m) => m.title)).toEqual(["Seven Samurai"]);
  });

  it("looks each film up once, for its summary and its details together", async () => {
    await collect(discoverRoute, "/api/movies/discover?collection=non-english-25&runtime=short,long&certification=PG");
    await collect(discoverRoute, "/api/movies/discover?collection=non-english-25&sort=title");
    const stats = (await (await fetch(`${base}/__stats`)).json()) as { byPath: Record<string, number> };
    const lookups = Object.entries(stats.byPath).filter(([path]) => /^\/3\/movie\/\d+$/.test(path));
    expect(lookups).toHaveLength(25);
    expect(lookups.filter(([, count]) => count !== 1)).toEqual([]);
  });

  it("rejects collections it doesn't have", async () => {
    expect((await discoverRoute(req("/api/movies/discover?collection=nope"))).status).toBe(400);
  });
});
