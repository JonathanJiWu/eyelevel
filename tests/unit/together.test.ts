import { compareParticipants, type Participant, type ParticipantMovie } from "@/src/lib/compare";
import { defaultFilters, type MovieFilters } from "@/src/lib/filters";
import {
  buildGroup,
  compareFilms,
  filterFilms,
  filtersNeedFacts,
  groupLabel,
  inView,
  matchesFilm,
  matchesSuggestion,
  matchScore,
  namesLabel,
  newToGroup,
  NO_LOOKUPS,
  parseRecentGroups,
  personKey,
  pickForUs,
  recommendationSeeds,
  rememberGroup,
  selectFilms,
  sortNeedsFacts,
  viewCounts,
  viewFilms,
  viewLabel,
  type FilmLookups,
  type GroupFilm,
} from "@/src/lib/together";
import type { FilmFacts, Recommendation, WatchAvailability } from "@/src/types/movies";

function person(uid: string, movies: Record<number, Partial<ParticipantMovie> & { title?: string }>): Participant {
  const map = new Map<number, ParticipantMovie>();
  for (const [id, m] of Object.entries(movies)) {
    map.set(Number(id), { title: `Film ${id}`, posterPath: null, year: 2000, genreIds: [], saved: false, watched: false, rating: null, ...m });
  }
  return { uid, name: uid, movies: map };
}

const want = { saved: true };
const seen = { watched: true };

function facts(id: number, extra: Partial<FilmFacts> = {}): FilmFacts {
  return {
    id,
    title: `Film ${id}`,
    posterPath: null,
    releaseDate: "2000-01-01",
    year: 2000,
    genreIds: [18],
    voteAverage: 7,
    voteCount: 1000,
    popularity: 10,
    originalLanguage: "en",
    runtime: 100,
    certification: "PG",
    keywordIds: [],
    companyIds: [],
    countries: ["US"],
    ...extra,
  };
}

const filters = (patch: Partial<MovieFilters> = {}): MovieFilters => ({ ...defaultFilters(), ...patch });
const lookups = (patch: Partial<FilmLookups>): FilmLookups => ({ ...NO_LOOKUPS, ...patch });
const offers = (stream: number[]): WatchAvailability => ({ region: "US", link: null, stream: stream.map((id) => ({ id, name: `S${id}`, logoPath: null, priority: 0 })), free: [], rent: [], buy: [] });
const ids = (films: GroupFilm[]) => films.map((f) => f.id);

describe("building a group", () => {
  it("lines everyone's films up: who wants, has seen and rated each", () => {
    const group = buildGroup([
      person("me", { 1: { ...want, genreIds: [18] }, 2: { ...seen, rating: 4 } }),
      person("ana", { 1: { ...want, posterPath: "/p1.jpg", genreIds: [18, 35, 80] }, 3: want }),
      person("ben", { 1: { ...want, watched: true, rating: 5 }, 2: { ...seen, rating: 5 } }),
    ]);
    expect(group.members).toEqual(["me", "ana", "ben"]);
    const film = group.byId.get(1)!;
    expect(film).toMatchObject({ wantedBy: ["me", "ana", "ben"], seenBy: ["ben"], ratings: { ben: 5 }, posterPath: "/p1.jpg", genreIds: [18, 35, 80] });
    expect(group.byId.get(2)).toMatchObject({ wantedBy: [], seenBy: ["me", "ben"], ratings: { me: 4, ben: 5 } });
    expect(group.films).toHaveLength(3);
  });

  it("sorts films into views", () => {
    const group = buildGroup([
      person("me", { 1: want, 2: want, 3: want, 5: seen }),
      person("ana", { 1: want, 2: want, 4: want, 5: seen }),
      person("ben", { 1: want, 4: want, 6: want }),
    ]);
    const view = (v: Parameters<typeof viewFilms>[1]) => ids(viewFilms(group, v, false)).sort((a, b) => a - b);
    expect(view("all")).toEqual([1]);
    expect(view("some")).toEqual([2, 4]);
    expect(view("mine")).toEqual([3]);
    expect(view("theirs")).toEqual([4, 6]);
    expect(view("seen")).toEqual([5]);
    expect(inView(group.byId.get(1)!, "all", ["me"])).toBe(false);
  });

  it("offers 'some of you' only to groups of three or more, and can hide what anyone has seen", () => {
    const pair = buildGroup([person("me", { 1: want, 2: { ...want, watched: true } }), person("ana", { 1: want, 2: want })]);
    expect(viewCounts(pair, false)).toEqual([
      { view: "all", count: 2 },
      { view: "mine", count: 0 },
      { view: "theirs", count: 0 },
      { view: "seen", count: 0 },
    ]);
    expect(viewCounts(pair, true)[0]).toEqual({ view: "all", count: 1 });
    const trio = buildGroup([person("me", {}), person("ana", {}), person("ben", {})]);
    expect(viewCounts(trio, true).map((c) => c.view)).toEqual(["all", "some", "mine", "theirs", "seen"]);
  });

  it("scores the match like the profile's taste match", () => {
    const participants = [person("me", { 1: want, 2: want }), person("ana", { 1: want, 3: want, 4: seen })];
    expect(matchScore(buildGroup(participants))).toBe(33);
    expect(matchScore(buildGroup(participants))).toBe(compareParticipants(participants).matchScore);
    expect(matchScore(buildGroup([person("me", { 1: want })]))).toBe(0);
    expect(matchScore(buildGroup([person("me", {}), person("ana", {})]))).toBe(0);
  });
});

describe("filtering a group's films", () => {
  const film = { id: 7, year: 1994 };

  it("checks years from the watchlist alone, without lookups", () => {
    expect(filtersNeedFacts(filters({ decades: ["1990s"] }))).toBe(false);
    expect(matchesFilm(film, filters({ decades: ["1990s"] }), NO_LOOKUPS)).toBe(true);
    expect(matchesFilm(film, filters({ yearFrom: 2000 }), NO_LOOKUPS)).toBe(false);
  });

  it("waits for facts for genres, rating, language and details, and judges them like Discover", () => {
    const comedy = filters({ genres: [35] });
    expect(filtersNeedFacts(comedy)).toBe(true);
    expect(matchesFilm(film, comedy, NO_LOOKUPS)).toBeUndefined();
    const known = lookups({ facts: new Map([[7, facts(7, { genreIds: [18, 35, 80, 10749] })]]) });
    expect(matchesFilm(film, comedy, known)).toBe(true);
    expect(matchesFilm(film, filters({ excludeGenres: [10749] }), known)).toBe(false);
    expect(matchesFilm(film, filters({ ratingMin: 8 }), known)).toBe(false);
    expect(matchesFilm(film, filters({ languages: ["en"] }), known)).toBe(true);
    expect(matchesFilm(film, filters({ runtimes: ["short"] }), known)).toBe(false);
    expect(matchesFilm(film, filters({ certifications: ["PG"] }), known)).toBe(true);
    expect(matchesFilm(film, filters({ countries: ["FR"] }), known)).toBe(false);
    // A film TMDB doesn't know never matches.
    expect(matchesFilm(film, comedy, lookups({ facts: new Map([[7, null]]) }))).toBe(false);
  });

  it("checks people against their filmographies and services against offers", () => {
    const nolan = { id: 525, role: "director" as const };
    const byNolan = filters({ people: [nolan] });
    expect(matchesFilm(film, byNolan, NO_LOOKUPS)).toBeUndefined();
    expect(matchesFilm(film, byNolan, lookups({ filmographies: new Map([[personKey(nolan), new Set([7])]]) }))).toBe(true);
    expect(matchesFilm(film, byNolan, lookups({ filmographies: new Map([[personKey(nolan), new Set([8])]]) }))).toBe(false);

    const onNetflix = filters({ providers: [8], watchRegion: "US" });
    expect(matchesFilm(film, onNetflix, NO_LOOKUPS)).toBeUndefined();
    expect(matchesFilm(film, onNetflix, lookups({ offers: new Map([[7, offers([8])]]) }))).toBe(true);
    expect(matchesFilm(film, onNetflix, lookups({ offers: new Map([[7, offers([9])]]) }))).toBe(false);
    expect(matchesFilm(film, onNetflix, lookups({ offers: new Map([[7, null]]) }))).toBe(false);
  });

  it("treats a known mismatch as final while other lookups are pending", () => {
    const both = filters({ people: [{ id: 525, role: "director" }], providers: [8], watchRegion: "US" });
    expect(matchesFilm(film, both, lookups({ offers: new Map([[7, offers([9])]]) }))).toBe(false);
  });

  it("filters a capped list of candidates and orders what passes by the filters' sort", () => {
    const group = buildGroup([
      person("me", { 1: { ...want, title: "Zodiac" }, 2: { ...want, title: "Alien" }, 3: { ...want, title: "Heat" } }),
      person("ana", { 1: want, 2: want, 3: want }),
    ]);
    // Only the first two candidates are checked (the screen caps big groups).
    const candidates = viewFilms(group, "all", true).slice(0, 2);
    const byRating = filters({ sort: "rating", ratingMin: 6 });
    const known = lookups({ facts: new Map([[1, facts(1, { voteAverage: 7.5 })], [2, facts(2, { voteAverage: 8.4 })], [3, facts(3, { voteAverage: 9 })]]) });
    const result = filterFilms(candidates, "all", byRating, known);
    expect(result).toMatchObject({ pending: 0, total: 2 });
    expect(ids(result.films)).toEqual([2, 1]);
    // A film whose facts haven't arrived waits; one TMDB doesn't know is out.
    const halfKnown = lookups({ facts: new Map([[1, null]]) });
    expect(filterFilms(candidates, "all", byRating, halfKnown)).toMatchObject({ films: [], pending: 1, total: 2 });
  });

  it("selects a view's matching films in order and counts the ones still waiting", () => {
    const group = buildGroup([
      person("me", { 1: { ...want, title: "Zodiac" }, 2: { ...want, title: "Alien" }, 3: { ...want, title: "Heat" }, 4: { ...want, title: "Ran", watched: true } }),
      person("ana", { 1: want, 2: want, 3: want, 4: want }),
    ]);
    const all = selectFilms(group, { view: "all", filters: filters(), hideSeen: true }, NO_LOOKUPS);
    expect(all).toMatchObject({ pending: 0, total: 3 });
    expect(all.films.map((f) => f.title)).toEqual(["Alien", "Heat", "Zodiac"]);

    const longOnes = filters({ runtimes: ["long"] });
    const partial = lookups({ facts: new Map([[1, facts(1, { runtime: 157 })], [2, facts(2, { runtime: 117 })]]) });
    const waiting = selectFilms(group, { view: "all", filters: longOnes, hideSeen: false }, partial);
    expect(waiting).toMatchObject({ pending: 2, total: 4 });
    expect(waiting.films.map((f) => f.title)).toEqual(["Zodiac"]);
  });
});

describe("ordering a group's films", () => {
  const group = buildGroup([
    person("me", { 1: { ...want, title: "B", year: 1990 }, 2: { ...want, title: "a", year: null }, 3: { ...want, title: "C", year: 2010 }, 4: { ...seen, rating: 5 }, 5: { ...seen, rating: 3 } }),
    person("ana", { 1: want, 4: { ...seen, rating: 5 }, 5: { ...seen, rating: 3 } }),
    person("ben", { 1: want, 3: want, 5: seen }),
  ]);
  const order = (sort: MovieFilters["sort"], view: "all" | "some" | "mine" | "seen", factMap = new Map<number, FilmFacts>()) =>
    ids([...group.films.filter((f) => (view === "seen" ? f.seenBy.length > 1 : f.wantedBy.length > 0))].sort(compareFilms(sort, view, factMap)));

  it("puts what more of you want first, then goes by title, so lookups never reshuffle it", () => {
    expect(order("relevance", "all")).toEqual([1, 3, 2]);
  });

  it("puts what more of you have seen and liked first in the seen view", () => {
    expect(order("relevance", "seen")).toEqual([5, 4]);
  });

  it("orders by year (undated last), title, rating and popularity", () => {
    expect(order("newest", "all")).toEqual([3, 1, 2]);
    expect(order("oldest", "all")).toEqual([1, 3, 2]);
    expect(order("title", "all")).toEqual([2, 1, 3]);
    expect(sortNeedsFacts("rating")).toBe(true);
    expect(sortNeedsFacts("newest")).toBe(false);
    const factMap = new Map([
      [1, facts(1, { voteAverage: 6, popularity: 50 })],
      [3, facts(3, { voteAverage: 8, popularity: 5 })],
    ]);
    expect(order("rating", "all", factMap)).toEqual([3, 1, 2]);
    expect(order("popularity", "all", factMap)).toEqual([1, 3, 2]);
  });
});

describe("pick for us", () => {
  const group = buildGroup([person("me", { 1: want, 2: want, 3: want }), person("ana", { 1: want })]);
  const films = group.films;

  it("picks from the films, favouring ones more of you want", () => {
    // Weights: film 1 → 3, films 2 and 3 → 2 each (total 7).
    expect(pickForUs(films, () => 0)?.id).toBe(1);
    expect(pickForUs(films, () => 2.9 / 7)?.id).toBe(1);
    expect(pickForUs(films, () => 3.1 / 7)?.id).toBe(2);
    expect(pickForUs(films, () => 0.999)?.id).toBe(3);
    expect(pickForUs([], () => 0)).toBeNull();
  });

  it("doesn't pick the same film twice in a row when there's another", () => {
    expect(pickForUs(films, () => 0, 1)?.id).toBe(2);
    expect(pickForUs([films[0]], () => 0, films[0].id)?.id).toBe(films[0].id);
  });
});

describe("suggestions for the group", () => {
  it("seeds from what more of you want, then shared favourites, then everyone's own picks", () => {
    const group = buildGroup([
      person("me", { 1: want, 2: want, 3: want, 10: { ...seen, rating: 5 }, 11: { ...seen, rating: 2 } }),
      person("ana", { 1: want, 2: want, 4: want, 10: { ...seen, rating: 4 }, 11: { ...seen, rating: 3 } }),
      person("ben", { 1: want, 5: want }),
    ]);
    const seeds = recommendationSeeds(group, 12);
    expect(seeds.slice(0, 3)).toEqual([1, 2, 10]);
    // Not enough shared taste: everyone's own wants fill in, one each in turn.
    expect(seeds.slice(3).sort()).toEqual([3, 4, 5]);
    expect(recommendationSeeds(group, 2)).toEqual([1, 2]);
    expect(recommendationSeeds(group, 12)).toEqual(seeds);
  });

  it("judges suggestions by their own summary first, then by lookups like the group's films", () => {
    const rec: Recommendation = {
      id: 9,
      title: "Suggested",
      originalTitle: null,
      overview: "",
      posterPath: null,
      backdropPath: null,
      releaseDate: "1999-05-01",
      year: 1999,
      genreIds: [878, 28],
      voteAverage: 7.9,
      voteCount: 5000,
      popularity: 40,
      originalLanguage: "en",
      because: [1],
    };
    // Genres, years, score, votes and language: answered by the suggestion itself.
    expect(matchesSuggestion(rec, filters({ genres: [878] }), NO_LOOKUPS)).toBe(true);
    expect(matchesSuggestion(rec, filters({ genres: [35] }), NO_LOOKUPS)).toBe(false);
    expect(matchesSuggestion(rec, filters({ decades: ["1990s"], ratingMin: 7, languages: ["en"] }), NO_LOOKUPS)).toBe(true);
    expect(matchesSuggestion(rec, filters({ votesMin: 10000 }), NO_LOOKUPS)).toBe(false);
    // Length, age rating, themes, studios and countries need its facts.
    const long = filters({ runtimes: ["long"] });
    expect(matchesSuggestion(rec, long, NO_LOOKUPS)).toBeUndefined();
    expect(matchesSuggestion(rec, long, lookups({ facts: new Map([[9, facts(9, { runtime: 160 })]]) }))).toBe(true);
    expect(matchesSuggestion(rec, long, lookups({ facts: new Map([[9, facts(9, { runtime: 95 })]]) }))).toBe(false);
    expect(matchesSuggestion(rec, long, lookups({ facts: new Map([[9, null]]) }))).toBe(false);
    // A summary mismatch is final even while a lookup is pending.
    expect(matchesSuggestion(rec, filters({ genres: [35], runtimes: ["long"] }), NO_LOOKUPS)).toBe(false);
    // People and services: filmographies and offers.
    const nolan = { id: 525, role: "director" as const };
    expect(matchesSuggestion(rec, filters({ people: [nolan] }), NO_LOOKUPS)).toBeUndefined();
    expect(matchesSuggestion(rec, filters({ people: [nolan] }), lookups({ filmographies: new Map([[personKey(nolan), new Set([9])]]) }))).toBe(true);
    expect(matchesSuggestion(rec, filters({ providers: [8], watchRegion: "US" }), lookups({ offers: new Map([[9, offers([9])]]) }))).toBe(false);
  });

  it("keeps only films new to everyone", () => {
    const group = buildGroup([person("me", { 1: want }), person("ana", { 2: seen })]);
    const rec = (id: number) => ({ id, because: [1] }) as unknown as Recommendation;
    expect(newToGroup([rec(1), rec(2), rec(3)], group).map((m) => m.id)).toEqual([3]);
  });
});

describe("labels", () => {
  it("names groups, views and people", () => {
    expect(groupLabel([])).toBe("Just you");
    expect(groupLabel(["Ana"])).toBe("You and Ana");
    expect(groupLabel(["Ana", "Ben", "Cy"])).toBe("You, Ana, Ben and Cy");
    expect(groupLabel(["Ana", "Ben", "Cy", "Di"])).toBe("You and 4 friends");
    expect(viewLabel("all", ["Ana"])).toBe("Both want");
    expect(viewLabel("all", ["Ana", "Ben"])).toBe("All want");
    expect(viewLabel("theirs", ["Ana"])).toBe("Only Ana");
    expect(viewLabel("theirs", ["Ana", "Ben"])).toBe("Only friends");
    expect(namesLabel(["You", "Ana"])).toBe("You and Ana");
    expect(namesLabel(["You", "Ana", "Ben"])).toBe("You, Ana and Ben");
    expect(namesLabel(["You", "Ana", "Ben", "Cy"])).toBe("You, Ana +2");
  });
});

describe("recent groups", () => {
  it("moves a group to the front, ignoring order, and keeps a few", () => {
    let recent: string[][] = [];
    recent = rememberGroup(recent, ["a", "b"]);
    recent = rememberGroup(recent, ["c"]);
    recent = rememberGroup(recent, ["b", "a"]);
    expect(recent).toEqual([["b", "a"], ["c"]]);
    for (const g of ["d", "e", "f"]) recent = rememberGroup(recent, [g]);
    expect(recent).toEqual([["f"], ["e"], ["d"], ["b", "a"]]);
    expect(rememberGroup(recent, [])).toBe(recent);
  });

  it("reads back only what was stored", () => {
    expect(parseRecentGroups(JSON.stringify([["a", "b"], ["c"]]))).toEqual([["a", "b"], ["c"]]);
    expect(parseRecentGroups(null)).toEqual([]);
    expect(parseRecentGroups("not json")).toEqual([]);
    expect(parseRecentGroups(JSON.stringify({ a: 1 }))).toEqual([]);
    expect(parseRecentGroups(JSON.stringify([["ok"], [], ["bad uid!"], [1], "x"]))).toEqual([["ok"]]);
  });
});
