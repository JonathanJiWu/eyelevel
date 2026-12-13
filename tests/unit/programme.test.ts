import { PROGRAMME_LIMITS as P, type EditorialList, type ProgrammeContent } from "@/src/data/types";
import { BUILT_IN_LISTS, withBuiltIns } from "@/src/editorial/builtIn";
import {
  addLens,
  cleanLensParams,
  cleanProgramme,
  DEFAULT_HEADING,
  defaultProgramme,
  featuredLists,
  lensNumber,
  lensProblem,
  liveLenses,
  moveLens,
  movePick,
  newLensId,
  programmeHeading,
  programmeProblem,
  programmeStatus,
  removeLens,
  sameProgramme,
  setListHidden,
  togglePick,
  updateLens,
} from "@/src/lib/programme";
import type { Lens } from "@/src/types/movies";

const lens = (id: string, params: Record<string, string>, title = id.replace(/-/g, " ")): Lens => ({ id, title, blurb: "", params });

const GEMS = lens("hidden-gems", { ratingMin: "7.2", votesMin: "50", votesMax: "1500", sort: "rating" });
const CANON = lens("the-canon", { ratingMin: "8", votesMin: "5000", sort: "rating" });
const NOIR = lens("neo-noir", { keywords: "207268" });
const LENSES = [GEMS, CANON, NOIR];

const content = (over: Partial<ProgrammeContent> = {}): ProgrammeContent => ({ ...defaultProgramme(LENSES), ...over });

describe("a new programme", () => {
  it("starts from what Discover shows without one", () => {
    expect(defaultProgramme(LENSES)).toEqual({
      eyebrow: "Tonight’s programme",
      title: "Now showing",
      note: "",
      picks: [],
      hiddenLists: [],
      lenses: LENSES,
    });
    expect(programmeHeading(null)).toEqual(DEFAULT_HEADING);
    // An empty heading falls back; an empty line above it means none.
    expect(programmeHeading(content({ eyebrow: "", title: "", note: "Spies week" }))).toEqual({ eyebrow: "", title: "Now showing", note: "Spies week" });
  });
});

describe("cleanProgramme", () => {
  it("applies limits, trims text and writes lens filters like the Discover URL", () => {
    const clean = cleanProgramme({
      eyebrow: `  ${"e".repeat(60)} `,
      title: " Cold War\nnights ",
      note: "n".repeat(400),
      picks: ["so-bad-its-good", "so-bad-its-good", "Bad Slug", 7, "nineties-kids", "the-room-list", "one-too-many"],
      hiddenLists: ["nineties-kids", "x", "nineties-kids"],
      lenses: [
        { id: "korean", title: "  Korean cinema ", blurb: "b".repeat(100), params: { country: "KR", sort: "rating", ratingMin: "7", bogus: "1", genres: "not-ids" } },
        { id: "korean", title: "A second lens with the same id", params: { country: "JP" } },
        { id: "Not An Id", title: "Dropped", params: { country: "FR" } },
        { id: "unfinished", title: "", params: {} },
        "junk",
      ],
      extra: "ignored",
    });
    expect(clean.eyebrow).toHaveLength(P.eyebrow);
    expect(clean.title).toBe("Cold War nights");
    expect(clean.note).toHaveLength(P.note);
    expect(clean.picks).toEqual(["so-bad-its-good", "nineties-kids", "the-room-list"]);
    expect(clean.hiddenLists).toEqual(["nineties-kids"]);
    expect(clean.lenses).toEqual([
      { id: "korean", title: "Korean cinema", blurb: "b".repeat(P.lensBlurb), params: { ratingMin: "7", country: "KR", sort: "rating" } },
      // Drafts keep lenses that aren't finished yet.
      { id: "unfinished", title: "", blurb: "", params: {} },
    ]);
    expect(Object.keys(clean)).toEqual(["eyebrow", "title", "note", "picks", "hiddenLists", "lenses"]);
  });

  it("copes with anything", () => {
    for (const raw of [null, undefined, 3, "x", [], { lenses: "no", picks: { a: 1 } }]) {
      expect(cleanProgramme(raw)).toEqual({ eyebrow: "", title: "", note: "", picks: [], hiddenLists: [], lenses: [] });
    }
    expect(cleanProgramme({ lenses: Array.from({ length: 40 }, (_, i) => lens(`l${i}`, { genres: String(i + 1) })) }).lenses).toHaveLength(P.lenses);
    expect(cleanLensParams({ genres: "18,35", decades: "1990s", yearFrom: 3, sort: "nonsense" })).toEqual({ genres: "18,35", decades: "1990s" });
  });

  it("tells unchanged, changed and unpublished programmes apart", () => {
    const published = content({ title: "Cold War nights" });
    expect(programmeStatus(content(), null)).toBe("draft");
    expect(programmeStatus({ ...published, title: " Cold War nights " }, published)).toBe("published");
    expect(programmeStatus({ ...published, lenses: [CANON, GEMS, NOIR] }, published)).toBe("changed");
    // The same filters in another order are the same lens.
    const reordered = { ...published, lenses: [{ ...GEMS, params: { sort: "rating", votesMax: "1500", votesMin: "50", ratingMin: "7.2" } }, CANON, NOIR] };
    expect(sameProgramme(reordered, published)).toBe(true);
  });
});

describe("lenses", () => {
  it("are numbered like a festival programme", () => {
    expect(lensNumber(0)).toBe("No. 01");
    expect(lensNumber(14)).toBe("No. 15");
  });

  it("each need a title and filters of their own", () => {
    expect(lensProblem(GEMS, 0, LENSES)).toBeNull();
    expect(lensProblem({ ...GEMS, title: "  " }, 0, LENSES)).toBe("Give this lens a title.");
    expect(lensProblem(lens("everything", {}), 0, [])).toBe("Choose at least one filter.");
    expect(lensProblem(lens("junk", { bogus: "1" }), 0, [])).toBe("Choose at least one filter.");
    // A sort on its own is a choice.
    expect(lensProblem(lens("oldest", { sort: "oldest" }), 0, [])).toBeNull();
    const twin = { ...CANON, id: "twin", title: "Twin" };
    expect(lensProblem(twin, 3, [...LENSES, twin])).toBe("Uses the same filters as No. 02. Change one of them.");
  });

  it("must all be ready before the programme is published", () => {
    expect(programmeProblem(content())).toBeNull();
    expect(programmeProblem(content({ title: " " }))).toBe("Give the programme a heading.");
    expect(programmeProblem(content({ lenses: [...LENSES, lens("new", {}, "New")] }))).toBe("Lens No. 04: Choose at least one filter.");
  });

  it("only finished, distinct lenses reach Discover", () => {
    const untitled = { ...lens("untitled", { genres: "18" }), title: "" };
    const twin = { ...NOIR, id: "twin", title: "Twin" };
    expect(liveLenses([GEMS, untitled, lens("none", {}), CANON, twin, NOIR]).map((l) => l.id)).toEqual(["hidden-gems", "the-canon", "twin"]);
  });

  it("get ids from their titles that no other lens has", () => {
    expect(newLensId("Cold War thrillers", LENSES)).toBe("cold-war-thrillers");
    expect(newLensId("Hidden gems", LENSES)).toBe("hidden-gems-2");
    expect(newLensId("Hidden gems", [...LENSES, lens("hidden-gems-2", {})])).toBe("hidden-gems-3");
    expect(newLensId("!!!", LENSES)).toBe("lens");
    expect(newLensId("x".repeat(80), LENSES).length).toBeLessThanOrEqual(P.lensId);
  });

  it("are added, changed, moved and removed", () => {
    let c = content();
    c = moveLens(c, "neo-noir", -1);
    expect(c.lenses.map((l) => l.id)).toEqual(["hidden-gems", "neo-noir", "the-canon"]);
    expect(moveLens(c, "hidden-gems", -1)).toBe(c);
    expect(moveLens(c, "the-canon", 1)).toBe(c);
    c = updateLens(c, "neo-noir", { title: "Neon noir", params: { keywords: "207268", decades: "2010s" } });
    expect(c.lenses[1]).toEqual({ id: "neo-noir", title: "Neon noir", blurb: "", params: { keywords: "207268", decades: "2010s" } });
    c = addLens(c, lens("cold-war", { yearFrom: "1947", yearTo: "1991" }), 0);
    expect(c.lenses[0].id).toBe("cold-war");
    expect(addLens(c, GEMS)).toBe(c); // already there
    c = removeLens(c, "hidden-gems");
    expect(c.lenses.map((l) => l.id)).toEqual(["cold-war", "neo-noir", "the-canon"]);
    const full = content({ lenses: Array.from({ length: P.lenses }, (_, i) => lens(`l${i}`, { genres: String(i + 1) })) });
    expect(addLens(full, lens("one-more", { genres: "99" }))).toBe(full);
  });
});

describe("Editor's Choice", () => {
  const list = (slug: string): EditorialList => ({ slug, title: slug, kicker: "", dek: "", curator: "", sections: [], coverMovieId: null, filmCount: 0, rank: 0, createdAt: null, updatedAt: null, publishedAt: null });
  const shelf = ["a-list", "b-list", "c-list", "d-list", "e-list"].map(list);
  const slugs = (lists: { slug: string }[]) => lists.map((l) => l.slug);

  it("Discover features the picks first, in order, then the top of the shelf", () => {
    expect(slugs(featuredLists(shelf, [], 3))).toEqual(["a-list", "b-list", "c-list"]);
    expect(slugs(featuredLists(shelf, ["d-list"], 3))).toEqual(["d-list", "a-list", "b-list"]);
    expect(slugs(featuredLists(shelf, ["e-list", "b-list", "d-list"], 3))).toEqual(["e-list", "b-list", "d-list"]);
    // Narrow screens show two; picks no longer on the shelf are skipped.
    expect(slugs(featuredLists(shelf, ["e-list", "b-list", "d-list"], 2))).toEqual(["e-list", "b-list"]);
    expect(slugs(featuredLists(shelf, ["gone-list", "c-list"], 3))).toEqual(["c-list", "a-list", "b-list"]);
    expect(featuredLists([], ["a-list"], 3)).toEqual([]);
  });

  it("picks are toggled (at most three) and reordered", () => {
    let c = content();
    for (const slug of ["a-list", "b-list", "c-list", "d-list"]) c = togglePick(c, slug);
    expect(c.picks).toEqual(["a-list", "b-list", "c-list"]);
    c = movePick(c, "c-list", -1);
    expect(c.picks).toEqual(["a-list", "c-list", "b-list"]);
    expect(movePick(c, "a-list", -1)).toBe(c);
    c = togglePick(c, "a-list");
    expect(c.picks).toEqual(["c-list", "b-list"]);
  });

  it("hiding a built-in list takes it off the shelf and out of the picks", () => {
    const [first, second] = BUILT_IN_LISTS;
    let c = togglePick(content(), first.slug);
    c = setListHidden(c, first.slug, true);
    expect(c.hiddenLists).toEqual([first.slug]);
    expect(c.picks).toEqual([]);
    expect(setListHidden(c, first.slug, true)).toBe(c);
    expect(withBuiltIns([], c.hiddenLists).map((l) => l.slug)).not.toContain(first.slug);
    expect(withBuiltIns([], c.hiddenLists)).toHaveLength(BUILT_IN_LISTS.length - 1);
    // A published list with the same link is the editor's own: hiding is for the built-in version.
    const mine = { ...list(first.slug), title: "My version" };
    expect(withBuiltIns([mine], c.hiddenLists)[0].title).toBe("My version");
    expect(withBuiltIns([], c.hiddenLists)[0].slug).toBe(second.slug);
    c = setListHidden(c, first.slug, false);
    expect(c.hiddenLists).toEqual([]);
  });
});
