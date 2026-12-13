/**
 * API route tests: the real /api route handlers running against an
 * in-process mock TMDB server (scripts/mock-tmdb.js).
 */
import type { Server } from "http";
import type { AddressInfo } from "net";
import { GET as genresRoute } from "@/app/api/genres+api";
import { GET as healthRoute } from "@/app/api/health+api";
import { POST as importMatchRoute } from "@/app/api/import/match+api";
import { GET as languagesRoute } from "@/app/api/languages+api";
import { GET as detailsRoute } from "@/app/api/movie/[id]+api";
import { GET as discoverRoute } from "@/app/api/movies/discover+api";
import { GET as searchRoute } from "@/app/api/movies/search+api";
import { __resetRateLimits } from "@/src/server/http";
import { __resetMovieCaches, FACT_LOOKUP_BUDGET } from "@/src/server/movies";
import { __tmdbInternals } from "@/src/server/tmdb";
import type { MovieDetails, MoviePage } from "@/src/types/movies";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { startMockTmdb } = require("../../scripts/mock-tmdb.js") as { startMockTmdb: (port?: number) => Promise<Server> };

let server: Server;
let base: string;

const req = (path: string, headers: Record<string, string> = {}) => new Request(`http://localhost${path}`, { headers });
const json = async <T>(res: Response) => (await res.json()) as T;
const stats = async () => (await (await fetch(`${base}/__stats`)).json()) as { total: number; byPath: Record<string, number> };

beforeAll(async () => {
  server = await startMockTmdb(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(async () => {
  process.env.TMDB_API_BASE_URL = `${base}/3`;
  process.env.TMDB_API_KEY = "test-key";
  delete process.env.TMDB_READ_ACCESS_TOKEN;
  process.env.TMDB_MAX_RETRIES = "2";
  __tmdbInternals.clear();
  __resetMovieCaches();
  __resetRateLimits();
  await fetch(`${base}/__reset`);
});

/** Number of per-movie details requests the mock TMDB has served since the last reset. */
const detailLookups = async () =>
  Object.entries((await stats()).byPath)
    .filter(([path]) => /^\/3\/movie\/\d+$/.test(path))
    .reduce((n, [, count]) => n + count, 0);

/** Follow a filtered search's cursor to the end. */
async function collectSearch(path: string) {
  const results: MoviePage["results"] = [];
  let start: number | null | undefined = 0;
  let requests = 0;
  let last: MoviePage;
  do {
    const res = await searchRoute(req(`${path}&start=${start}`));
    expect(res.status).toBe(200);
    last = await json<MoviePage>(res);
    results.push(...last.results);
    start = last.nextStart;
    requests++;
  } while (start != null && requests < 40);
  return { results, requests, last };
}

/** Every page of a discover listing: by cursor when the response has one, otherwise by page number. */
async function collectDiscover(path: string) {
  const results: MoviePage["results"] = [];
  let next: { page: number; start?: number } | null = { page: 1 };
  let requests = 0;
  let last!: MoviePage;
  while (next && requests < 40) {
    const res = await discoverRoute(req(`${path}&page=${next.page}${next.start !== undefined ? `&start=${next.start}` : ""}`));
    expect(res.status).toBe(200);
    last = await json<MoviePage>(res);
    results.push(...last.results);
    requests++;
    const page: number = next.page;
    if (last.nextStart !== undefined) next = last.nextStart === null ? null : { page: page + 1, start: last.nextStart };
    else next = last.page < last.totalPages ? { page: page + 1 } : null;
  }
  return { results, requests, last };
}

/** Upstream discover requests the mock TMDB has served since the last reset. */
const discoverCalls = async () => (await stats()).byPath["/3/discover/movie"] ?? 0;

/** Every mock TMDB search result for a query, straight from the mock (all pages). */
async function upstreamSearch(query: string) {
  const all: { id: number; genre_ids: number[] }[] = [];
  for (let page = 1; ; page++) {
    const body = (await (await fetch(`${base}/3/search/movie?api_key=test-key&query=${query}&page=${page}`)).json()) as {
      results: { id: number; genre_ids: number[] }[];
      total_pages: number;
    };
    all.push(...body.results);
    if (page >= body.total_pages) break;
  }
  return all;
}

describe("GET /api/movies/discover", () => {
  it("returns normalized, paginated movies", async () => {
    const res = await discoverRoute(req("/api/movies/discover"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage");
    const body = await json<MoviePage>(res);
    expect(body.page).toBe(1);
    expect(body.results).toHaveLength(20);
    expect(body.totalPages).toBeGreaterThan(1);
    const m = body.results[0];
    expect(Object.keys(m).sort()).toEqual(
      ["id", "title", "originalTitle", "overview", "posterPath", "backdropPath", "releaseDate", "year", "genreIds", "voteAverage", "voteCount", "popularity", "originalLanguage"].sort(),
    );
  });

  it("applies combined filters together", async () => {
    const res = await discoverRoute(req("/api/movies/discover?genres=16&language=ja&yearFrom=2000&yearTo=2010&ratingMin=8"));
    const body = await json<MoviePage>(res);
    expect(body.results.length).toBeGreaterThan(0);
    for (const m of body.results) {
      expect(m.genreIds).toContain(16);
      expect(m.originalLanguage).toBe("ja");
      expect(m.year).toBeGreaterThanOrEqual(2000);
      expect(m.year).toBeLessThanOrEqual(2010);
      expect(m.voteAverage).toBeGreaterThanOrEqual(8);
    }
  });

  it("supports genre AND/OR, runtime and certification filters", async () => {
    const any = await json<MoviePage>(await discoverRoute(req("/api/movies/discover?genres=16,878")));
    const all = await json<MoviePage>(await discoverRoute(req("/api/movies/discover?genres=16,878&genreMode=all")));
    expect(all.totalResults).toBeLessThan(any.totalResults);
    for (const m of all.results) expect(m.genreIds).toEqual(expect.arrayContaining([16, 878]));
    const kids = await json<MoviePage>(await discoverRoute(req("/api/movies/discover?certification=G&runtime=short")));
    expect(kids.results.map((m) => m.title)).toEqual(expect.arrayContaining(["Toy Story", "The Lion King"]));
  });

  it("sorts by title and paginates without overlap", async () => {
    const p1 = await json<MoviePage>(await discoverRoute(req("/api/movies/discover?sort=title&page=1")));
    const p2 = await json<MoviePage>(await discoverRoute(req("/api/movies/discover?sort=title&page=2")));
    const titles = p1.results.map((m) => m.title.toLowerCase());
    expect([...titles].sort()).toEqual(titles);
    const ids = new Set(p1.results.map((m) => m.id));
    expect(p2.results.some((m) => ids.has(m.id))).toBe(false);
  });

  it("rejects invalid input with 400", async () => {
    for (const q of ["page=0", "page=abc", "page=501", "yearFrom=1700", "ratingMin=20", "language=english", "language=en,japanese", "decades=1975s", "sort=random"]) {
      const res = await discoverRoute(req(`/api/movies/discover?${q}`));
      expect(res.status).toBe(400);
      expect((await json<{ error: { code: string } }>(res)).error.code).toBe("invalid_request");
    }
  });

  it("matches any of several original languages in a single TMDB query", async () => {
    // English, Japanese or Mandarin comedies.
    const all = await collectDiscover("/api/movies/discover?genres=35&language=en,ja,zh");
    expect(new Set(all.results.map((m) => m.originalLanguage))).toEqual(new Set(["en", "ja", "zh"]));
    for (const m of all.results) expect(m.genreIds).toContain(35);
    const titles = all.results.map((m) => m.title);
    expect(titles).toEqual(expect.arrayContaining(["Forrest Gump", "Tampopo", "Eat Drink Man Woman"]));
    expect(titles).not.toContain("Parasite"); // a Korean comedy
    expect(all.last.nextStart).toBeUndefined(); // page-numbered: one query
    expect(await discoverCalls()).toBe(all.requests);
  });

  it("merges the queries for several countries in popularity order, each film once", async () => {
    const both = await collectDiscover("/api/movies/discover?country=FR,IT");
    const france = await collectDiscover("/api/movies/discover?country=FR");
    const italy = await collectDiscover("/api/movies/discover?country=IT");
    const ids = both.results.map((m) => m.id);
    expect(both.requests).toBeGreaterThan(1); // paged by cursor
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(ids)).toEqual(new Set([...france.results, ...italy.results].map((m) => m.id)));
    expect(ids).toContain(11216); // Cinema Paradiso, made in Italy and France: listed once
    const popularity = both.results.map((m) => m.popularity);
    expect(popularity).toEqual([...popularity].sort((a, b) => b - a));
    // Summed counts include the shared film twice until every page is in; then the count is exact.
    expect(both.last.totalResults).toBe(ids.length);
    expect(both.last.estimatedTotal).toBe(false);
  });

  it("matches separate decades, age ratings and lengths by merging queries in the chosen order", async () => {
    const decades = await collectDiscover("/api/movies/discover?decades=1970s,1990s&sort=oldest");
    expect(decades.results.length).toBeGreaterThan(20);
    for (const m of decades.results) expect((m.year! >= 1970 && m.year! <= 1979) || (m.year! >= 1990 && m.year! <= 1999)).toBe(true);
    expect(decades.results.map((m) => m.title)).toEqual(expect.arrayContaining(["The Godfather", "Pulp Fiction"]));
    const dates = decades.results.map((m) => m.releaseDate!);
    expect(dates).toEqual([...dates].sort());

    const ratings = await collectDiscover("/api/movies/discover?certification=G,NC-17&sort=rating");
    const g = await collectDiscover("/api/movies/discover?certification=G&sort=rating");
    const nc17 = await collectDiscover("/api/movies/discover?certification=NC-17&sort=rating");
    expect(new Set(ratings.results.map((m) => m.id))).toEqual(new Set([...g.results, ...nc17.results].map((m) => m.id)));
    const scores = ratings.results.map((m) => m.voteAverage);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));

    const lengths = await collectDiscover("/api/movies/discover?runtime=short,long&genres=18");
    const short = await collectDiscover("/api/movies/discover?runtime=short&genres=18");
    const long = await collectDiscover("/api/movies/discover?runtime=long&genres=18");
    expect(new Set(lengths.results.map((m) => m.id))).toEqual(new Set([...short.results, ...long.results].map((m) => m.id)));
    expect(lengths.results.length).toBe(short.results.length + long.results.length);
  });

  it("keeps adjacent decades and lengths in one query", async () => {
    const decades = await json<MoviePage>(await discoverRoute(req("/api/movies/discover?decades=1970s,1980s")));
    const range = await json<MoviePage>(await discoverRoute(req("/api/movies/discover?yearFrom=1970&yearTo=1989")));
    expect(decades.nextStart).toBeUndefined();
    expect(decades.results.map((m) => m.id)).toEqual(range.results.map((m) => m.id));
    const lengths = await json<MoviePage>(await discoverRoute(req("/api/movies/discover?runtime=medium,long")));
    expect(lengths.nextStart).toBeUndefined();
    // Every length is no length filter at all.
    const every = await json<MoviePage>(await discoverRoute(req("/api/movies/discover?runtime=short,medium,long")));
    const none = await json<MoviePage>(await discoverRoute(req("/api/movies/discover")));
    expect(every.totalResults).toBe(none.totalResults);
  });

  it("returns nothing for decades outside the year range, and refuses too many separate queries", async () => {
    const before = await discoverCalls();
    const empty = await json<MoviePage>(await discoverRoute(req("/api/movies/discover?decades=1970s&yearFrom=2000")));
    expect(empty.results).toEqual([]);
    expect(empty.totalResults).toBe(0);
    expect(await discoverCalls()).toBe(before);
    // 5 countries × 3 age ratings × 2 separate decades = 30 queries.
    const res = await discoverRoute(req("/api/movies/discover?country=US,GB,FR,IT,JP&certification=G,PG,R&decades=1950s,1970s"));
    expect(res.status).toBe(400);
    expect((await json<{ error: { message: string } }>(res)).error.message).toMatch(/too broad/);
  });
});

describe("GET /api/movies/search", () => {
  it("finds partial titles", async () => {
    const body = await json<MoviePage>(await searchRoute(req("/api/movies/search?q=godfath")));
    expect(body.mode).toBe("search");
    expect(body.results.map((m) => m.title)).toEqual(expect.arrayContaining(["The Godfather", "The Godfather Part II"]));
  });

  it("tolerates spelling mistakes", async () => {
    const body = await json<MoviePage>(await searchRoute(req("/api/movies/search?q=interstelar")));
    expect(body.fuzzy).toBe(true);
    expect(body.results[0].title).toBe("Interstellar");
  });

  it("handles accents and punctuation", async () => {
    const amelie = await json<MoviePage>(await searchRoute(req(`/api/movies/search?q=${encodeURIComponent("amelie")}`)));
    expect(amelie.results.map((m) => m.title)).toContain("Amélie");
    const spider = await json<MoviePage>(await searchRoute(req("/api/movies/search?q=spider-man")));
    expect(spider.results.map((m) => m.title)).toEqual(expect.arrayContaining(["Spider-Man", "Spider-Man: Into the Spider-Verse"]));
  });

  it("combines a text query with filters and sorting", async () => {
    const body = await json<MoviePage>(await searchRoute(req("/api/movies/search?q=the&genres=878&sort=newest")));
    expect(body.results.length).toBeGreaterThan(1);
    for (const m of body.results) expect(m.genreIds).toContain(878);
    const dates = body.results.map((m) => m.releaseDate ?? "");
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it("applies age rating and runtime filters to text search", async () => {
    const r = await json<MoviePage>(await searchRoute(req("/api/movies/search?q=matrix&certification=R")));
    expect(r.results.map((m) => m.title)).toEqual(expect.arrayContaining(["The Matrix", "The Matrix Reloaded"]));
    const g = await json<MoviePage>(await searchRoute(req("/api/movies/search?q=matrix&certification=G")));
    expect(g.results).toEqual([]);
    expect(g.nextStart).toBeNull();
    expect(g.totalResults).toBe(0);

    const { results } = await collectSearch("/api/movies/search?q=the&runtime=long");
    expect(results.length).toBeGreaterThan(20);
    expect(new Set(results.map((m) => m.id)).size).toBe(results.length);
    for (const m of results) {
      const details = (await (await fetch(`${base}/3/movie/${m.id}?api_key=test-key`)).json()) as { runtime: number };
      expect(details.runtime).toBeGreaterThan(150);
    }
  });

  it("filters and sorts well beyond the top 100 search matches", async () => {
    const upstream = await upstreamSearch("the");
    expect(upstream.length).toBeGreaterThan(100);
    const expected = upstream.filter((m) => m.genre_ids.includes(878)).map((m) => m.id);
    const { results, last } = await collectSearch("/api/movies/search?q=the&genres=878");
    expect(results.map((m) => m.id).sort()).toEqual([...expected].sort());
    expect(last.truncated).toBe(false);
    expect(last.estimatedTotal).toBe(false);
    expect(last.totalResults).toBe(expected.length);

    const sorted = await collectSearch("/api/movies/search?q=the&runtime=long&sort=rating");
    const ratings = sorted.results.map((m) => m.voteAverage);
    expect(ratings).toEqual([...ratings].sort((a, b) => b - a));
  });

  it("caps uncached detail lookups per request and continues by cursor on a cold server", async () => {
    const first = await json<MoviePage>(await searchRoute(req("/api/movies/search?q=the&runtime=long")));
    expect(await detailLookups()).toBeLessThanOrEqual(FACT_LOOKUP_BUDGET);
    expect(first.nextStart).toEqual(expect.any(Number));
    expect(first.estimatedTotal).toBe(true);
    expect(first.totalResults).toBeGreaterThan(0);

    // Another server instance: nothing cached, the cursor still makes progress.
    __tmdbInternals.clear();
    __resetMovieCaches();
    await fetch(`${base}/__reset`);
    const second = await json<MoviePage>(await searchRoute(req(`/api/movies/search?q=the&runtime=long&start=${first.nextStart}`)));
    expect(await detailLookups()).toBeLessThanOrEqual(FACT_LOOKUP_BUDGET);
    expect(second.nextStart === null || second.nextStart! > first.nextStart!).toBe(true);
    const seen = new Set(first.results.map((m) => m.id));
    expect(second.results.filter((m) => seen.has(m.id))).toEqual([]);

    expect((await searchRoute(req("/api/movies/search?q=the&runtime=long&start=abc"))).status).toBe(400);
    expect((await searchRoute(req("/api/movies/search?q=the&runtime=long&start=999999"))).status).toBe(400);
  });

  it("returns an empty page (not an error) when nothing matches", async () => {
    const res = await searchRoute(req("/api/movies/search?q=zzzzqqqq"));
    expect(res.status).toBe(200);
    expect((await json<MoviePage>(res)).results).toEqual([]);
  });

  it("rejects too-short and too-long queries", async () => {
    expect((await searchRoute(req("/api/movies/search?q=a"))).status).toBe(400);
    expect((await searchRoute(req(`/api/movies/search?q=${"x".repeat(250)}`))).status).toBe(400);
  });
});

describe("GET /api/movie/:id", () => {
  it("returns full details with credits, certification and recommendations", async () => {
    const res = await detailsRoute(req("/api/movie/27205"), { id: "27205" });
    expect(res.status).toBe(200);
    const m = await json<MovieDetails>(res);
    expect(m.title).toBe("Inception");
    expect(m.runtime).toBe(148);
    expect(m.certification).toBe("PG-13");
    expect(m.directors).toEqual(["Christopher Nolan"]);
    expect(m.crew).toEqual(
      expect.arrayContaining([
        { id: 525, name: "Christopher Nolan", role: "director" },
        { id: 11114, name: "Wally Pfister", role: "cinematography" },
        { id: 947, name: "Hans Zimmer", role: "composer" },
      ]),
    );
    expect(m.companies).toEqual([{ id: 174, name: "Warner Bros. Pictures" }]);
    expect(m.originCountries.length).toBeGreaterThan(0);
    expect(m.cast.length).toBeGreaterThan(0);
    expect(m.genres.map((g) => g.name)).toContain("Science Fiction");
    expect(m.recommendations.every((r) => r.id !== 27205)).toBe(true);
  });

  it("maps upstream 404 to 404 and bad ids to 400", async () => {
    expect((await detailsRoute(req("/api/movie/999999"), { id: "999999" })).status).toBe(404);
    expect((await detailsRoute(req("/api/movie/abc"), { id: "abc" })).status).toBe(400);
    expect((await detailsRoute(req("/api/movie/0"), { id: "0" })).status).toBe(400);
  });
});

describe("reference data", () => {
  it("serves genres and languages (without the 'No Language' placeholder)", async () => {
    const genres = await json<{ genres: { id: number }[]; fallback: boolean }>(await genresRoute(req("/api/genres")));
    expect(genres.fallback).toBe(false);
    expect(genres.genres.length).toBe(19);
    const langs = await json<{ languages: { code: string }[] }>(await languagesRoute(req("/api/languages")));
    expect(langs.languages[0].code).toBe("en");
    expect(langs.languages.map((l) => l.code)).not.toContain("xx");
  });

  it("falls back to built-in genres when TMDB is unavailable", async () => {
    await fetch(`${base}/__fail`);
    process.env.TMDB_MAX_RETRIES = "0";
    const genres = await json<{ genres: unknown[]; fallback: boolean }>(await genresRoute(req("/api/genres")));
    expect(genres.fallback).toBe(true);
    expect(genres.genres.length).toBe(19);
  });
});

describe("caching, retries and failure handling", () => {
  it("caches identical requests and de-duplicates concurrent ones", async () => {
    await Promise.all([1, 2, 3].map(() => discoverRoute(req("/api/movies/discover?genres=18"))));
    await discoverRoute(req("/api/movies/discover?genres=18"));
    expect((await stats()).byPath["/3/discover/movie"]).toBe(1);
  });

  it("retries after a 429 using Retry-After", async () => {
    const started = Date.now();
    const res = await searchRoute(req("/api/movies/search?q=ratelimitonce"));
    expect(res.status).toBe(200);
    // Waited for Retry-After (1s) instead of failing; the query matches no
    // titles, so one extra spelling-variant search follows the retry.
    expect(Date.now() - started).toBeGreaterThanOrEqual(900);
    expect((await stats()).byPath["/3/search/movie"]).toBe(3);
  });

  it("retries 5xx errors, then returns a clean 502", async () => {
    const res = await searchRoute(req("/api/movies/search?q=servererror"));
    expect(res.status).toBe(502);
    expect((await json<{ error: { code: string } }>(res)).error.code).toBe("upstream_unavailable");
    expect((await stats()).byPath["/3/search/movie"]).toBe(3);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("serves stale cached data when TMDB fails after the cache expired", async () => {
    const first = await json<MoviePage>(await discoverRoute(req("/api/movies/discover?genres=35")));
    await fetch(`${base}/__fail`);
    process.env.TMDB_MAX_RETRIES = "0";
    const realNow = Date.now;
    const spy = jest.spyOn(Date, "now").mockImplementation(() => realNow() + 60 * 60 * 1000);
    try {
      const res = await discoverRoute(req("/api/movies/discover?genres=35"));
      expect(res.status).toBe(200);
      expect((await json<MoviePage>(res)).results.map((m) => m.id)).toEqual(first.results.map((m) => m.id));
    } finally {
      spy.mockRestore();
    }
  });

  it("treats rejected credentials as a server misconfiguration (502), never exposing the key", async () => {
    process.env.TMDB_API_KEY = "wrong-key";
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await discoverRoute(req("/api/movies/discover?page=3"));
    errorSpy.mockRestore();
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).toContain("upstream_auth");
    expect(text).not.toContain("wrong-key");
  });

  it("supports TMDB v4 read access tokens (Bearer auth)", async () => {
    delete process.env.TMDB_API_KEY;
    process.env.TMDB_READ_ACCESS_TOKEN = "test-token";
    expect((await discoverRoute(req("/api/movies/discover?page=4"))).status).toBe(200);
  });

  it("returns 503 when the server has no TMDB credentials", async () => {
    delete process.env.TMDB_API_KEY;
    const res = await discoverRoute(req("/api/movies/discover?page=5"));
    expect(res.status).toBe(503);
    expect((await json<{ error: { code: string } }>(res)).error.code).toBe("not_configured");
    const health = await json<{ tmdbConfigured: boolean }>(healthRoute());
    expect(health.tmdbConfigured).toBe(false);
  });

  it("rate-limits abusive clients per IP", async () => {
    const headers = { "x-forwarded-for": "203.0.113.7" };
    const statuses: number[] = [];
    for (let i = 0; i < 125; i++) statuses.push((await genresRoute(req("/api/genres", headers))).status);
    expect(statuses.filter((s) => s === 200).length).toBeGreaterThanOrEqual(120);
    const limited = await genresRoute(req("/api/genres", headers));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBeTruthy();
    // Other clients are unaffected.
    expect((await genresRoute(req("/api/genres", { "x-forwarded-for": "198.51.100.1" }))).status).toBe(200);
    // A spoofed first hop doesn't escape the limit: the proxy-appended last hop is used.
    expect((await genresRoute(req("/api/genres", { "x-forwarded-for": "1.2.3.4, 203.0.113.7" }))).status).toBe(429);
  });
});

describe("POST /api/import/match", () => {
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    importMatchRoute(
      new Request("http://localhost/api/import/match", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    );
  type Matched = { matches: Record<string, { id: number; title: string; posterPath: string | null; year: number | null } | null>; complete: boolean };

  it("finds films by IMDb id or by title and year, and says which aren't there", async () => {
    const res = await post({
      films: [
        { key: "imdb:tt0000603", imdbId: "tt0000603", title: "The Matrix", year: 1999 },
        { key: "lb:the matrix|1999", title: "The Matrix", year: 1999 },
        { key: "lb:amelie|2001", title: "Amelie", year: 2001 },
        { key: "lb:dune|2021", title: "Dune", year: 2021 },
        { key: "lb:dune|", title: "Dune: Part Two", year: null },
        { key: "lb:nothing like it|2001", title: "Nothing Like It", year: 2001 },
        { key: "imdb:tt9999999", imdbId: "tt9999999" },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const { matches, complete } = await json<Matched>(res);
    expect(complete).toBe(true);
    expect(matches["imdb:tt0000603"]).toMatchObject({ id: 603, title: "The Matrix", posterPath: "/p603.svg", year: 1999 });
    expect(matches["lb:the matrix|1999"]?.id).toBe(603);
    expect(matches["lb:amelie|2001"]?.id).toBe(194);
    expect(matches["lb:dune|2021"]?.id).toBe(438631);
    expect(matches["lb:dune|"]?.id).toBe(372754);
    expect(matches["lb:nothing like it|2001"]).toBeNull();
    expect(matches["imdb:tt9999999"]).toBeNull();
    // Lookups by IMDb id don't search; nothing is cached for others.
    expect((await stats()).byPath["/3/find/tt0000603"]).toBe(1);
  });

  it("refuses what isn't a list of films", async () => {
    expect((await post("not json")).status).toBe(400);
    expect((await post({ films: [] })).status).toBe(400);
    expect((await post({ films: [{ key: "k" }] })).status).toBe(400);
    expect((await post("x".repeat(70_000))).status).toBe(400);
    const plain = await importMatchRoute(new Request("http://localhost/api/import/match", { method: "POST", body: "{}" }));
    expect(plain.status).toBe(400);
  });

  it("limits how many films a client looks up at a time", async () => {
    process.env.IMPORT_RATE_LIMIT_BURST = "60";
    try {
      const films = (n: number, from = 0) => ({ films: Array.from({ length: n }, (_, i) => ({ key: `k${from + i}`, imdbId: `tt${9_000_000 + from + i}` })) });
      const me = { "x-forwarded-for": "203.0.113.9" };
      expect((await post(films(50), me)).status).toBe(200);
      const limited = await post(films(50, 50), me);
      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
      expect((await post(films(10), { "x-forwarded-for": "198.51.100.9" })).status).toBe(200);
    } finally {
      delete process.env.IMPORT_RATE_LIMIT_BURST;
    }
  });
});
