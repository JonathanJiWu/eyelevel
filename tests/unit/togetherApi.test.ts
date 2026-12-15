/**
 * The API behind Watch together: film facts, recommendations from several
 * seeds and filmographies by role, running against the in-process mock TMDB.
 */
import type { Server } from "http";
import type { AddressInfo } from "net";
import { GET as factsRoute } from "@/app/api/movies/facts+api";
import { GET as recommendationsRoute } from "@/app/api/movies/recommendations+api";
import { GET as filmsRoute } from "@/app/api/people/[id]/films+api";
import { __resetRateLimits } from "@/src/server/http";
import { __resetMovieCaches, getMovieFacts } from "@/src/server/movies";
import { takeFactsBudget } from "@/src/server/rateLimit";
import { __tmdbInternals } from "@/src/server/tmdb";
import type { FilmFacts, Recommendation } from "@/src/types/movies";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { startMockTmdb } = require("../../scripts/mock-tmdb.js") as { startMockTmdb: (port?: number) => Promise<Server> };

let server: Server;
let base: string;

const req = (path: string) => new Request(`http://localhost${path}`);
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
  delete process.env.FACTS_RATE_LIMIT_BURST;
  delete process.env.FACTS_RATE_LIMIT_PER_SECOND;
  __tmdbInternals.clear();
  __resetMovieCaches();
  __resetRateLimits();
  await fetch(`${base}/__reset`);
});

describe("GET /api/movies/facts", () => {
  it("serves each film's summary with its filterable facts, null for unknown films", async () => {
    const res = await factsRoute(req("/api/movies/facts?ids=27205,129,999999"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage");
    const body = await json<{ facts: Record<string, FilmFacts | null>; complete: boolean }>(res);
    expect(body.complete).toBe(true);
    expect(body.facts["27205"]).toEqual({
      id: 27205,
      title: "Inception",
      posterPath: "/p27205.svg",
      releaseDate: expect.stringMatching(/^2010-/),
      year: 2010,
      genreIds: [28, 878, 12],
      voteAverage: 8.4,
      voteCount: 37000,
      popularity: 120,
      originalLanguage: "en",
      runtime: 148,
      certification: "PG-13",
      keywordIds: expect.any(Array),
      companyIds: expect.any(Array),
      countries: ["GB"],
    });
    expect(body.facts["129"]).toMatchObject({ title: "Spirited Away", originalLanguage: "ja", countries: ["JP"], genreIds: [16, 10751, 14] });
    expect(body.facts["999999"]).toBeNull();
  });

  it("shares its cache with the server's own filters: a film is looked up once", async () => {
    await factsRoute(req("/api/movies/facts?ids=27205,603"));
    await factsRoute(req("/api/movies/facts?ids=603,27205"));
    await getMovieFacts(603);
    const lookups = Object.entries((await stats()).byPath).filter(([path]) => /^\/3\/movie\/\d+$/.test(path));
    expect(lookups).toEqual([
      ["/3/movie/27205", 1],
      ["/3/movie/603", 1],
    ]);
  });

  it("rejects missing, malformed and oversized id lists", async () => {
    expect((await factsRoute(req("/api/movies/facts"))).status).toBe(400);
    expect((await factsRoute(req("/api/movies/facts?ids=abc"))).status).toBe(400);
    const tooMany = Array.from({ length: 51 }, (_, i) => i + 1).join(",");
    expect((await factsRoute(req(`/api/movies/facts?ids=${tooMany}`))).status).toBe(400);
  });

  it("leaves out films whose lookup failed and doesn't cache a partial answer", async () => {
    await factsRoute(req("/api/movies/facts?ids=27205"));
    await fetch(`${base}/__fail`);
    const res = await factsRoute(req("/api/movies/facts?ids=27205,603"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await json<{ facts: Record<string, FilmFacts | null>; complete: boolean }>(res);
    expect(body.complete).toBe(false);
    expect(Object.keys(body.facts)).toEqual(["27205"]);
  });

  it("answers with an error when every lookup failed", async () => {
    await fetch(`${base}/__fail`);
    const res = await factsRoute(req("/api/movies/facts?ids=603"));
    expect(res.status).toBe(502);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("limits how many uncached films one client can look up, counting only cache misses", async () => {
    process.env.FACTS_RATE_LIMIT_BURST = "60";
    process.env.FACTS_RATE_LIMIT_PER_SECOND = "1";
    const first = Array.from({ length: 50 }, (_, i) => 900000 + i).join(",");
    expect((await factsRoute(req(`/api/movies/facts?ids=${first}`))).status).toBe(200);
    // The same films again cost nothing: they're cached.
    expect((await factsRoute(req(`/api/movies/facts?ids=${first}`))).status).toBe(200);
    const more = Array.from({ length: 20 }, (_, i) => 900100 + i).join(",");
    const limited = await factsRoute(req(`/api/movies/facts?ids=${more}`));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
  });
});

describe("the facts budget", () => {
  it("refills over time", () => {
    process.env.FACTS_RATE_LIMIT_BURST = "100";
    process.env.FACTS_RATE_LIMIT_PER_SECOND = "10";
    expect(takeFactsBudget("ip", 100, 0)).toEqual({ ok: true });
    expect(takeFactsBudget("ip", 20, 0)).toEqual({ ok: false, retryAfter: 2 });
    expect(takeFactsBudget("other", 20, 0)).toEqual({ ok: true });
    expect(takeFactsBudget("ip", 20, 2000)).toEqual({ ok: true });
  });
});

describe("GET /api/movies/recommendations", () => {
  it("ranks films suggested by more seeds first, says which seeds, and leaves the seeds out", async () => {
    // The Matrix (action, sci-fi) and Alien (horror, sci-fi) both suggest sci-fi films.
    const res = await recommendationsRoute(req("/api/movies/recommendations?ids=603,348"));
    expect(res.status).toBe(200);
    const body = await json<{ results: Recommendation[]; complete: boolean }>(res);
    expect(body.complete).toBe(true);
    const ids = body.results.map((m) => m.id);
    expect(ids).not.toContain(603);
    expect(ids).not.toContain(348);
    expect(new Set(ids).size).toBe(ids.length);
    const both = body.results.filter((m) => m.because.length === 2);
    expect(both.length).toBeGreaterThan(0);
    // Every film both seeds suggest outranks every film only one suggests.
    const lastShared = ids.lastIndexOf(both[both.length - 1].id);
    expect(body.results.slice(0, lastShared + 1).every((m) => m.because.length === 2)).toBe(true);
    expect(body.results[0]).toMatchObject({ title: expect.any(String), genreIds: expect.arrayContaining([878]) });
  });

  it("weighs earlier seeds more", async () => {
    const matrixFirst = await json<{ results: Recommendation[] }>(await recommendationsRoute(req("/api/movies/recommendations?ids=603,129")));
    const miyazakiFirst = await json<{ results: Recommendation[] }>(await recommendationsRoute(req("/api/movies/recommendations?ids=129,603")));
    expect(matrixFirst.results[0].because[0]).toBe(603);
    expect(miyazakiFirst.results[0].because[0]).toBe(129);
  });

  it("skips unknown seeds and validates the list", async () => {
    const res = await recommendationsRoute(req("/api/movies/recommendations?ids=999999,603"));
    expect(res.status).toBe(200);
    expect((await json<{ results: Recommendation[] }>(res)).results.length).toBeGreaterThan(0);
    expect((await recommendationsRoute(req("/api/movies/recommendations"))).status).toBe(400);
    const tooMany = Array.from({ length: 21 }, (_, i) => i + 1).join(",");
    expect((await recommendationsRoute(req(`/api/movies/recommendations?ids=${tooMany}`))).status).toBe(400);
  });
});

describe("GET /api/people/:id/films", () => {
  const films = async (id: string, query = "") => filmsRoute(req(`/api/people/${id}/films${query}`), { id });

  it("lists the films a person made in a role", async () => {
    const directed = await json<{ id: number; role: string; ids: number[] }>(await films("525", "?role=director"));
    expect(directed.role).toBe("director");
    expect(directed.ids).toEqual(expect.arrayContaining([27205, 157336, 155]));
    // Cillian Murphy acted in Inception and The Dark Knight but directed nothing.
    const acted = await json<{ ids: number[] }>(await films("2037", "?role=cast"));
    expect(acted.ids).toEqual(expect.arrayContaining([27205, 155]));
    expect((await json<{ ids: number[] }>(await films("2037", "?role=director"))).ids).toEqual([]);
    expect((await json<{ role: string }>(await films("525"))).role).toBe("any");
  });

  it("answers with no films for someone TMDB doesn't know and rejects bad input", async () => {
    expect((await json<{ ids: number[] }>(await films("777777", "?role=cast"))).ids).toEqual([]);
    expect((await films("abc")).status).toBe(400);
    expect((await films("525", "?role=gaffer")).status).toBe(400);
  });
});
