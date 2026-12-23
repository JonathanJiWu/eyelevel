/**
 * Finding trailers: ranking TMDB's videos and YouTube search results, and the
 * /api/movie/:id/trailers route against the mock TMDB + YouTube server.
 */
import type { Server } from "http";
import type { AddressInfo } from "net";
import { GET as trailersRoute } from "@/app/api/movie/[id]/trailers+api";
import { __resetRateLimits } from "@/src/server/http";
import { __resetMovieCaches } from "@/src/server/movies";
import { __tmdbInternals } from "@/src/server/tmdb";
import { __resetTrailerCache, rankTmdbVideos, rankYoutubeResults } from "@/src/server/trailers";
import type { TrailerList } from "@/src/types/movies";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const mock = require("../../scripts/mock-tmdb.js") as { startMockTmdb: (port?: number) => Promise<Server> };

let server: Server;
let base: string;

const req = (path: string) => new Request(`http://localhost${path}`);
const call = (id: string) => trailersRoute(req(`/api/movie/${id}/trailers`), { id });

const video = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  site: "YouTube",
  type: "Trailer",
  name: "Trailer",
  official: false,
  iso_639_1: "en",
  published_at: "2024-01-01T00:00:00.000Z",
  ...over,
});
const k = (n: number) => String(n).padStart(11, "k");

describe("rankTmdbVideos", () => {
  it("ranks an official English trailer above a plain trailer, a teaser and a clip", () => {
    const ranked = rankTmdbVideos(
      {
        results: [
          video(k(1), { type: "Clip", name: "A clip", official: true }),
          video(k(2), { type: "Teaser", name: "Teaser", official: true }),
          video(k(3), { name: "Trailer" }),
          video(k(4), { name: "Official Trailer", official: true }),
        ],
      },
      ["en"],
    );
    expect(ranked.map((t) => t.key)).toEqual([k(4), k(3), k(2), k(1)]);
    expect(ranked[0]).toEqual({ key: k(4), name: "Official Trailer", type: "Trailer", official: true, language: "en", publishedAt: "2024-01-01T00:00:00.000Z", source: "tmdb" });
  });

  it("leaves out TV spots, featurettes, Vimeo videos and keys that are not 11 characters", () => {
    const ranked = rankTmdbVideos(
      {
        results: [
          video(k(1), { name: "TV Spot" }),
          video(k(2), { type: "Featurette" }),
          video(k(3), { site: "Vimeo" }),
          video("a".repeat(10)),
          video("a".repeat(12)),
          video(k(4)),
        ],
      },
      ["en"],
    );
    expect(ranked.map((t) => t.key)).toEqual([k(4)]);
  });

  it("prefers the first language in the list, then the next", () => {
    const videos = { results: [video(k(1), { official: true }), video(k(2), { official: true, iso_639_1: "ja" })] };
    expect(rankTmdbVideos(videos, ["ja", "en"]).map((t) => t.key)).toEqual([k(2), k(1)]);
    expect(rankTmdbVideos(videos, ["en", "ja"]).map((t) => t.key)).toEqual([k(1), k(2)]);
  });

  it("puts the newer video first among equals, and drops duplicates", () => {
    const ranked = rankTmdbVideos(
      { results: [video(k(1), { published_at: "2023-01-01T00:00:00Z" }), video(k(2), { published_at: "2024-06-01T00:00:00Z" }), video(k(2))] },
      ["en"],
    );
    expect(ranked.map((t) => t.key)).toEqual([k(2), k(1)]);
  });

  it("ranks later trailers (Trailer 2) below the first", () => {
    const ranked = rankTmdbVideos({ results: [video(k(1), { name: "Official Trailer 2", official: true }), video(k(2), { name: "Official Trailer", official: true, published_at: "2020-01-01T00:00:00Z" })] }, ["en"]);
    expect(ranked.map((t) => t.key)).toEqual([k(2), k(1)]);
  });

  it("keeps at most 8 and copes with junk input", () => {
    const many = { results: Array.from({ length: 12 }, (_, i) => video(k(i + 1))) };
    expect(rankTmdbVideos(many, ["en"])).toHaveLength(8);
    expect(rankTmdbVideos(null, ["en"])).toEqual([]);
    expect(rankTmdbVideos({ results: "nope" }, ["en"])).toEqual([]);
  });
});

describe("rankYoutubeResults", () => {
  const item = (id: string, title: string, channelTitle = "Some Channel") => ({ id: { videoId: id }, snippet: { title, channelTitle, publishedAt: "2024-02-01T00:00:00Z" } });
  const film = { title: "Dune: Part Two", year: 2024 };

  it("keeps the official trailer and drops reactions, explainers, full movies, non-trailers and other films", () => {
    const ranked = rankYoutubeResults(
      [
        item("aaaaaaaaaaa", "Dune Part Two REACTION"),
        item("bbbbbbbbbbb", "Dune: Part Two | Official Trailer 3", "Warner Bros. Pictures"),
        item("ccccccccccc", "Dune 2 trailer explained"),
        item("ddddddddddd", "Dune: Part Two Full Movie"),
        item("eeeeeeeeeee", "Dune: Part Two behind the scenes", "Warner Bros. Pictures"),
        item("fffffffffff", "Wonka | Official Trailer", "Warner Bros. Pictures"),
      ],
      film,
    );
    expect(ranked.map((t) => t.key)).toEqual(["bbbbbbbbbbb"]);
    expect(ranked[0]).toMatchObject({ type: "Trailer", official: true, source: "youtube", language: null, publishedAt: "2024-02-01T00:00:00Z" });
  });

  it("decodes HTML entities in titles", () => {
    const ranked = rankYoutubeResults(
      [item("aaaaaaaaaaa", "Dune: Part Two &amp; the world&#39;s Official Trailer", "Warner Bros. Pictures")],
      film,
    );
    expect(ranked[0].name).toBe("Dune: Part Two & the world's Official Trailer");
  });

  it("ranks the official one on a studio channel first, and ignores bad ids and junk", () => {
    const ranked = rankYoutubeResults(
      [item("aaaaaaaaaaa", "Dune Part Two teaser"), item("bbbbbbbbbbb", "Dune: Part Two (2024) Official Trailer", "Studio Pictures"), item("short", "Dune: Part Two Official Trailer"), null, { id: {} }],
      film,
    );
    expect(ranked.map((t) => t.key)).toEqual(["bbbbbbbbbbb", "aaaaaaaaaaa"]);
    expect(ranked[1].type).toBe("Teaser");
    expect(rankYoutubeResults("nope", film)).toEqual([]);
  });

  // TMDB gives a film's original title when it has no English one: those films most often have no TMDB video, so they're the ones searched for.
  it("checks a title in any script: a Cyrillic or a Japanese title keeps its own trailer and not another film's Official Trailer", () => {
    const brat = rankYoutubeResults(
      [
        item("aaaaaaaaaaa", "Брат (1997) Official Trailer", "Mosfilm Trailers"),
        item("bbbbbbbbbbb", "Wonka | Official Trailer", "Warner Bros. Pictures"),
        item("ccccccccccc", "Левиафан (1997) Official Trailer", "Mosfilm Trailers"),
      ],
      { title: "Брат", year: 1997 },
    );
    expect(brat.map((t) => t.key)).toEqual(["aaaaaaaaaaa"]);

    const spirited = rankYoutubeResults(
      [
        item("aaaaaaaaaaa", "Wonka | Official Trailer", "Warner Bros. Pictures"),
        item("bbbbbbbbbbb", "千と千尋の神隠し (2001) Official Trailer", "Studio Ghibli Trailers"),
        item("ccccccccccc", "となりのトトロ (2001) Official Trailer", "Studio Ghibli Trailers"),
      ],
      { title: "千と千尋の神隠し", year: 2001 },
    );
    expect(spirited.map((t) => t.key)).toEqual(["bbbbbbbbbbb"]);

    // A title with no letters or digits at all can't be checked against a video's title: no video is taken.
    expect(rankYoutubeResults([item("aaaaaaaaaaa", "Wonka | Official Trailer", "Warner Bros. Pictures")], { title: "?!", year: 2011 })).toEqual([]);
  });

  it("drops reactions, reviews and the rest only on whole words, and never for a word in the film's own title", () => {
    const keys = (title: string, year: number, videos: string[]) =>
      rankYoutubeResults(
        videos.map((name, i) => item(String.fromCharCode(97 + i).repeat(11), name, "Movieclips Classic Trailers")),
        { title, year },
      ).map((t) => t.key);
    // The film's title says "reaction", "breakdown" or "honest": its trailers still count, its reviews don't.
    expect(keys("Chain Reaction", 1996, ["Chain Reaction (1996) Official Trailer", "Chain Reaction (1996) Trailer Review"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("Breakdown", 1997, ["Breakdown (1997) Official Trailer - Kurt Russell", "Breakdown (1997) Trailer Reaction"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("Honest Thief", 2020, ["Honest Thief (2020) Official Trailer – Liam Neeson", "Honest Thief Trailer Explained"])).toEqual(["aaaaaaaaaaa"]);
    // "Preview" isn't "review", but a review is still left out.
    expect(keys("Dune: Part Two", 2024, ["Dune: Part Two | Official Preview Trailer", "Dune: Part Two Trailer REVIEW"])).toEqual(["aaaaaaaaaaa"]);
  });

  it("drops an excluded word at the start of a result's word, split at a lower-to-upper case change, but not an ordinary word", () => {
    const keys = (title: string, year: number, videos: string[]) =>
      rankYoutubeResults(
        videos.map((name, i) => item(String.fromCharCode(97 + i).repeat(11), name, "Movieclips Classic Trailers")),
        { title, year },
      ).map((t) => t.key);
    const dune = (...extra: string[]) => keys("Dune: Part Two", 2024, ["Dune: Part Two (2024) Official Trailer", ...extra]);
    expect(dune("I Reviewed the Dune: Part Two Trailer")).toEqual(["aaaaaaaaaaa"]);
    expect(dune("Dune: Part Two Trailer Breakdowns")).toEqual(["aaaaaaaaaaa"]);
    expect(dune("Dune Part Two Trailer #DuneReaction")).toEqual(["aaaaaaaaaaa"]);
    expect(dune("Dune: Part Two Trailer, honestly")).toEqual(["aaaaaaaaaaa"]);
    expect(dune("Dune: Part Two Trailer Concepts")).toEqual(["aaaaaaaaaaa"]);
    expect(dune("Dune: Part Two Trailer | Full Movies")).toEqual(["aaaaaaaaaaa"]);
    expect(dune("Dune: Part Two Trailer FanMade")).toEqual(["aaaaaaaaaaa"]);
    // Whole-word entries don't catch ordinary words that merely begin with them: honesty, scenery, conceptual, Fullmetal.
    expect(dune("Dune: Part Two Trailer, the scenery", "Dune: Part Two Trailer - honesty", "Dune: Part Two Trailer conceptual art", "Dune: Part Two Trailer Fullmetal movie")).toHaveLength(5);
    // A word the film's own title begins with is its own: "Reactions" for the entry "reaction".
    expect(keys("Reactions", 2001, ["Reactions (2001) Official Trailer", "Reactions (2001) Trailer Review"])).toEqual(["aaaaaaaaaaa"]);
  });

  it("treats symbols as word breaks and gives superscripts and fractions words of their own", () => {
    const keys = (title: string, year: number, videos: string[]) =>
      rankYoutubeResults(
        videos.map((name, i) => item(String.fromCharCode(97 + i).repeat(11), name, "Movieclips Classic Trailers")),
        { title, year },
      ).map((t) => t.key);
    expect(keys("Barbie™", 2023, ["Barbie™ | Official Trailer", "Barbie (2023) Official Trailer"])).toEqual(["bbbbbbbbbbb", "aaaaaaaaaaa"]);
    expect(keys("Barbie", 2023, ["Barbie® | Official Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("Alien³", 1992, ["Alien 3 (1992) Official Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("Alien 3", 1992, ["Alien³ (1992) Official Trailer", "Aliens (1986) Official Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("8½", 1963, ["8 1/2 (1963) Trailer"])).toEqual(["aaaaaaaaaaa"]);
    // Everything else is as before: accents, a final sigma, Japanese in one word, full-width letters.
    expect(keys("Amélie", 2001, ["Amelie (2001) Official Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("Amelie", 2001, ["Amélie (2001) Official Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("ΟΔΥΣΣΕΑΣ", 2001, ["Οδυσσέας (2001) Official Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("千と千尋の神隠し", 2001, ["千と千尋の神隠し Official Trailer (2001)"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("Dune", 2021, ["ＤＵＮＥ (2021) Official Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("ＤＵＮＥ", 2021, ["Dune (2021) Official Trailer"])).toEqual(["aaaaaaaaaaa"]);
  });

  it("matches a mixed-case film title against an all-caps or flattened result, but not inside another word", () => {
    const keys = (title: string, year: number, videos: string[]) =>
      rankYoutubeResults(
        videos.map((name, i) => item(String.fromCharCode(97 + i).repeat(11), name, "Movieclips Classic Trailers")),
        { title, year },
      ).map((t) => t.key);
    expect(keys("RoboCop", 1987, ["ROBOCOP (1987) Official Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("WarGames", 1983, ["WARGAMES Official Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("BlacKkKlansman", 2018, ["BLACKKKLANSMAN Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("McFarland, USA", 2015, ["MCFARLAND USA Official Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("Alien³", 1992, ["Alien3 (1992) Official Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("RoboCop", 1987, ["RoboCop (1987) Official Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("Up", 2009, ["Upcoming Movies 2009 Official Trailer", "Up (2009) Official Trailer"])).toEqual(["bbbbbbbbbbb"]);
  });

  it("drops a video whose title names another year (a remake's or a sequel's), but not a number in the film's own title", () => {
    const keys = (title: string, year: number, videos: string[]) =>
      rankYoutubeResults(
        videos.map((name, i) => item(String.fromCharCode(97 + i).repeat(11), name, "Movieclips Classic Trailers")),
        { title, year },
      ).map((t) => t.key);
    expect(keys("Halloween", 1978, ["Halloween (2018) Official Trailer", "Halloween (1978) Official Trailer", "Halloween (1979) Re-release Trailer"])).toEqual([
      "bbbbbbbbbbb",
      "ccccccccccc",
    ]);
    // A re-release trailer names both years: kept when one of them is the film's (give or take one).
    expect(keys("Tokyo Story", 1953, ["Tokyo Story (1953) | 2023 Re-release Trailer", "Tokyo Story (2023) Re-release Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("Blade Runner 2049", 2017, ["Blade Runner 2049 - Official Trailer"])).toEqual(["aaaaaaaaaaa"]);
    expect(keys("1917", 2019, ["1917 - Official Trailer [HD]"])).toEqual(["aaaaaaaaaaa"]);
  });
});

describe("GET /api/movie/:id/trailers", () => {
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
    process.env.YOUTUBE_API_BASE = `${base}/youtube/v3`;
    process.env.YOUTUBE_API_KEY = "test-youtube-key";
    __tmdbInternals.clear();
    __resetMovieCaches();
    __resetTrailerCache();
    __resetRateLimits();
    await fetch(`${base}/__reset`);
  });
  afterEach(() => {
    delete process.env.YOUTUBE_API_BASE;
    delete process.env.YOUTUBE_API_KEY;
    jest.restoreAllMocks();
  });

  it("answers an even film's TMDB trailer first, cached for a week", async () => {
    const res = await call("604");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, s-maxage=604800, stale-while-revalidate=86400");
    const { trailers } = (await res.json()) as TrailerList;
    expect(trailers.map((t) => [t.key, t.type, t.source])).toEqual([
      ["t0000000604", "Trailer", "tmdb"],
      ["s0000000604", "Teaser", "tmdb"],
    ]);
  });

  it("falls back to a YouTube search for an odd film", async () => {
    const res = await call("603");
    expect(res.headers.get("Cache-Control")).toBe("public, s-maxage=604800, stale-while-revalidate=86400");
    const { trailers } = (await res.json()) as TrailerList;
    expect(trailers).toHaveLength(1);
    expect(trailers[0]).toMatchObject({ source: "youtube", type: "Trailer", official: true });
    expect(trailers[0].key).toMatch(/^[\w-]{11}$/);
    expect(trailers[0].name).toMatch(/Official Trailer$/);
  });

  it("remembers an answer instead of asking YouTube again", async () => {
    await call("603");
    await call("603");
    const stats = (await (await fetch(`${base}/__stats`)).json()) as { byPath: Record<string, number> };
    expect(stats.byPath["/3/movie/603/videos"]).toBe(1);
  });

  it("answers TMDB's list alone, cached for a day, when there is no YouTube key", async () => {
    delete process.env.YOUTUBE_API_KEY;
    const res = await call("603");
    expect(await res.json()).toEqual({ trailers: [] });
    expect(res.headers.get("Cache-Control")).toBe("public, s-maxage=86400");
  });

  it("answers an empty list uncached when YouTube's quota is exhausted, then tries again", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    process.env.YOUTUBE_API_KEY = "quota-exceeded";
    const res = await call("603");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ trailers: [] });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("quota-exceeded");

    process.env.YOUTUBE_API_KEY = "test-youtube-key";
    const again = await call("603");
    expect(((await again.json()) as TrailerList).trailers).toHaveLength(1);
  });

  it("answers 400 for a bad id and 404 for an unknown film", async () => {
    expect((await call("abc")).status).toBe(400);
    expect((await call("0")).status).toBe(400);
    expect((await call("999999999")).status).toBe(404);
  });
});
