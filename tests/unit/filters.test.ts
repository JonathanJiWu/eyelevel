import {
  countActiveFilters,
  defaultFilters,
  FilterValidationError,
  filtersToParams,
  hasActiveCriteria,
  matchesMovieFacts,
  needsMovieFacts,
  parseFilters,
  personFilterLabel,
  sameFilters,
  searchNeedsAggregation,
  toTmdbDiscoverParams,
} from "@/src/lib/filters";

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
      language: "en",
      runtime: "medium" as const,
      certification: "PG-13",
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
      language: "en",
      runtime: "medium",
      certification: "PG-13",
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
      { runtime: "huge" },
      { certification: "X" },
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

  it("round-trips the cinephile filters", () => {
    const filters = {
      ...defaultFilters(),
      genres: [18],
      excludeGenres: [27, 16],
      votesMin: 50,
      votesMax: 1000,
      country: "JP",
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
      votesMin: "50",
      votesMax: "1000",
      country: "JP",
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
    expect(lenient.country).toBe("JP");
    expect(lenient.people).toEqual([
      { id: 525, role: "any" },
      { id: 525, role: "director" },
    ]);
    expect(lenient.excludeGenres).toEqual([27]); // a genre can't be both required and excluded
    expect(lenient.votesMax).toBeNull();
  });
});

describe("filter state helpers", () => {
  it("counts active criteria (sort excluded)", () => {
    expect(countActiveFilters(defaultFilters())).toBe(0);
    expect(countActiveFilters({ ...defaultFilters(), genres: [1, 2], yearFrom: 2000, yearTo: 2001, language: "fr" })).toBe(3);
    expect(
      countActiveFilters({
        ...defaultFilters(),
        excludeGenres: [27],
        country: "JP",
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
    expect(searchNeedsAggregation({ ...defaultFilters(), runtime: "short" })).toBe(true);
    expect(searchNeedsAggregation({ ...defaultFilters(), certification: "R" })).toBe(true);
    expect(needsMovieFacts({ ...defaultFilters(), genres: [18], sort: "rating" })).toBe(false);
    expect(needsMovieFacts({ ...defaultFilters(), runtime: "long" })).toBe(true);
    expect(needsMovieFacts({ ...defaultFilters(), certification: "PG" })).toBe(true);
  });

  it("matches themes, studios and country of origin from movie details", () => {
    const f = (patch: Partial<ReturnType<typeof defaultFilters>>) => ({ ...defaultFilters(), ...patch });
    const facts = { runtime: 120, certification: "R", keywordIds: [1, 2], companyIds: [41077], countries: ["US", "GB"] };
    expect(needsMovieFacts(f({ keywords: [1] }))).toBe(true);
    expect(needsMovieFacts(f({ companies: [1] }))).toBe(true);
    expect(needsMovieFacts(f({ country: "US" }))).toBe(true);
    expect(matchesMovieFacts(facts, f({ keywords: [1, 9] }))).toBe(true);
    expect(matchesMovieFacts(facts, f({ keywords: [1, 9], keywordMode: "all" }))).toBe(false);
    expect(matchesMovieFacts(facts, f({ keywords: [1, 2], keywordMode: "all" }))).toBe(true);
    expect(matchesMovieFacts(facts, f({ companies: [10342, 41077] }))).toBe(true);
    expect(matchesMovieFacts(facts, f({ companies: [10342] }))).toBe(false);
    expect(matchesMovieFacts(facts, f({ country: "GB" }))).toBe(true);
    expect(matchesMovieFacts(facts, f({ country: "FR" }))).toBe(false);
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
    expect(matchesMovieFacts(movie(89), f({ runtime: "short" }))).toBe(true);
    expect(matchesMovieFacts(movie(90), f({ runtime: "short" }))).toBe(false);
    expect(matchesMovieFacts(movie(90), f({ runtime: "medium" }))).toBe(true);
    expect(matchesMovieFacts(movie(150), f({ runtime: "medium" }))).toBe(true);
    expect(matchesMovieFacts(movie(151), f({ runtime: "medium" }))).toBe(false);
    expect(matchesMovieFacts(movie(151), f({ runtime: "long" }))).toBe(true);
    expect(matchesMovieFacts(movie(null), f({ runtime: "long" }))).toBe(false);
    expect(matchesMovieFacts(movie(null), f({}))).toBe(true);
    expect(matchesMovieFacts(movie(120, "PG-13"), f({ certification: "PG-13" }))).toBe(true);
    expect(matchesMovieFacts(movie(120, "PG"), f({ certification: "PG-13" }))).toBe(false);
    expect(matchesMovieFacts(movie(120, null), f({ certification: "R" }))).toBe(false);
    expect(matchesMovieFacts(movie(160, "R"), f({ runtime: "long", certification: "R" }))).toBe(true);
    expect(matchesMovieFacts(movie(100, "R"), f({ runtime: "long", certification: "R" }))).toBe(false);
  });
});

describe("toTmdbDiscoverParams", () => {
  it("maps combined filters to TMDB discover parameters", () => {
    const params = toTmdbDiscoverParams(
      { ...defaultFilters(), genres: [28, 12], genreMode: "any", yearFrom: 1990, yearTo: 1999, ratingMin: 7, language: "ja", runtime: "long", certification: "PG" },
      3,
    );
    expect(params).toMatchObject({
      include_adult: false,
      page: 3,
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
    const params = toTmdbDiscoverParams(
      { ...defaultFilters(), excludeGenres: [27, 16], country: "FR", keywords: [1, 2], companies: [41077, 10342], votesMax: 1000 },
      1,
    );
    expect(params).toMatchObject({
      without_genres: "27,16",
      with_origin_country: "FR",
      with_keywords: "1|2",
      with_companies: "41077|10342",
      "vote_count.lte": 1000,
    });
    expect(toTmdbDiscoverParams({ ...defaultFilters(), keywords: [1, 2], keywordMode: "all" }, 1).with_keywords).toBe("1,2");
  });

  it("keeps automatic vote floors below a lesser-known cap and honors an explicit range", () => {
    const capped = toTmdbDiscoverParams({ ...defaultFilters(), sort: "rating", votesMax: 100 }, 1);
    expect(capped["vote_count.gte"]).toBe(50);
    expect(capped["vote_count.lte"]).toBe(100);
    const range = toTmdbDiscoverParams({ ...defaultFilters(), sort: "rating", ratingMin: 7.2, votesMin: 50, votesMax: 1500 }, 1);
    expect(range["vote_count.gte"]).toBe(50);
    expect(range["vote_count.lte"]).toBe(1500);
  });

  it("uses AND for 'match all genres'", () => {
    expect(toTmdbDiscoverParams({ ...defaultFilters(), genres: [28, 12], genreMode: "all" }, 1).with_genres).toBe("28,12");
  });

  it("adds vote floors so rating/oldest sorts aren't dominated by obscure titles", () => {
    expect(toTmdbDiscoverParams({ ...defaultFilters(), sort: "rating" }, 1)["vote_count.gte"]).toBe(200);
    expect(toTmdbDiscoverParams({ ...defaultFilters(), sort: "oldest" }, 1)["vote_count.gte"]).toBe(10);
    expect(toTmdbDiscoverParams({ ...defaultFilters(), sort: "rating", votesMin: 10000 }, 1)["vote_count.gte"]).toBe(10000);
  });

  it("caps 'newest' at today so unreleased placeholder entries are excluded", () => {
    const params = toTmdbDiscoverParams({ ...defaultFilters(), sort: "newest" }, 1);
    expect(params.sort_by).toBe("primary_release_date.desc");
    expect(params["primary_release_date.lte"]).toBe(new Date().toISOString().slice(0, 10));
    const past = toTmdbDiscoverParams({ ...defaultFilters(), sort: "newest", yearTo: 1980 }, 1);
    expect(past["primary_release_date.lte"]).toBe("1980-12-31");
  });
});
