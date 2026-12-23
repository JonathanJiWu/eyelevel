/**
 * Importing from Letterboxd and IMDb: reading the exports, planning what's
 * saved (pure: no database), and the server's matching of films to TMDB's.
 */
import { Timestamp } from "firebase/firestore";
import { importedListId, planImport, uniqueListName, type ImportOptions, type Matches } from "@/src/data/imports";
import type { LibraryState } from "@/src/data/library";
import { LIMITS, type LibraryEntry, type Watchlist } from "@/src/data/types";
import { detectSource, exportDate, filmsToMatch, letterboxdLogId, parseExport, parseImdb, parseLetterboxd, reviewText, type ImportFile } from "@/src/lib/imports";
import { takeImportBudget, __resetRateLimits } from "@/src/server/rateLimit";
import { matchFilms, parseMatchBody, pickMatch, titleKey } from "@/src/server/imports";
import * as tmdb from "@/src/server/tmdb";
import type { MatchedFilm, MovieSummary } from "@/src/types/movies";

const TODAY = "2026-12-13";
const csv = (...lines: string[]) => lines.join("\n");

const LETTERBOXD: ImportFile[] = [
  { name: "profile.csv", text: csv("Date Joined,Username,Given Name", "2020-01-01,someone,Some") },
  {
    name: "diary.csv",
    text: csv(
      "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date",
      "2024-01-02,The Matrix,1999,https://boxd.it/aaa1,4.5,,\"cinema, IMAX\",2024-01-01",
      "2024-02-02,Heat,1995,https://boxd.it/bbb2,3,Yes,,2024-02-01",
      "2024-03-02,Heat,1995,https://boxd.it/ccc3,3.5,Yes,,2024-03-01",
      "2024-04-02,Up,2009,https://boxd.it/ddd4,,,,2031-01-01",
      ",,,,,,,",
    ),
  },
  {
    name: "reviews.csv",
    text: csv(
      "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date",
      // Joined by address…
      "2024-02-02,Heat,1995,https://boxd.it/bbb2,3,Yes,\"Long<br />but <i>great</i> &amp; tense.\",,2024-02-01",
      // …or, when the addresses differ, by film and day.
      "2024-03-02,Heat,1995,https://boxd.it/zzz9,3.5,Yes,Even better.,,2024-03-01",
      // A review of a viewing that isn't in the diary file.
      "2023-06-02,Jaws,1975,https://boxd.it/eee5,4,,Bigger boat.,,2023-06-01",
    ),
  },
  { name: "ratings.csv", text: csv("Date,Name,Year,Letterboxd URI,Rating", "2024-01-02,The Matrix,1999,https://boxd.it/f1,5", "2022-05-05,Alien,1979,https://boxd.it/f2,4") },
  { name: "watched.csv", text: csv("Date,Name,Year,Letterboxd URI", "2021-07-07,Parasite,2019,https://boxd.it/f3") },
  { name: "likes/films.csv", text: csv("Date,Name,Year,Letterboxd URI", "2024-03-05,Heat,1995,https://boxd.it/f4") },
  { name: "watchlist.csv", text: csv("Date,Name,Year,Letterboxd URI", "2024-04-01,Dune,2021,https://boxd.it/f5", "2024-04-02,Spirited Away,2001,https://boxd.it/f6") },
  {
    name: "lists/favourite-films.csv",
    text: csv(
      "Letterboxd list export v7",
      "Date,Name,Tags,URL,Description",
      "2024-05-01,Favourite films,,https://letterboxd.com/someone/list/favourite-films/,\"The best, in order.\"",
      "",
      "Position,Name,Year,URL,Description",
      "1,Heat,1995,https://boxd.it/f7,",
      "2,The Matrix,1999,https://boxd.it/f8,",
    ),
  },
  { name: "deleted/diary.csv", text: csv("Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date", "2020-01-02,Cats,2019,https://boxd.it/x,0.5,,,2020-01-01") },
  { name: "likes/reviews.csv", text: csv("Date,Name,Year,Letterboxd URI", "2024-01-01,Other,2000,https://boxd.it/y") },
];

const IMDB_RATINGS: ImportFile = {
  name: "ratings.csv",
  text: csv(
    "Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors",
    "tt0133093,9,2023-05-01,The Matrix,The Matrix,https://www.imdb.com/title/tt0133093/,Movie,8.7,136,1999,Action,2000000,1999-03-31,Lana Wachowski",
    "tt0903747,10,2023-05-02,Breaking Bad,Breaking Bad,https://www.imdb.com/title/tt0903747/,TV Series,9.5,49,2008,Crime,2000000,2008-01-20,",
    "tt0113277,7,2023-05-03,Heat,Heat,https://www.imdb.com/title/tt0113277/,movie,8.3,170,1995,Crime,700000,1995-12-15,Michael Mann",
  ),
};
const IMDB_WATCHLIST: ImportFile = {
  name: "WATCHLIST.csv",
  text: csv(
    "Position,Const,Created,Modified,Description,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors,Your Rating,Date Rated",
    "1,tt0078748,2022-01-01,2022-01-01,,Alien,Alien,https://www.imdb.com/title/tt0078748/,Movie,8.5,117,1979,Horror,900000,1979-05-25,Ridley Scott,,",
    "2,tt0944947,2022-01-02,2022-01-02,,Game of Thrones,Game of Thrones,https://www.imdb.com/title/tt0944947/,tvSeries,9.2,57,2011,Drama,2000000,2011-04-17,,,",
  ),
};
const IMDB_LIST: ImportFile = {
  name: "ls012345678.csv",
  text: csv("Position,Const,Created,Title,Year,Title Type,Your Rating", "1,tt0073195,2021-01-01,Jaws,1975,Movie,8"),
};

describe("reading exports", () => {
  it("tells Letterboxd from IMDb, and neither", () => {
    expect(detectSource(LETTERBOXD)).toBe("letterboxd");
    expect(detectSource([IMDB_RATINGS])).toBe("imdb");
    expect(detectSource([{ name: "notes.csv", text: "a,b\n1,2" }])).toBeNull();
    expect(parseExport([{ name: "notes.csv", text: "a,b\n1,2" }])).toBeNull();
    // A Letterboxd list file on its own.
    expect(detectSource([LETTERBOXD[8]])).toBe("letterboxd");
  });

  it("reads dates and cleans review HTML", () => {
    expect(exportDate("2024-02-29")).toBe("2024-02-29");
    expect(exportDate("2023-02-29")).toBeNull();
    expect(exportDate("")).toBeNull();
    expect(exportDate("nonsense")).toBeNull();
    expect(reviewText("One<br>two<br />three</p><p>Four &amp; &lt;five&gt; &quot;six&quot; &#39;7&#39; &#x2764; &#55357;")).toBe("One\ntwo\nthree\n\nFour & <five> \"six\" '7' ❤");
  });

  it("gives Letterboxd viewings stable ids", () => {
    expect(letterboxdLogId("https://boxd.it/AbC12", "x")).toBe("lb-AbC12");
    expect(letterboxdLogId("https://letterboxd.com/someone/film/heat/1/", "x")).toBe("lb-1");
    const a = letterboxdLogId("", "heat|2024-01-01|0");
    expect(a).toMatch(/^lb-x[0-9a-z]+$/);
    expect(letterboxdLogId(undefined, "heat|2024-01-01|0")).toBe(a);
  });
});

describe("Letterboxd", () => {
  const parsed = parseLetterboxd(LETTERBOXD, TODAY);

  it("reads the diary with its reviews, rewatches and tags", () => {
    expect(parsed.logs.map((l) => [l.id, l.film.title, l.watchedOn, l.loggedOn, l.rating, l.rewatch, l.tags])).toEqual([
      ["lb-aaa1", "The Matrix", "2024-01-01", "2024-01-02", 4.5, false, ["cinema", "imax"]],
      ["lb-bbb2", "Heat", "2024-02-01", "2024-02-02", 3, true, []],
      ["lb-ccc3", "Heat", "2024-03-01", "2024-03-02", 3.5, true, []],
      // A watched date in the future falls back to when it was logged.
      ["lb-ddd4", "Up", "2024-04-02", "2024-04-02", null, false, []],
      ["lb-eee5", "Jaws", "2023-06-01", "2023-06-02", 4, false, []],
    ]);
    expect(parsed.logs[1].review).toBe("Long\nbut great & tense.");
    expect(parsed.logs[2].review).toBe("Even better.");
    expect(parsed.logs[4].review).toBe("Bigger boat.");
    expect(parsed.logs[0].review).toBe("");
  });

  it("puts a liked film's heart on its latest viewing", () => {
    expect(parsed.logs.filter((l) => l.liked).map((l) => l.id)).toEqual(["lb-ccc3"]);
  });

  it("reads ratings, watched films and likes", () => {
    const film = (title: string) => parsed.films.find((f) => f.film.title === title);
    expect(film("The Matrix")).toMatchObject({ rating: 5, ratedOn: "2024-01-02", watched: true, watchedOn: "2024-01-01" });
    // Rated there means seen.
    expect(film("Alien")).toMatchObject({ rating: 4, watched: true, watchedOn: "2022-05-05" });
    expect(film("Parasite")).toMatchObject({ rating: null, watched: true, watchedOn: "2021-07-07" });
    expect(film("Heat")).toMatchObject({ liked: true, watched: true, watchedOn: "2024-03-01", rating: 3.5 });
    expect(film("Dune")).toBeUndefined();
  });

  it("reads the watchlist with when each film went in, and lists with their header", () => {
    expect(parsed.lists.map((l) => [l.kind, l.name, l.description, l.films.map((f) => [f.film.title, f.addedOn])])).toEqual([
      [
        "watchlist",
        "Watchlist",
        "",
        [
          ["Dune", "2024-04-01"],
          ["Spirited Away", "2024-04-02"],
        ],
      ],
      [
        "list",
        "Favourite films",
        "The best, in order.",
        [
          ["Heat", null],
          ["The Matrix", null],
        ],
      ],
    ]);
  });

  it("leaves deleted things, profile and liked reviews out", () => {
    expect(parsed.used.sort()).toEqual(["diary.csv", "likes/films.csv", "lists/favourite-films.csv", "ratings.csv", "reviews.csv", "watched.csv", "watchlist.csv"]);
    expect(parsed.ignored.sort()).toEqual(["deleted/diary.csv", "likes/reviews.csv", "profile.csv"]);
    expect(parsed.logs.some((l) => l.film.title === "Cats")).toBe(false);
  });

  it("names each film once for matching, with keys the server accepts", () => {
    const films = filmsToMatch(parsed);
    expect(films.map((f) => f.title).sort()).toEqual(["Alien", "Dune", "Heat", "Jaws", "Parasite", "Spirited Away", "The Matrix", "Up"]);
    const long = parseLetterboxd([{ name: "watchlist.csv", text: csv("Date,Name,Year,Letterboxd URI", `2024-01-01,${"Very long title ".repeat(30)},2000,https://boxd.it/q`) }], TODAY);
    const [ref] = filmsToMatch(long);
    expect(ref.key.length).toBeLessThanOrEqual(200);
    expect(parseMatchBody({ films: [{ key: ref.key, title: ref.title, year: ref.year }] })).not.toEqual(expect.any(String));
  });
});

describe("IMDb", () => {
  const parsed = parseImdb([IMDB_RATINGS, IMDB_WATCHLIST, IMDB_LIST], TODAY);

  it("reads ratings on IMDb's 10-point scale as half stars, and skips what isn't a film", () => {
    expect(parsed.films.map((f) => [f.film.key, f.rating, f.ratedOn, f.watched])).toEqual([
      ["imdb:tt0133093", 4.5, "2023-05-01", true],
      ["imdb:tt0113277", 3.5, "2023-05-03", true],
      ["imdb:tt0073195", 4, null, true],
    ]);
    expect(parsed.logs).toEqual([]);
    expect(parsed.skipped).toEqual([
      { title: "Breaking Bad", reason: "TV Series" },
      { title: "Game of Thrones", reason: "tvSeries" },
    ]);
  });

  it("reads the watchlist and lists, named from their files", () => {
    expect(parsed.lists.map((l) => [l.kind, l.name, l.films.map((f) => [f.film.imdbId, f.addedOn])])).toEqual([
      ["watchlist", "Watchlist", [["tt0078748", "2022-01-01"]]],
      ["list", "IMDb list", [["tt0073195", "2021-01-01"]]],
    ]);
    expect(parseImdb([{ ...IMDB_LIST, name: "Best of the 70s.csv" }], TODAY).lists[0].name).toBe("Best of the 70s");
  });

  it("reports each left-out title once", () => {
    const twice = parseExport([IMDB_RATINGS, { ...IMDB_RATINGS, name: "ratings (1).csv" }], TODAY)!;
    expect(twice.skipped).toEqual([{ title: "Breaking Bad", reason: "TV Series" }]);
  });
});

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------

const NOW = new Date(2026, 11, 13, 12).getTime();
const ts = (ms: number) => Timestamp.fromMillis(ms);
const film = (id: number, title: string, year: number): MatchedFilm => ({
  id,
  title,
  posterPath: `/p${id}.jpg`,
  releaseDate: `${year}-06-01`,
  year,
  genreIds: [18],
  voteAverage: 7,
  originalLanguage: "en",
});
const FILMS: Record<string, MatchedFilm> = {
  "the matrix": film(603, "The Matrix", 1999),
  heat: film(949, "Heat", 1995),
  up: film(14160, "Up", 2009),
  jaws: film(578, "Jaws", 1975),
  alien: film(348, "Alien", 1979),
  parasite: film(496243, "Parasite", 2019),
  dune: film(438631, "Dune", 2021),
};
const matchesFor = (refs: ReturnType<typeof filmsToMatch>): Matches => Object.fromEntries(refs.map((f) => [f.key, FILMS[f.title.toLowerCase()] ?? null]));
const list = (id: string, name: string): Watchlist => ({ id, name, description: "", visibility: "friends", collection: null, createdAt: ts(1), updatedAt: ts(1) });
const entry = (f: MatchedFilm, extra: Partial<LibraryEntry> = {}): LibraryEntry => ({
  movieId: f.id,
  title: f.title,
  posterPath: f.posterPath,
  releaseDate: f.releaseDate,
  year: f.year,
  genreIds: f.genreIds,
  voteAverage: f.voteAverage,
  originalLanguage: f.originalLanguage,
  listIds: [],
  watched: false,
  watchedAt: null,
  rating: null,
  ratedAt: null,
  liked: false,
  addedAt: ts(5),
  updatedAt: ts(5),
  ...extra,
});
const ALL: ImportOptions = { logs: true, films: true, watchlist: true, lists: true, visibility: "friends" };
const state = (over: Partial<LibraryState> = {}): LibraryState => ({ lists: [list("w1", "Watchlist")], library: [], privacy: { shareWatched: true, shareRatings: true }, ...over });

describe("planning an import", () => {
  const parsed = parseLetterboxd(LETTERBOXD, TODAY);
  const matches = matchesFor(filmsToMatch(parsed));

  it("adds the diary, films and lists, finding your Watchlist", () => {
    const plan = planImport(state(), parsed, matches, ALL, new Set(), NOW);
    expect(plan.logs.map((l) => [l.id, l.movie.movieId, l.input.rating, l.input.visibility])).toEqual([
      ["lb-aaa1", 603, 4.5, "friends"],
      ["lb-bbb2", 949, 3, "friends"],
      ["lb-ccc3", 949, 3.5, "friends"],
      ["lb-ddd4", 14160, null, "friends"],
      ["lb-eee5", 578, 4, "friends"],
    ]);
    // Imported entries keep when they were logged, never later than a day ago.
    for (const log of plan.logs) expect(log.loggedAt.toMillis()).toBeLessThanOrEqual(NOW - 86_400_000 + plan.logs.length);
    expect(plan.lists).toEqual([
      { id: "w1", name: "Watchlist", kind: "watchlist", created: false, added: 1 },
      { id: importedListId("letterboxd", parsed.lists[1]), name: "Favourite films", kind: "list", created: true, added: 2 },
    ]);
    expect(plan.newLists).toEqual([expect.objectContaining({ name: "Favourite films", description: "The best, in order.", visibility: "friends" })]);
    const byId = new Map(plan.entries.map((e) => [e.movieId, e]));
    expect(byId.get(603)).toMatchObject({ watched: true, rating: 5, liked: false, listIds: [plan.lists[1].id] });
    expect(byId.get(949)).toMatchObject({ watched: true, rating: 3.5, liked: true });
    expect(byId.get(438631)).toMatchObject({ watched: false, rating: null, listIds: ["w1"] });
    // Spirited Away wasn't found in the movie database.
    expect(plan.notFound.map((f) => f.title)).toEqual(["Spirited Away"]);
    expect(plan.films).toBe(plan.entries.length);
    // The state after, for the friends-visible index.
    expect(plan.after.lists.map((l) => l.name)).toEqual(["Watchlist", "Favourite films"]);
    expect(plan.after.library).toHaveLength(plan.entries.length);
  });

  it("keeps what's here: ratings stay, likes and lists add up", () => {
    const here = state({ library: [entry(FILMS.heat, { rating: 1, liked: false, listIds: ["w1"], watched: true, watchedAt: ts(9) })] });
    const plan = planImport(here, parsed, matches, ALL, new Set(), NOW);
    const heat = plan.entries.find((e) => e.movieId === 949)!;
    expect(heat).toMatchObject({ rating: 1, liked: true, watched: true, watchedAt: ts(9) });
    expect(heat.listIds).toEqual(["w1", plan.lists[1].id]);
  });

  it("does only the parts chosen, privately if asked", () => {
    const plan = planImport(state(), parsed, matches, { logs: false, films: false, watchlist: false, lists: true, visibility: "private" }, new Set(), NOW);
    expect(plan.logs).toEqual([]);
    expect(plan.lists.map((l) => l.kind)).toEqual(["list"]);
    expect(plan.newLists[0].visibility).toBe("private");
    expect(plan.entries.map((e) => [e.movieId, e.watched, e.rating])).toEqual([
      [949, false, null],
      [603, false, null],
    ]);
  });

  it("puts imported lists in order: ranked lists first film on top, watchlists newest first", () => {
    const plan = planImport(state({ lists: [] }), parsed, matches, { ...ALL, logs: false, films: false }, new Set(), NOW);
    const added = (id: number) => plan.entries.find((e) => e.movieId === id)!.addedAt!.toMillis();
    expect(added(949)).toBeGreaterThan(added(603)); // Heat is no. 1 in the list
    // A new "Watchlist" when there's none.
    expect(plan.newLists.map((l) => [l.id, l.name])).toEqual([
      ["lb-watchlist", "Watchlist"],
      [importedListId("letterboxd", parsed.lists[1]), "Favourite films"],
    ]);
  });

  it("adds nothing twice: imported before, or planned from the state after", () => {
    const first = planImport(state(), parsed, matches, ALL, new Set(), NOW);
    const again = planImport(first.after, parsed, matches, ALL, new Set(first.logs.map((l) => l.id)), NOW);
    expect(again).toMatchObject({ logs: [], entries: [], newLists: [], films: 0, alreadyLogged: 5 });
    expect(again.lists.every((l) => !l.created && l.added === 0)).toBe(true);
  });

  it("names new lists apart from yours, and stops at the most lists allowed", () => {
    const taken = new Set(["favourite films", "favourite films (letterboxd)"]);
    expect(uniqueListName("Favourite films", taken, "Letterboxd")).toBe("Favourite films (Letterboxd 2)");
    expect(uniqueListName("x".repeat(60), new Set(["x".repeat(60)]), "IMDb")).toHaveLength(LIMITS.listName);
    expect(uniqueListName("   ", new Set(), "IMDb")).toBe("Imported list");
    const mine = state({ lists: [list("w1", "Watchlist"), list("f1", "Favourite films")] });
    expect(planImport(mine, parsed, matches, ALL, new Set(), NOW).newLists[0].name).toBe("Favourite films (Letterboxd)");
    const full = state({ lists: Array.from({ length: LIMITS.listsPerUser }, (_, i) => list(`l${i}`, i ? `List ${i}` : "Watchlist")) });
    const plan = planImport(full, parsed, matches, ALL, new Set(), NOW);
    expect(plan.newLists).toEqual([]);
    expect(plan.listsLeftOut).toEqual(["Favourite films"]);
    expect(plan.lists.map((l) => l.id)).toEqual(["l0"]);
  });

  it("keeps each film within the most lists a film can be in", () => {
    const lists = Array.from({ length: LIMITS.listIdsPerMovie }, (_, i) => list(`l${i}`, i ? `List ${i}` : "Watchlist"));
    const full = state({ lists, library: [entry(FILMS.heat, { listIds: lists.map((l) => l.id) })] });
    const plan = planImport(full, parsed, matches, { ...ALL, lists: false }, new Set(), NOW);
    const heat = plan.entries.find((e) => e.movieId === 949)!;
    expect(heat.listIds).toHaveLength(LIMITS.listIdsPerMovie);
  });

  it("plans an IMDb import: ratings and lists, no diary", () => {
    const imdb = parseImdb([IMDB_RATINGS, IMDB_WATCHLIST, IMDB_LIST], TODAY);
    const byImdb: Matches = { "imdb:tt0133093": FILMS["the matrix"], "imdb:tt0113277": FILMS.heat, "imdb:tt0078748": FILMS.alien, "imdb:tt0073195": null };
    const plan = planImport(state(), imdb, byImdb, ALL, new Set(), NOW);
    expect(plan.logs).toEqual([]);
    expect(plan.entries.map((e) => [e.movieId, e.rating, e.watched, e.listIds])).toEqual([
      [603, 4.5, true, []],
      [949, 3.5, true, []],
      [348, null, false, ["w1"]],
    ]);
    expect(plan.newLists.map((l) => [l.id, l.name])).toEqual([[importedListId("imdb", imdb.lists[1]), "IMDb list"]]);
    expect(plan.notFound.map((f) => f.title)).toEqual(["Jaws"]);
    // Rated on the day: the rating's date.
    expect(plan.entries[0].ratedAt!.toMillis()).toBe(new Date(2023, 4, 1, 12).getTime());
  });
});

// ---------------------------------------------------------------------------
// Matching on the server
// ---------------------------------------------------------------------------

const summary = (id: number, title: string, year: number | null, originalTitle: string | null = null): MovieSummary => ({
  id,
  title,
  originalTitle,
  overview: "",
  posterPath: null,
  backdropPath: null,
  releaseDate: year ? `${year}-01-01` : null,
  year,
  genreIds: [],
  voteAverage: 0,
  voteCount: 0,
  popularity: 0,
  originalLanguage: "en",
});

describe("matching films", () => {
  it("compares titles without accents, case, punctuation or a leading article", () => {
    expect(titleKey("The Matrix")).toBe("matrix");
    expect(titleKey("Amélie")).toBe("amelie");
    expect(titleKey("Crouching Tiger, Hidden Dragon")).toBe("crouching tiger hidden dragon");
    expect(titleKey("Fast & Furious")).toBe("fast and furious");
    expect(titleKey("A Quiet Place")).toBe("quiet place");
  });

  it("picks the same title within a year, or the top result of a search narrowed to the year", () => {
    const results = [summary(1, "Dune", 1984), summary(2, "Dune", 2021), summary(3, "Dune: Part Two", 2024)];
    expect(pickMatch(results, "Dune", 2021, false)?.id).toBe(2);
    expect(pickMatch(results, "Dune", 2022, false)?.id).toBe(2);
    expect(pickMatch(results, "Dune", 1990, false)).toBeNull();
    expect(pickMatch([summary(4, "Parasite", 2019, "기생충")], "기생충", 2019, false)?.id).toBe(4);
    // Different title: only trusted when the search was narrowed to that very year.
    expect(pickMatch([summary(5, "Spirited Away", 2001)], "Sen to Chihiro", 2001, true)?.id).toBe(5);
    expect(pickMatch([summary(5, "Spirited Away", 2001)], "Sen to Chihiro", 2001, false)).toBeNull();
    expect(pickMatch([], "Anything", 2001, true)).toBeNull();
    // No year to go on: the same title.
    expect(pickMatch(results, "Dune: Part Two", null, false)?.id).toBe(3);
  });

  it("checks what's asked", () => {
    expect(parseMatchBody(null)).toEqual(expect.any(String));
    expect(parseMatchBody({ films: [] })).toMatch(/No films/);
    expect(parseMatchBody({ films: Array.from({ length: 51 }, (_, i) => ({ key: `k${i}`, title: "x" })) })).toMatch(/At most 50/);
    expect(parseMatchBody({ films: [{ key: "k" }] })).toMatch(/IMDb id or a title/);
    expect(parseMatchBody({ films: [{ key: "k".repeat(201), title: "x" }] })).toMatch(/key/);
    expect(
      parseMatchBody({
        films: [
          { key: "a", imdbId: "tt0133093", title: "The Matrix", year: 1999 },
          { key: "a", title: "dupe" },
          { key: "b", imdbId: "nm0000206", title: "  Heat  ", year: 1500 },
        ],
      }),
    ).toEqual([
      { key: "a", imdbId: "tt0133093", title: "The Matrix", year: 1999 },
      { key: "b", imdbId: null, title: "Heat", year: null },
    ]);
  });

  it("answers in time with what it found, leaving slow lookups to be asked again", async () => {
    const lookup = jest.spyOn(tmdb, "tmdbGet").mockImplementation(((path: string) =>
      path === "/find/tt0000001"
        ? Promise.resolve({ movie_results: [{ id: 1, title: "Quick", release_date: "2000-01-01" }] })
        : new Promise(() => undefined)) as typeof tmdb.tmdbGet);
    try {
      const films = [
        { key: "quick", imdbId: "tt0000001", title: null, year: null },
        { key: "slow", imdbId: "tt0000002", title: null, year: null },
      ];
      const answer = await matchFilms(films, { answerWithinMs: 50 });
      expect(Object.keys(answer.matches)).toEqual(["quick"]);
      expect(answer.complete).toBe(false);
      // Out of time before starting: nothing found, nothing lost.
      lookup.mockClear();
      await expect(matchFilms(films, { startWithinMs: 0 })).resolves.toEqual({ matches: {}, complete: false });
      expect(lookup).not.toHaveBeenCalled();
    } finally {
      lookup.mockRestore();
    }
  });

  it("budgets films per client", () => {
    __resetRateLimits();
    process.env.IMPORT_RATE_LIMIT_BURST = "100";
    process.env.IMPORT_RATE_LIMIT_PER_SECOND = "10";
    try {
      expect(takeImportBudget("ip", 60, 0)).toEqual({ ok: true });
      expect(takeImportBudget("ip", 50, 0)).toEqual({ ok: false, retryAfter: 1 });
      expect(takeImportBudget("other", 50, 0)).toEqual({ ok: true });
      // Ten films a second come back.
      expect(takeImportBudget("ip", 50, 1000)).toEqual({ ok: true });
    } finally {
      delete process.env.IMPORT_RATE_LIMIT_BURST;
      delete process.env.IMPORT_RATE_LIMIT_PER_SECOND;
      __resetRateLimits();
    }
  });
});
