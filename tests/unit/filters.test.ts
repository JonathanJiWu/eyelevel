import {
  countActiveFilters,
  defaultFilters,
  discoverLimitMessage,
  FilterValidationError,
  filtersToParams,
  hasActiveCriteria,
  matchesMovieFacts,
  matchesYears,
  MAX_DISCOVER_QUERIES,
  needsMovieFacts,
  normalizeFilters,
  parseFilters,
  personFilterLabel,
  sameFilters,
  searchNeedsAggregation,
  toTmdbDiscoverQueries,
  yearRanges,
  type DiscoverQuery,
  type MovieFilters,
} from "@/src/lib/filters";

/** The TMDB query for filters that need just one. */
function single(filters: MovieFilters): DiscoverQuery {
  const queries = toTmdbDiscoverQueries(filters);
  expect(queries).toHaveLength(1);
  return queries[0];
}

describe("parseFilters / filtersToParams", () => {
  it("round-trips every filter through URL params", () => {
    const filters = {
      ...defaultFilters(),
      genres: [878, 28],
      genreMode: "all" as const,
      yearFrom: 1990,
      yearTo: 1999,
      ratingMin: 7,
      votesMin: 1000,
      languages: ["zh", "en", "ja"],
      runtimes: ["long" as const, "short" as const],
      certifications: ["R", "PG"],
      sort: "rating" as const,
    };
    const params = filtersToParams(filters);
    expect(params).toEqual({
      genres: "28,878",
      genreMode: "all",
      yearFrom: "1990",
      yearTo: "1999",
      ratingMin: "7",
      votesMin: "1000",
      language: "en,ja,zh",
      runtime: "short,long",
      certification: "PG,R",
      sort: "rating",
    });
    const parsed = parseFilters(new URLSearchParams(params), { strict: true });
    expect(sameFilters(parsed, filters)).toBe(true);
  });

  it("omits defaults so clean URLs stay clean", () => {
    expect(filtersToParams(defaultFilters())).toEqual({});
  });

  it("strict mode rejects invalid values with helpful messages", () => {
    const bad: Record<string, string>[] = [
      { genres: "abc" },
      { genres: "1,2,3,4,5,6,7,8,9,10,11" },
      { yearFrom: "1700" },
      { yearFrom: "2000", yearTo: "1990" },
      { ratingMin: "11" },
      { votesMin: "-1" },
      { language: "eng" },
      { language: "en,eng" },
      { language: "en,fr,de,it,es,pt,ja,ko,zh,cn,hi" },
      { runtime: "huge" },
      { runtime: "short,huge" },
      { certification: "X" },
      { certification: "PG,X" },
      { decades: "1925s" },
      { sort: "random" },
      { genreMode: "some" },
    ];
    for (const params of bad) {
      expect(() => parseFilters(new URLSearchParams(params), { strict: true })).toThrow(FilterValidationError);
    }
  });

  it("lenient mode drops invalid values and fixes swapped year ranges", () => {
    const parsed = parseFilters({ genres: "abc", yearFrom: "2010", yearTo: "2000", ratingMin: "7", sort: "nope" });
    expect(parsed.genres).toEqual([]);
    expect(parsed.yearFrom).toBe(2000);
    expect(parsed.yearTo).toBe(2010);
    expect(parsed.ratingMin).toBe(7);
    expect(parsed.sort).toBe("relevance");
  });

  it("de-duplicates genres and reads expo-router array params", () => {
    expect(parseFilters({ genres: ["28,28,12"] }).genres).toEqual([28, 12]);
  });

  it("reads several values per list filter, and the single values of older links", () => {
    const parsed = parseFilters({ language: "ja|en,ja", country: "kr,JP", certification: "R,G", runtime: "long,short", decades: "1990s,silent" }, { strict: true });
    expect(parsed.languages).toEqual(["en", "ja"]);
    expect(parsed.countries).toEqual(["JP", "KR"]);
    expect(parsed.certifications).toEqual(["G", "R"]);
    expect(parsed.runtimes).toEqual(["short", "long"]);
    expect(parsed.decades).toEqual(["silent", "1990s"]);
    const old = parseFilters({ language: "fr", country: "IT", certification: "PG-13", runtime: "medium" }, { strict: true });
    expect([old.languages, old.countries, old.certifications, old.runtimes]).toEqual([["fr"], ["IT"], ["PG-13"], ["medium"]]);
    // "any" (older links) and every length at once mean no length filter.
    expect(parseFilters({ runtime: "any" }, { strict: true }).runtimes).toEqual([]);
    expect(parseFilters({ runtime: "short,medium,long" }, { strict: true }).runtimes).toEqual([]);
  });

  it("round-trips the cinephile filters", () => {
    const filters = {
      ...defaultFilters(),
      genres: [18],
      excludeGenres: [27, 16],
      votesMin: 50,
      votesMax: 1000,
      countries: ["KR", "JP"],
      decades: ["2000s", "1960s"],
      keywords: [207268, 9807],
      keywordMode: "all" as const,
      companies: [41077, 10342],
      people: [
        { id: 525, role: "director" as const },
        { id: 2037, role: "cast" as const },
      ],
    };
    const params = filtersToParams(filters);
    expect(params).toEqual({
      genres: "18",
      exclude: "16,27",
      decades: "1960s,2000s",
      votesMin: "50",
      votesMax: "1000",
      country: "JP,KR",
      keywords: "9807,207268",
      keywordMode: "all",
      companies: "10342,41077",
      people: "525-director,2037-cast",
    });
    const parsed = parseFilters(new URLSearchParams(params), { strict: true });
    expect(sameFilters(parsed, filters)).toBe(true);
    expect(parsed.people).toEqual(filters.people);
  });

  it("validates the cinephile filters", () => {
    const bad: Record<string, string>[] = [
      { country: "JPN" },
      { country: "JP,JPN" },
      { keywords: "1,2,3,4,5,6" },
      { companies: "x" },
      { people: "525-auteur" },
      { people: "abc" },
      { people: "1-cast,2-cast,3-cast,4-cast" },
      { votesMax: "0" },
      { votesMin: "5000", votesMax: "1000" },
      { keywordMode: "some" },
    ];
    for (const params of bad) {
      expect(() => parseFilters(new URLSearchParams(params), { strict: true })).toThrow(FilterValidationError);
    }
    // Lenient parsing normalizes and drops what it can't use.
    const lenient = parseFilters({ country: "jp", people: "525,525-director,525", genres: "18", exclude: "18,27", votesMin: "5000", votesMax: "1000" });
    expect(lenient.countries).toEqual(["JP"]);
    expect(lenient.people).toEqual([
      { id: 525, role: "any" },
      { id: 525, role: "director" },
    ]);
    expect(lenient.excludeGenres).toEqual([27]); // a genre can't be both required and excluded
    expect(lenient.votesMax).toBeNull();
  });
});

describe("filter state helpers", () => {
  it("puts list filters in URL order, whatever order they were picked in", () => {
    const picked = {
      ...defaultFilters(),
      decades: ["1990s", "silent", "1970s"],
      languages: ["zh", "en", "ja"],
      countries: ["KR", "JP"],
      runtimes: ["long", "short"],
      certifications: ["R", "G"],
    } as MovieFilters;
    const normal = normalizeFilters(picked);
    expect(normal).toMatchObject({
      decades: ["silent", "1970s", "1990s"],
      languages: ["en", "ja", "zh"],
      countries: ["JP", "KR"],
      runtimes: ["short", "long"],
      certifications: ["G", "R"],
    });
    expect(sameFilters(normal, picked)).toBe(true);
    expect(normal).toEqual(parseFilters(filtersToParams(picked)));
    expect(normalizeFilters({ ...picked, runtimes: ["long", "medium", "short"] }).runtimes).toEqual([]);
  });

  it("counts active criteria (sort excluded)", () => {
    expect(countActiveFilters(defaultFilters())).toBe(0);
    expect(countActiveFilters({ ...defaultFilters(), genres: [1, 2], yearFrom: 2000, yearTo: 2001, languages: ["fr", "it"] })).toBe(3);
    // Decades and a typed range are one era criterion; several values of a filter count once.
    expect(countActiveFilters({ ...defaultFilters(), decades: ["1970s", "1990s"], yearFrom: 1975, certifications: ["G", "PG"], runtimes: ["short"] })).toBe(3);
    expect(
      countActiveFilters({
        ...defaultFilters(),
        excludeGenres: [27],
        countries: ["JP", "KR"],
        keywords: [1, 2],
        companies: [3],
        votesMax: 1000,
        people: [
          { id: 1, role: "director" },
          { id: 2, role: "cast" },
        ],
      }),
    ).toBe(7);
    expect(hasActiveCriteria({ ...defaultFilters(), sort: "newest" })).toBe(true);
    expect(hasActiveCriteria(defaultFilters())).toBe(false);
  });

  it("knows when text search must be aggregated server-side", () => {
    expect(searchNeedsAggregation(defaultFilters())).toBe(false);
    expect(searchNeedsAggregation({ ...defaultFilters(), genres: [18] })).toBe(true);
    expect(searchNeedsAggregation({ ...defaultFilters(), sort: "title" })).toBe(true);
    // Runtime and age rating also apply to text search (checked per movie).
    expect(searchNeedsAggregation({ ...defaultFilters(), runtimes: ["short"] })).toBe(true);
    expect(searchNeedsAggregation({ ...defaultFilters(), certifications: ["R"] })).toBe(true);
    expect(searchNeedsAggregation({ ...defaultFilters(), languages: ["ja", "zh"] })).toBe(true);
    expect(searchNeedsAggregation({ ...defaultFilters(), decades: ["1970s"] })).toBe(true);
    expect(needsMovieFacts({ ...defaultFilters(), genres: [18], languages: ["fr"], decades: ["1960s"], sort: "rating" })).toBe(false);
    expect(needsMovieFacts({ ...defaultFilters(), runtimes: ["long"] })).toBe(true);
    expect(needsMovieFacts({ ...defaultFilters(), certifications: ["PG"] })).toBe(true);
  });

  it("matches themes, studios and country of origin from movie details", () => {
    const f = (patch: Partial<ReturnType<typeof defaultFilters>>) => ({ ...defaultFilters(), ...patch });
    const facts = { runtime: 120, certification: "R", keywordIds: [1, 2], companyIds: [41077], countries: ["US", "GB"] };
    expect(needsMovieFacts(f({ keywords: [1] }))).toBe(true);
    expect(needsMovieFacts(f({ companies: [1] }))).toBe(true);
    expect(needsMovieFacts(f({ countries: ["US"] }))).toBe(true);
    expect(matchesMovieFacts(facts, f({ keywords: [1, 9] }))).toBe(true);
    expect(matchesMovieFacts(facts, f({ keywords: [1, 9], keywordMode: "all" }))).toBe(false);
    expect(matchesMovieFacts(facts, f({ keywords: [1, 2], keywordMode: "all" }))).toBe(true);
    expect(matchesMovieFacts(facts, f({ companies: [10342, 41077] }))).toBe(true);
    expect(matchesMovieFacts(facts, f({ companies: [10342] }))).toBe(false);
    expect(matchesMovieFacts(facts, f({ countries: ["GB"] }))).toBe(true);
    expect(matchesMovieFacts(facts, f({ countries: ["FR"] }))).toBe(false);
    expect(matchesMovieFacts(facts, f({ countries: ["FR", "GB"] }))).toBe(true);
    expect(matchesMovieFacts({ runtime: 100, certification: null }, f({ keywords: [1] }))).toBe(false);
  });

  it("labels people filters like film credits", () => {
    expect(personFilterLabel({ id: 525, role: "director" }, "Christopher Nolan")).toBe("Directed by Christopher Nolan");
    expect(personFilterLabel({ id: 151, role: "cinematography" }, "Roger Deakins")).toBe("Shot by Roger Deakins");
    expect(personFilterLabel({ id: 9, role: "any" }, undefined)).toBe("With person #9");
  });

  it("matches runtime buckets and age ratings; unknown values never match", () => {
    const f = (patch: Partial<ReturnType<typeof defaultFilters>>) => ({ ...defaultFilters(), ...patch });
    const movie = (runtime: number | null, certification: string | null = null) => ({ runtime, certification });
    expect(matchesMovieFacts(movie(89), f({ runtimes: ["short"] }))).toBe(true);
    expect(matchesMovieFacts(movie(90), f({ runtimes: ["short"] }))).toBe(false);
    expect(matchesMovieFacts(movie(90), f({ runtimes: ["medium"] }))).toBe(true);
    expect(matchesMovieFacts(movie(150), f({ runtimes: ["medium"] }))).toBe(true);
    expect(matchesMovieFacts(movie(151), f({ runtimes: ["medium"] }))).toBe(false);
    expect(matchesMovieFacts(movie(151), f({ runtimes: ["long"] }))).toBe(true);
    expect(matchesMovieFacts(movie(null), f({ runtimes: ["long"] }))).toBe(false);
    expect(matchesMovieFacts(movie(null), f({}))).toBe(true);
    expect(matchesMovieFacts(movie(120, "PG-13"), f({ certifications: ["PG-13"] }))).toBe(true);
    expect(matchesMovieFacts(movie(120, "PG"), f({ certifications: ["PG-13"] }))).toBe(false);
    expect(matchesMovieFacts(movie(120, null), f({ certifications: ["R"] }))).toBe(false);
    expect(matchesMovieFacts(movie(160, "R"), f({ runtimes: ["long"], certifications: ["R"] }))).toBe(true);
    expect(matchesMovieFacts(movie(100, "R"), f({ runtimes: ["long"], certifications: ["R"] }))).toBe(false);
    // Several values: any of them.
    expect(matchesMovieFacts(movie(89), f({ runtimes: ["short", "long"] }))).toBe(true);
    expect(matchesMovieFacts(movie(120), f({ runtimes: ["short", "long"] }))).toBe(false);
    expect(matchesMovieFacts(movie(170), f({ runtimes: ["short", "long"] }))).toBe(true);
    expect(matchesMovieFacts(movie(120, "PG"), f({ certifications: ["PG", "PG-13"] }))).toBe(true);
    expect(matchesMovieFacts(movie(120, "R"), f({ certifications: ["PG", "PG-13"] }))).toBe(false);
  });
});

describe("toTmdbDiscoverQueries", () => {
  it("maps combined filters to TMDB discover parameters", () => {
    const params = single({
      ...defaultFilters(),
      genres: [28, 12],
      genreMode: "any",
      yearFrom: 1990,
      yearTo: 1999,
      ratingMin: 7,
      languages: ["ja"],
      runtimes: ["long"],
      certifications: ["PG"],
    });
    expect(params).toMatchObject({
      include_adult: false,
      sort_by: "popularity.desc",
      with_genres: "28|12",
      "primary_release_date.gte": "1990-01-01",
      "primary_release_date.lte": "1999-12-31",
      "vote_average.gte": 7,
      "vote_count.gte": 25,
      with_original_language: "ja",
      "with_runtime.gte": 151,
      certification_country: "US",
      certification: "PG",
    });
    expect(params["with_runtime.lte"]).toBeUndefined();
  });

  it("maps the cinephile filters to TMDB discover parameters", () => {
    const params = single({ ...defaultFilters(), excludeGenres: [27, 16], countries: ["FR"], keywords: [1, 2], companies: [41077, 10342], votesMax: 1000 });
    expect(params).toMatchObject({
      without_genres: "27,16",
      with_origin_country: "FR",
      with_keywords: "1|2",
      with_companies: "41077|10342",
      "vote_count.lte": 1000,
    });
    expect(single({ ...defaultFilters(), keywords: [1, 2], keywordMode: "all" }).with_keywords).toBe("1,2");
  });

  it("keeps automatic vote floors below a lesser-known cap and honors an explicit range", () => {
    const capped = single({ ...defaultFilters(), sort: "rating", votesMax: 100 });
    expect(capped["vote_count.gte"]).toBe(50);
    expect(capped["vote_count.lte"]).toBe(100);
    const range = single({ ...defaultFilters(), sort: "rating", ratingMin: 7.2, votesMin: 50, votesMax: 1500 });
    expect(range["vote_count.gte"]).toBe(50);
    expect(range["vote_count.lte"]).toBe(1500);
  });

  it("uses AND for 'match all genres'", () => {
    expect(single({ ...defaultFilters(), genres: [28, 12], genreMode: "all" }).with_genres).toBe("28,12");
  });

  it("adds vote floors so rating/oldest sorts aren't dominated by obscure titles", () => {
    expect(single({ ...defaultFilters(), sort: "rating" })["vote_count.gte"]).toBe(200);
    expect(single({ ...defaultFilters(), sort: "oldest" })["vote_count.gte"]).toBe(10);
    expect(single({ ...defaultFilters(), sort: "rating", votesMin: 10000 })["vote_count.gte"]).toBe(10000);
  });

  it("leaves undated entries out of oldest-first lists", () => {
    expect(single({ ...defaultFilters(), sort: "oldest" })["primary_release_date.gte"]).toBe("1874-01-01");
    expect(single({ ...defaultFilters(), sort: "oldest", yearFrom: 1950 })["primary_release_date.gte"]).toBe("1950-01-01");
    expect(single({ ...defaultFilters(), sort: "oldest", decades: ["silent"] })).toMatchObject({
      "primary_release_date.gte": "1874-01-01",
      "primary_release_date.lte": "1929-12-31",
    });
    expect(single({ ...defaultFilters(), sort: "popularity" })["primary_release_date.gte"]).toBeUndefined();
  });

  it("caps 'newest' at today so unreleased placeholder entries are excluded", () => {
    const params = single({ ...defaultFilters(), sort: "newest" });
    expect(params.sort_by).toBe("primary_release_date.desc");
    expect(params["primary_release_date.lte"]).toBe(new Date().toISOString().slice(0, 10));
    const past = single({ ...defaultFilters(), sort: "newest", yearTo: 1980 });
    expect(past["primary_release_date.lte"]).toBe("1980-12-31");
  });

  it("asks for any of several languages in one query", () => {
    expect(single({ ...defaultFilters(), languages: ["zh", "en", "ja"] }).with_original_language).toBe("en|ja|zh");
  });

  it("keeps adjacent decades and lengths in one range, and splits separate ones", () => {
    const adjacent = single({ ...defaultFilters(), decades: ["1980s", "1970s"] });
    expect(adjacent).toMatchObject({ "primary_release_date.gte": "1970-01-01", "primary_release_date.lte": "1989-12-31" });
    const separate = toTmdbDiscoverQueries({ ...defaultFilters(), decades: ["silent", "1970s", "1990s"] });
    expect(separate.map((q) => [q["primary_release_date.gte"], q["primary_release_date.lte"]])).toEqual([
      [undefined, "1929-12-31"],
      ["1970-01-01", "1979-12-31"],
      ["1990-01-01", "1999-12-31"],
    ]);
    expect(single({ ...defaultFilters(), runtimes: ["short", "medium"] })).toMatchObject({ "with_runtime.lte": 150 });
    expect(single({ ...defaultFilters(), runtimes: ["short", "medium"] })).not.toHaveProperty("with_runtime.gte");
    const lengths = toTmdbDiscoverQueries({ ...defaultFilters(), runtimes: ["long", "short"] });
    expect(lengths.map((q) => [q["with_runtime.gte"], q["with_runtime.lte"]])).toEqual([
      [undefined, 89],
      [151, undefined],
    ]);
  });

  it("asks for one age rating and one country per query, combining every choice", () => {
    const ratings = toTmdbDiscoverQueries({ ...defaultFilters(), certifications: ["R", "G"] });
    expect(ratings.map((q) => [q.certification_country, q.certification])).toEqual([
      ["US", "G"],
      ["US", "R"],
    ]);
    const queries = toTmdbDiscoverQueries({ ...defaultFilters(), genres: [35], countries: ["KR", "JP"], decades: ["1960s", "2000s"] });
    expect(queries).toHaveLength(4);
    for (const q of queries) expect(q.with_genres).toBe("35");
    expect(queries.map((q) => `${q.with_origin_country} ${q["primary_release_date.gte"]}`).sort()).toEqual([
      "JP 1960-01-01",
      "JP 2000-01-01",
      "KR 1960-01-01",
      "KR 2000-01-01",
    ]);
  });

  it("narrows decades to a typed range, and finds nothing when they don't overlap", () => {
    expect(yearRanges({ decades: ["1970s", "1990s"], yearFrom: 1975, yearTo: null })).toEqual([
      { from: 1975, to: 1979 },
      { from: 1990, to: 1999 },
    ]);
    expect(toTmdbDiscoverQueries({ ...defaultFilters(), decades: ["1970s"], yearFrom: 2000 })).toEqual([]);
    const newest = toTmdbDiscoverQueries({ ...defaultFilters(), decades: ["1990s", "2020s"], sort: "newest" });
    const today = new Date().toISOString().slice(0, 10);
    expect(newest.map((q) => q["primary_release_date.lte"])).toEqual(["1999-12-31", today < "2029-12-31" ? today : "2029-12-31"]);
  });

  it("matches release years against decades and a typed range", () => {
    const f = { decades: ["silent", "1990s"], yearFrom: null, yearTo: null };
    expect(matchesYears(1915, f)).toBe(true);
    expect(matchesYears(1929, f)).toBe(true);
    expect(matchesYears(1930, f)).toBe(false);
    expect(matchesYears(1994, f)).toBe(true);
    expect(matchesYears(null, f)).toBe(false);
    expect(matchesYears(null, { decades: [], yearFrom: null, yearTo: null })).toBe(true);
    expect(matchesYears(1992, { decades: ["1990s"], yearFrom: 1995, yearTo: null })).toBe(false);
  });

  it("refuses browsing combinations that need too many queries (but not filmographies)", () => {
    expect(discoverLimitMessage({ ...defaultFilters(), countries: ["US", "FR"], certifications: ["G", "R"] })).toBeNull();
    const broad = { ...defaultFilters(), countries: ["US", "GB", "FR", "IT", "JP"], certifications: ["G", "PG", "R"], decades: ["1950s", "1970s"] };
    expect(toTmdbDiscoverQueries(broad).length).toBeGreaterThan(MAX_DISCOVER_QUERIES);
    expect(discoverLimitMessage(broad)).toMatch(/too broad/);
    expect(discoverLimitMessage({ ...broad, people: [{ id: 525, role: "director" as const }] })).toBeNull();
    expect(discoverLimitMessage({ ...broad, collection: "so-bad-its-good" })).toBeNull();
  });
});

describe("collections and the maximum score", () => {
  it("round-trips a collection and a maximum score through URL params", () => {
    const filters = parseFilters(new URLSearchParams("collection=so-bad-its-good&ratingMax=4.5&votesMin=1000"), { strict: true });
    expect(filters).toMatchObject({ collection: "so-bad-its-good", ratingMax: 4.5, votesMin: 1000 });
    expect(filtersToParams(filters)).toEqual({ collection: "so-bad-its-good", ratingMax: "4.5", votesMin: "1000" });
    expect(countActiveFilters(filters)).toBe(3);
    expect(hasActiveCriteria({ ...defaultFilters(), collection: "nineties-kids" })).toBe(true);
    // A maximum of 10 is no maximum.
    expect(parseFilters({ ratingMax: "10" }).ratingMax).toBeNull();
  });

  it("validates collections and score ranges", () => {
    const strict = (params: string) => () => parseFilters(new URLSearchParams(params), { strict: true });
    expect(strict("collection=nope")).toThrow(FilterValidationError);
    expect(strict("ratingMax=0")).toThrow(/ratingMax/);
    expect(strict("ratingMax=11")).toThrow(/ratingMax/);
    expect(strict("ratingMin=7&ratingMax=5")).toThrow(/cannot be more/);
    // Lenient: unknown collections are dropped, and so is a maximum below the minimum.
    expect(parseFilters({ collection: "nope", ratingMin: "7", ratingMax: "5" })).toMatchObject({ collection: null, ratingMin: 7, ratingMax: null });
  });

  it("asks TMDB for films at most a score, never the unrated ones", () => {
    const query = single({ ...defaultFilters(), ratingMax: 4.5 });
    expect(query["vote_average.lte"]).toBe(4.5);
    expect(query["vote_count.gte"]).toBe(25);
    expect(single({ ...defaultFilters(), ratingMax: 4.5, votesMin: 1000 })["vote_count.gte"]).toBe(1000);
    expect(searchNeedsAggregation({ ...defaultFilters(), ratingMax: 5 })).toBe(true);
  });
});
