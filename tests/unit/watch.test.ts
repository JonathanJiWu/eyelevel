/**
 * Where to watch: normalization of TMDB watch-provider payloads, the
 * providers filter, and the /api/watch/* routes plus streaming filters in
 * discover, search and filmographies, against the mock TMDB server.
 */
import type { Server } from "http";
import type { AddressInfo } from "net";
import { GET as discoverRoute } from "@/app/api/movies/discover+api";
import { GET as searchRoute } from "@/app/api/movies/search+api";
import { GET as availabilityRoute } from "@/app/api/watch/availability+api";
import { GET as providersRoute } from "@/app/api/watch/providers+api";
import { GET as regionsRoute } from "@/app/api/watch/regions+api";
import {
  countActiveFilters,
  defaultFilters,
  FILTER_LIMITS,
  filtersToParams,
  matchesWatchProviders,
  parseFilters,
  searchNeedsAggregation,
  toTmdbDiscoverQueries,
} from "@/src/lib/filters";
import { __resetRateLimits } from "@/src/server/http";
import { __resetMovieCaches } from "@/src/server/movies";
import { toWatchAvailability, toWatchProviders, toWatchRegions } from "@/src/server/normalize";
import { __tmdbInternals } from "@/src/server/tmdb";
import type { MoviePage, WatchAvailability, WatchProvider, WatchRegion } from "@/src/types/movies";

type Offers = { flatrate?: number[]; free?: number[]; ads?: number[]; rent?: number[]; buy?: number[] } | null;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const mock = require("../../scripts/mock-tmdb.js") as {
  startMockTmdb: (port?: number) => Promise<Server>;
  OFFERS: Map<number, Map<string, Offers>>;
};

let server: Server;
let base: string;

const req = (path: string) => new Request(`http://localhost${path}`);
const json = async <T>(res: Response) => (await res.json()) as T;
const stats = async () => (await (await fetch(`${base}/__stats`)).json()) as { total: number; byPath: Record<string, number> };
const watchLookups = async () =>
  Object.entries((await stats()).byPath)
    .filter(([path]) => /^\/3\/movie\/\d+\/watch\/providers$/.test(path))
    .reduce((n, [, count]) => n + count, 0);

/** Whether the mock streams a movie (subscription or free) on any of the providers in a region. */
const streamsOn = (id: number, region: string, providers: number[]) => {
  const offers = mock.OFFERS.get(id)?.get(region);
  return Boolean(offers && [...(offers.flatrate ?? []), ...(offers.free ?? []), ...(offers.ads ?? [])].some((p) => providers.includes(p)));
};

/** Every result of a cursor-paged (or page-numbered) listing. */
async function collect(route: (r: Request) => Promise<Response> | Response, path: string) {
  const results: MoviePage["results"] = [];
  let start: number | null | undefined = 0;
  let page = 1;
  let last: MoviePage;
  do {
    const res = await route(req(`${path}&page=${page}${start ? `&start=${start}` : ""}`));
    expect(res.status).toBe(200);
    last = await json<MoviePage>(res);
    results.push(...last.results);
    start = last.nextStart;
    page++;
  } while ((last.nextStart != null || (last.nextStart === undefined && last.page < last.totalPages)) && page < 60);
  return results;
}

beforeAll(async () => {
  server = await mock.startMockTmdb(0);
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
  __resetRateLimits();
  await fetch(`${base}/__reset`);
});

describe("normalizing watch providers", () => {
  const provider = (id: number, name: string, priority: number, logo = `/l${id}.jpg`) => ({
    provider_id: id,
    provider_name: name,
    display_priority: priority,
    logo_path: logo,
  });

  it("maps one country's offers, merging free and ad-supported and dropping bad entries", () => {
    const raw = {
      id: 1,
      results: {
        US: {
          link: "https://www.themoviedb.org/movie/1/watch?locale=US",
          flatrate: [provider(8, "Netflix", 3), provider(15, "Hulu", 1), provider(8, "Netflix", 0), { provider_id: "x" }],
          free: [provider(191, "Kanopy", 9)],
          ads: [provider(73, "Tubi TV", 4, "javascript:alert(1)")],
          rent: [provider(2, "Apple TV", 2)],
        },
        GB: { flatrate: [provider(9, "Amazon Prime Video", 0)] },
      },
    };
    const us = toWatchAvailability(raw, "US");
    expect(us.stream).toEqual([
      { id: 8, name: "Netflix", logoPath: "/l8.jpg", priority: 0 },
      { id: 15, name: "Hulu", logoPath: "/l15.jpg", priority: 1 },
    ]);
    expect(us.free.map((p) => [p.name, p.logoPath])).toEqual([["Tubi TV", null], ["Kanopy", "/l191.jpg"]]);
    expect(us.rent.map((p) => p.id)).toEqual([2]);
    expect(us.buy).toEqual([]);
    expect(us.link).toBe("https://www.themoviedb.org/movie/1/watch?locale=US");

    expect(toWatchAvailability(raw, "GB")).toMatchObject({ region: "GB", link: null, stream: [{ id: 9 }], free: [] });
    expect(toWatchAvailability(raw, "FR")).toEqual({ region: "FR", link: null, stream: [], free: [], rent: [], buy: [] });
    expect(toWatchAvailability(null, "US").stream).toEqual([]);
    const offSite = toWatchAvailability({ results: { US: { link: "https://evil.example/watch" } } }, "US");
    expect(offSite.link).toBeNull();
  });

  it("orders a country's services by that country's priority", () => {
    const raw = {
      results: [
        { ...provider(11, "MUBI", 50), display_priorities: { US: 2, GB: 0 } },
        { ...provider(8, "Netflix", 0), display_priorities: { US: 0 } },
        provider(337, "Disney Plus", 1),
      ],
    };
    expect(toWatchProviders(raw, "US").map((p) => p.name)).toEqual(["Netflix", "Disney Plus", "MUBI"]);
    expect(toWatchProviders(raw, "GB").map((p) => p.name)).toEqual(["MUBI", "Netflix", "Disney Plus"]);
    expect(toWatchRegions({ results: [{ iso_3166_1: "US", english_name: "United States" }, { iso_3166_1: "bad" }] })).toEqual([
      { code: "US", name: "United States" },
    ]);
  });
});

describe("the providers filter", () => {
  it("parses, serializes and validates services and their country", () => {
    const filters = parseFilters(new URLSearchParams("providers=258|8,11&watchRegion=gb"));
    expect(filters.providers).toEqual([258, 8, 11]);
    expect(filters.watchRegion).toBe("GB");
    expect(filtersToParams(filters)).toEqual({ providers: "8,11,258", watchRegion: "GB" });
    expect(countActiveFilters(filters)).toBe(1);
    expect(searchNeedsAggregation(filters)).toBe(true);

    // A country without services means nothing and is dropped.
    expect(parseFilters(new URLSearchParams("watchRegion=US")).watchRegion).toBeNull();
    expect(filtersToParams(parseFilters(new URLSearchParams("watchRegion=US")))).toEqual({});

    const tooMany = Array.from({ length: FILTER_LIMITS.providers + 1 }, (_, i) => i + 1).join(",");
    expect(() => parseFilters(new URLSearchParams(`providers=${tooMany}`), { strict: true })).toThrow(/at most/);
    expect(() => parseFilters(new URLSearchParams("providers=8&watchRegion=USA"), { strict: true })).toThrow(/watchRegion/);
    expect(parseFilters(new URLSearchParams("providers=8&watchRegion=USA")).watchRegion).toBeNull();
  });

  it("asks TMDB for subscription and free offers in the chosen country (US by default)", () => {
    const params = toTmdbDiscoverQueries({ ...defaultFilters(), providers: [8, 258] })[0];
    expect(params).toMatchObject({ with_watch_providers: "8|258", watch_region: "US", with_watch_monetization_types: "flatrate|free|ads" });
    expect(toTmdbDiscoverQueries({ ...defaultFilters(), providers: [8], watchRegion: "FR" })[0].watch_region).toBe("FR");
    expect(toTmdbDiscoverQueries(defaultFilters())[0]).not.toHaveProperty("with_watch_providers");
  });

  it("matches streaming and free offers, never rentals or unknown offers", () => {
    const offers = { stream: [{ id: 8 }], free: [{ id: 191 }] };
    expect(matchesWatchProviders(offers, { providers: [8] })).toBe(true);
    expect(matchesWatchProviders(offers, { providers: [191, 99] })).toBe(true);
    expect(matchesWatchProviders(offers, { providers: [2] })).toBe(false);
    expect(matchesWatchProviders(null, { providers: [8] })).toBe(false);
    expect(matchesWatchProviders(null, { providers: [] })).toBe(true);
  });
});

describe("GET /api/watch/*", () => {
  it("lists countries and the services in each", async () => {
    const regions = await json<{ regions: WatchRegion[]; fallback: boolean }>(await regionsRoute(req("/api/watch/regions")));
    expect(regions.fallback).toBe(false);
    expect(regions.regions).toEqual(expect.arrayContaining([{ code: "US", name: "United States of America" }, { code: "GB", name: "United Kingdom" }]));

    const res = await providersRoute(req("/api/watch/providers?region=us"));
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=86400");
    const us = await json<{ region: string; providers: WatchProvider[] }>(res);
    expect(us.region).toBe("US");
    expect(us.providers[0]).toEqual({ id: 8, name: "Netflix", logoPath: "/v8.svg", priority: 0 });
    expect(us.providers.map((p) => p.name)).toEqual(expect.arrayContaining(["Criterion Channel", "Hulu", "Kanopy"]));
    const gb = await json<{ providers: WatchProvider[] }>(await providersRoute(req("/api/watch/providers?region=GB")));
    expect(gb.providers.map((p) => p.name)).not.toContain("Criterion Channel");

    expect((await providersRoute(req("/api/watch/providers"))).status).toBe(400);
    expect((await providersRoute(req("/api/watch/providers?region=USA"))).status).toBe(400);
  });

  it("falls back to a built-in country list when TMDB is down", async () => {
    await fetch(`${base}/__fail`);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const res = await regionsRoute(req("/api/watch/regions"));
    expect(res.status).toBe(200);
    const body = await json<{ regions: WatchRegion[]; fallback: boolean }>(res);
    expect(body.fallback).toBe(true);
    expect(body.regions.map((r) => r.code)).toEqual(expect.arrayContaining(["US", "GB", "JP"]));
    expect(res.headers.get("Cache-Control")).not.toContain("s-maxage=86400");
    jest.restoreAllMocks();
  });

  it("returns each movie's offers in a country", async () => {
    const res = await availabilityRoute(req("/api/watch/availability?region=us&ids=27205,843,19404,999999"));
    expect(res.status).toBe(200);
    const body = await json<{ region: string; availability: Record<string, WatchAvailability | null>; complete: boolean }>(res);
    expect(body).toMatchObject({ region: "US", complete: true });
    const inception = body.availability["27205"]!;
    expect(inception.stream.map((p) => p.name)).toEqual(["Netflix", "Max"]);
    expect(inception.rent.map((p) => p.name)).toEqual(["Apple TV", "Amazon Video"]);
    expect(inception.buy).toHaveLength(3);
    expect(inception.link).toBe("https://www.themoviedb.org/movie/27205/watch?locale=US");
    expect(body.availability["843"]).toMatchObject({ stream: [{ name: "Criterion Channel" }, { name: "MUBI" }], free: [{ name: "Kanopy" }] });
    // Known movie with nothing in this country vs. a movie TMDB doesn't have.
    expect(body.availability["19404"]).toEqual({ region: "US", link: null, stream: [], free: [], rent: [], buy: [] });
    expect(body.availability["999999"]).toBeNull();
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=21600");
  });

  it("keeps one country per movie in the cache and validates input", async () => {
    await availabilityRoute(req("/api/watch/availability?region=US&ids=27205"));
    await availabilityRoute(req("/api/watch/availability?region=US&ids=27205"));
    expect(await watchLookups()).toBe(1);
    const gb = await json<{ availability: Record<string, WatchAvailability> }>(await availabilityRoute(req("/api/watch/availability?region=GB&ids=27205")));
    expect(gb.availability["27205"].stream.map((p) => p.name)).toEqual(["Amazon Prime Video"]);
    expect(await watchLookups()).toBe(2);

    expect((await availabilityRoute(req("/api/watch/availability?region=US"))).status).toBe(400);
    expect((await availabilityRoute(req("/api/watch/availability?ids=1"))).status).toBe(400);
    const tooMany = Array.from({ length: 51 }, (_, i) => i + 1).join(",");
    expect((await availabilityRoute(req(`/api/watch/availability?region=US&ids=${tooMany}`))).status).toBe(400);
  });

  it("answers a country TMDB doesn't cover with empty offers, looking nothing up", async () => {
    const res = await availabilityRoute(req("/api/watch/availability?region=zz&ids=27205,843"));
    expect(res.status).toBe(200);
    const body = await json<{ availability: Record<string, WatchAvailability | null> }>(res);
    expect(body.availability["27205"]).toEqual({ region: "ZZ", link: null, stream: [], free: [], rent: [], buy: [] });
    expect(body.availability["843"]).toEqual({ region: "ZZ", link: null, stream: [], free: [], rent: [], buy: [] });
    expect(await watchLookups()).toBe(0);
  });

  it("spends the client's per-film budget on each movie it looks up, and not on cached ones", async () => {
    process.env.FACTS_RATE_LIMIT_BURST = "3";
    process.env.FACTS_RATE_LIMIT_PER_SECOND = "0.001";
    try {
      expect((await availabilityRoute(req("/api/watch/availability?region=US&ids=27205,843"))).status).toBe(200);
      // Cached now: free.
      expect((await availabilityRoute(req("/api/watch/availability?region=US&ids=27205,843"))).status).toBe(200);
      // Two more to look up, one film of budget left.
      const limited = await availabilityRoute(req("/api/watch/availability?region=US&ids=19404,155"));
      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
      expect(await watchLookups()).toBe(2);
    } finally {
      delete process.env.FACTS_RATE_LIMIT_BURST;
      delete process.env.FACTS_RATE_LIMIT_PER_SECOND;
    }
  });

  it("returns an error, not empty offers, when TMDB is down", async () => {
    await fetch(`${base}/__fail`);
    const res = await availabilityRoute(req("/api/watch/availability?region=US&ids=27205,843"));
    expect(res.status).toBe(502);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("streaming filters in discover, search and filmographies", () => {
  it("browses what streams on chosen services, and rentals don't count", async () => {
    const criterion = await collect(discoverRoute, "/api/movies/discover?providers=258&watchRegion=US");
    expect(criterion.map((m) => m.title)).toEqual(expect.arrayContaining(["In the Mood for Love", "The Third Man"]));
    for (const m of criterion) expect(streamsOn(m.id, "US", [258])).toBe(true);
    // Free services count; the Apple TV store (rent / buy only) doesn't.
    const kanopy = await collect(discoverRoute, "/api/movies/discover?providers=191&watchRegion=US");
    expect(kanopy.map((m) => m.title)).toContain("In the Mood for Love");
    expect(await collect(discoverRoute, "/api/movies/discover?providers=2&watchRegion=US")).toEqual([]);
    // Another country, another catalogue.
    const gb = await collect(discoverRoute, "/api/movies/discover?providers=258&watchRegion=GB");
    expect(gb).toEqual([]);
  });

  it("applies services to text search by checking each candidate's offers", async () => {
    const found = await collect(searchRoute, "/api/movies/search?q=the&providers=258,11&watchRegion=US");
    expect(found.map((m) => m.title)).toEqual(expect.arrayContaining(["The Third Man"]));
    for (const m of found) expect(streamsOn(m.id, "US", [258, 11])).toBe(true);
    // Every candidate the mock streams on those services is found.
    const all = await collect(searchRoute, "/api/movies/search?q=the&sort=title");
    const expected = all.filter((m) => streamsOn(m.id, "US", [258, 11])).map((m) => m.id).sort();
    expect(found.map((m) => m.id).sort()).toEqual(expected);
  });

  it("combines services with filmographies and other detail filters", async () => {
    const nolan = await collect(discoverRoute, "/api/movies/discover?people=525-director&providers=8,1899&watchRegion=US");
    const titles = nolan.map((m) => m.title);
    expect(titles).toEqual(expect.arrayContaining(["Inception", "The Dark Knight"]));
    for (const m of nolan) expect(streamsOn(m.id, "US", [8, 1899])).toBe(true);
    // Offers are only looked up for films that pass the other filters first.
    __resetMovieCaches();
    await fetch(`${base}/__reset`);
    const long = await collect(discoverRoute, "/api/movies/discover?people=525-director&runtime=long&providers=1899&watchRegion=US");
    expect(long.map((m) => m.title)).toContain("The Dark Knight");
    expect(long.map((m) => m.title)).not.toContain("Inception"); // 148 minutes: not "long"
    expect(await watchLookups()).toBe(3); // Interstellar, Oppenheimer, The Dark Knight
  });
});
