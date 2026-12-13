import { EDITORIAL_LIMITS as L, type EditorialContent, type EditorialFilm, type EditorialList } from "@/src/data/types";
import { BUILT_IN_LISTS, builtInList, withBuiltIns } from "@/src/editorial/builtIn";
import { COMING_OF_AGE, WORLD_WAR_II } from "@/src/editorial/chronologies";
import {
  addFilm,
  addSection,
  allFilms,
  cleanContent,
  contentOf,
  countFilms,
  coverFilm,
  filmFromMovie,
  filmSnapshot,
  hasChapters,
  listStatus,
  moveFilm,
  moveFilmToSection,
  moveSection,
  newSectionId,
  periodSpan,
  removeFilm,
  removeSection,
  roman,
  sameContent,
  shelfOrder,
  slugify,
  updateFilm,
  updateSection,
  validateSlug,
} from "@/src/lib/editorial";
import type { MovieSummary } from "@/src/types/movies";

const film = (movieId: number, extra: Partial<EditorialFilm> = {}): EditorialFilm => ({
  movieId,
  title: `Film ${movieId}`,
  posterPath: `/p${movieId}.jpg`,
  backdropPath: `/b${movieId}.jpg`,
  releaseDate: "1999-05-01",
  year: 1999,
  genreIds: [18],
  voteAverage: 7.2,
  originalLanguage: "en",
  depicts: "",
  note: "",
  ...extra,
});

const list = (...sections: number[][]): EditorialContent => ({
  title: "A list",
  kicker: "",
  dek: "",
  curator: "",
  coverMovieId: null,
  sections: sections.map((ids, i) => ({ id: `s${i + 1}`, title: `Chapter ${i + 1}`, period: "", note: "", films: ids.map((id) => film(id)) })),
});

const ids = (content: EditorialContent) => content.sections.map((s) => s.films.map((f) => f.movieId));

describe("slugs", () => {
  it("turns titles into links", () => {
    expect(slugify("World War II: A History")).toBe("world-war-ii-a-history");
    expect(slugify("Amélie & Co.")).toBe("amelie-and-co");
    expect(slugify("Schindler’s List")).toBe("schindlers-list");
    expect(slugify("  --The 400 Blows--  ")).toBe("the-400-blows");
    const long = slugify("word ".repeat(30));
    expect(long.length).toBeLessThanOrEqual(L.slug.max);
    expect(long.endsWith("-")).toBe(false);
  });

  it("validates links", () => {
    expect(validateSlug("ab")).toMatch(/at least 3/);
    expect(validateSlug("a".repeat(61))).toMatch(/at most 60/);
    expect(validateSlug("Bad Slug")).toMatch(/lowercase/);
    expect(validateSlug("double--hyphen")).toMatch(/single hyphens/);
    expect(validateSlug("-leading")).not.toBeNull();
    expect(validateSlug("cold-war-1947")).toBeNull();
    // /editor/programme is the Discover programme, not a list.
    expect(validateSlug("programme")).toMatch(/taken/);
  });
});

describe("cleanContent", () => {
  it("trims text, applies limits and keeps a valid list as it is", () => {
    const clean = cleanContent({ ...list([1]), title: `  ${"T".repeat(100)}  `, dek: "Line one\n\n\n\nLine two  " });
    expect(clean.title).toHaveLength(L.title);
    expect(clean.dek).toBe("Line one\n\nLine two");
    const valid = list([1, 2], [3]);
    expect(cleanContent(valid)).toEqual(valid);
  });

  it("drops malformed films and duplicates, and never trusts image paths", () => {
    const clean = cleanContent({
      title: "x",
      sections: [
        { id: "a", films: [film(1), { title: "No id" }, { movieId: 2 }, film(1), film(3, { posterPath: "https://evil.example/x.jpg", backdropPath: "/../x.jpg" })] },
        { id: "a", films: [film(3), film(4, { voteAverage: 42, genreIds: [18, -1, 1.5] as number[], year: 3000, releaseDate: "soon" })] },
      ],
    });
    expect(ids(clean)).toEqual([[1, 3], [4]]);
    expect(clean.sections.map((s) => s.id)).toEqual(["a", "a-2"]);
    const third = clean.sections[0].films[1];
    expect(third.posterPath).toBeNull();
    expect(third.backdropPath).toBeNull();
    const fourth = clean.sections[1].films[0];
    expect(fourth).toMatchObject({ voteAverage: 10, genreIds: [18], year: null, releaseDate: null });
  });

  it("caps films and chapters, always keeps one chapter, and keeps the cover only if it is in the list", () => {
    const many = cleanContent({ title: "x", sections: [{ id: "s1", films: Array.from({ length: 250 }, (_, i) => film(i + 1)) }], coverMovieId: 240 });
    expect(countFilms(many)).toBe(L.films);
    expect(many.coverMovieId).toBeNull();
    const chapters = cleanContent({ title: "x", sections: Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, films: [] })) });
    expect(chapters.sections).toHaveLength(L.sections);
    expect(cleanContent({ title: "x" }).sections).toEqual([{ id: "s1", title: "", period: "", note: "", films: [] }]);
    expect(cleanContent(null).title).toBe("");
    expect(cleanContent({ ...list([7]), coverMovieId: 7 }).coverMovieId).toBe(7);
  });

  it("compares lists as they would be saved", () => {
    const a = list([1, 2]);
    expect(sameContent(a, { ...a, title: " A list " })).toBe(true);
    expect(sameContent(a, { ...a, title: "Another list" })).toBe(false);
    expect(sameContent(a, moveFilm(a, 2, -1))).toBe(false);
    expect(listStatus(a, null)).toBe("draft");
    expect(listStatus(a, { ...a })).toBe("published");
    expect(listStatus(a, { ...a, dek: "Changed" })).toBe("changed");
  });
});

describe("reading lists", () => {
  it("counts films, chapters and the period covered", () => {
    const content = list([1, 2], [3]);
    expect(allFilms(content).map((f) => f.movieId)).toEqual([1, 2, 3]);
    expect(countFilms(content)).toBe(3);
    expect(hasChapters(content)).toBe(true);
    expect(hasChapters({ sections: [{ id: "s1", title: "", period: "", note: "", films: [] }] })).toBe(false);
    const periods = { sections: [{ period: "1918–1939" }, { period: "" }, { period: "1945–1950s" }] } as EditorialContent;
    expect(periodSpan(periods)).toBe("1918–1950s");
    expect(periodSpan({ sections: [{ period: "1945" }] } as EditorialContent)).toBe("1945");
    expect(periodSpan(list([1]))).toBeNull();
  });

  it("picks the cover still", () => {
    const content = { ...list([1, 2]), coverMovieId: 2 };
    expect(coverFilm(content)?.movieId).toBe(2);
    content.sections[0].films[1] = film(2, { backdropPath: null });
    expect(coverFilm(content)?.movieId).toBe(1); // the chosen film has no still
    expect(coverFilm(list())).toBeNull();
  });

  it("writes chapter numbers", () => {
    expect([1, 4, 7, 9, 14, 24].map(roman)).toEqual(["I", "IV", "VII", "IX", "XIV", "XXIV"]);
  });

  it("orders the shelf by rank, then newest first", () => {
    const at = (ms: number) => ({ toMillis: () => ms }) as EditorialList["publishedAt"];
    const shelf = shelfOrder([
      { slug: "c", rank: 10, publishedAt: at(1) },
      { slug: "b", rank: 0, publishedAt: at(1) },
      { slug: "a", rank: 0, publishedAt: at(2) },
      { slug: "d", rank: 10, publishedAt: null },
    ]);
    expect(shelf.map((l) => l.slug)).toEqual(["a", "b", "c", "d"]);
  });

  it("converts between search results, list films and library snapshots", () => {
    const movie: MovieSummary = {
      id: 374720,
      title: "Dunkirk",
      originalTitle: "Dunkirk",
      overview: "…",
      posterPath: "/dunkirk.jpg",
      backdropPath: "/dunkirk-still.jpg",
      releaseDate: "2017-07-19",
      year: 2017,
      genreIds: [28, 18, 10752],
      voteAverage: 7.456,
      voteCount: 17000,
      popularity: 30,
      originalLanguage: "en",
    };
    const converted = filmFromMovie(movie);
    expect(converted).toEqual({
      movieId: 374720,
      title: "Dunkirk",
      posterPath: "/dunkirk.jpg",
      backdropPath: "/dunkirk-still.jpg",
      releaseDate: "2017-07-19",
      year: 2017,
      genreIds: [28, 18, 10752],
      voteAverage: 7.5,
      originalLanguage: "en",
      depicts: "",
      note: "",
    });
    expect(filmSnapshot(converted)).toEqual({
      movieId: 374720,
      title: "Dunkirk",
      posterPath: "/dunkirk.jpg",
      releaseDate: "2017-07-19",
      year: 2017,
      genreIds: [28, 18, 10752],
      voteAverage: 7.5,
      originalLanguage: "en",
    });
  });
});

describe("editing", () => {
  it("adds films unless they are already in the list or it is full", () => {
    const content = list([1], [2]);
    const added = addFilm(content, "s2", film(3));
    expect(added.added).toBe(true);
    expect(ids(added.content)).toEqual([[1], [2, 3]]);
    const duplicate = addFilm(added.content, "s1", film(3));
    expect(duplicate).toMatchObject({ added: false, reason: "duplicate", section: { id: "s2" } });
    const full = cleanContent({ title: "x", sections: [{ id: "s1", films: Array.from({ length: L.films }, (_, i) => film(i + 1)) }] });
    expect(addFilm(full, "s1", film(9999))).toMatchObject({ added: false, reason: "full" });
    // An unknown chapter falls back to the last one.
    expect(ids(addFilm(content, "gone", film(4)).content)).toEqual([[1], [2, 4]]);
  });

  it("moves films within and across chapters", () => {
    const content = list([1, 2], [3, 4]);
    expect(ids(moveFilm(content, 2, -1))).toEqual([[2, 1], [3, 4]]);
    expect(ids(moveFilm(content, 2, 1))).toEqual([[1], [2, 3, 4]]);
    expect(ids(moveFilm(content, 3, -1))).toEqual([[1, 2, 3], [4]]);
    expect(moveFilm(content, 1, -1)).toBe(content);
    expect(moveFilm(content, 4, 1)).toBe(content);
    expect(ids(moveFilmToSection(content, 1, "s2"))).toEqual([[2], [3, 4, 1]]);
    expect(moveFilmToSection(content, 1, "s1")).toBe(content);
  });

  it("edits and removes films; removing the cover clears it", () => {
    const content = { ...list([1, 2]), coverMovieId: 2 };
    const noted = updateFilm(content, 2, { depicts: "1940 · Dunkirk", note: "Told in three timelines." });
    expect(noted.sections[0].films[1]).toMatchObject({ depicts: "1940 · Dunkirk", note: "Told in three timelines." });
    expect(noted.sections[0].films[0]).toBe(content.sections[0].films[0]);
    const removed = removeFilm(noted, 2);
    expect(ids(removed)).toEqual([[1]]);
    expect(removed.coverMovieId).toBeNull();
    expect(removeFilm(noted, 1).coverMovieId).toBe(2);
  });

  it("adds, edits, moves and removes chapters", () => {
    let content = list([1], [2]);
    expect(newSectionId(content)).toBe("s3");
    content = addSection(content, { title: "Aftermath", period: "1945–1950s" });
    expect(content.sections.map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
    content = updateSection(content, "s3", { note: "After the war." });
    expect(content.sections[2]).toMatchObject({ title: "Aftermath", period: "1945–1950s", note: "After the war.", films: [] });
    content = moveSection(content, "s3", -1);
    expect(content.sections.map((s) => s.id)).toEqual(["s1", "s3", "s2"]);
    expect(moveSection(content, "s1", -1)).toBe(content);
    content = { ...content, coverMovieId: 2 };
    content = removeSection(content, "s2");
    expect(ids(content)).toEqual([[1], []]);
    expect(content.coverMovieId).toBeNull();
    expect(newSectionId(content)).toBe("s4");
    // The last chapter is emptied, not removed.
    const last = removeSection(removeSection(content, "s3"), "s1");
    expect(last.sections).toHaveLength(1);
    expect(countFilms(last)).toBe(0);
    const max = cleanContent({ title: "x", sections: Array.from({ length: L.sections }, (_, i) => ({ id: `c${i}`, films: [] })) });
    expect(addSection(max)).toBe(max);
  });
});

describe("built-in lists", () => {
  const firstYear = (period: string) => Number(/\d{4}/.exec(period)?.[0]);
  const chronologies = [WORLD_WAR_II, COMING_OF_AGE];

  it.each(BUILT_IN_LISTS.map((l) => [l.slug, l] as const))("%s is complete and already in its saved form", (_slug, list) => {
    const { slug, ...content } = list;
    expect(validateSlug(slug)).toBeNull();
    expect(cleanContent(content)).toEqual(contentOf(content));
    expect(list.title && list.kicker && list.dek).toBeTruthy();
    expect(list.curator).toBe(""); // filled in with the editor's name when a draft is made from it
    const films = allFilms(list);
    expect(films.length).toBeGreaterThan(0);
    expect(films.length).toBeLessThanOrEqual(L.films);
    expect(new Set(films.map((f) => f.movieId)).size).toBe(films.length);
    for (const f of films) {
      expect([f.title, f.posterPath, f.backdropPath, f.releaseDate, f.year, f.originalLanguage].every(Boolean)).toBe(true);
      expect(f.genreIds.length).toBeGreaterThan(0);
    }
    // The cover is one of the list's films and has a still.
    expect(coverFilm(list)?.movieId).toBe(list.coverMovieId);
  });

  it("each has its own slug", () => {
    const slugs = BUILT_IN_LISTS.map((l) => l.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs).toHaveLength(11);
  });

  it.each(chronologies.map((l) => [l.slug, l] as const))("%s has a note on every film and chapters in time order", (_slug, list) => {
    for (const f of allFilms(list)) expect(f.depicts && f.note).toBeTruthy();
    for (const section of list.sections) {
      expect(section.title && section.period && section.note).toBeTruthy();
      expect(section.films.length).toBeGreaterThan(0);
    }
    const starts = list.sections.map((s) => firstYear(s.period));
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });

  it("the hand-picked lists are one run of films with no chapters", () => {
    const handPicked = BUILT_IN_LISTS.filter((l) => !chronologies.includes(l));
    expect(handPicked).toHaveLength(9);
    for (const list of handPicked) {
      expect(hasChapters(list)).toBe(false);
      expect(countFilms(list)).toBeGreaterThanOrEqual(14);
    }
  });

  it("the World War II list runs from the interwar years to the aftermath", () => {
    expect(WORLD_WAR_II.sections[0].period).toBe("1918–1939");
    expect(WORLD_WAR_II.sections.at(-1)?.title).toBe("Aftermath");
    expect(countFilms(WORLD_WAR_II)).toBeGreaterThanOrEqual(60);
  });

  it("go on the shelf after the published lists, unless a published list replaces one", () => {
    const shelf = withBuiltIns([]);
    expect(shelf.map((l) => l.slug)).toEqual(BUILT_IN_LISTS.map((l) => l.slug));
    for (const list of shelf) {
      expect(list.filmCount).toBe(countFilms(list));
      expect(list.rank).toBeGreaterThan(L.rank);
      expect(list.publishedAt).toBeNull();
    }
    const ww2 = builtInList("world-war-ii-in-cinema")!;
    const published: EditorialList[] = [
      { ...ww2, slug: "cold-war-cinema", title: "Cold War Cinema", rank: 0 },
      { ...ww2, kicker: "A history in 69 films", rank: 10 },
    ];
    const merged = withBuiltIns(published);
    expect(merged.map((l) => l.slug)).toEqual(["cold-war-cinema", ...BUILT_IN_LISTS.map((l) => l.slug)]);
    expect(merged[1].kicker).toBe("A history in 69 films");
    expect(builtInList("so-bad-its-good")?.title).toBe("So Bad It’s Good");
    expect(builtInList("nope")).toBeNull();
    expect(builtInList(undefined)).toBeNull();
  });
});
