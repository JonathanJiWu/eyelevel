import {
  CODE_ALPHABET,
  filmVerdicts,
  firstLetter,
  formatRoundCode,
  guestColor,
  isRoundCode,
  newRoundCode,
  nextFilmIndex,
  parseRecentRounds,
  parseRoundCode,
  pickOne,
  pickRoundFilms,
  rememberRound,
  roundResult,
  ROUND_HOURS,
  shortOverview,
  swipedCount,
  type RoundFilm,
  type Swiper,
} from "@/src/lib/swipe";
import { AVATAR_COLORS } from "@/src/data/types";

/** A repeatable random source. */
function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const film = (id: number): RoundFilm => ({ id, title: `Film ${id}`, posterPath: `/p${id}.jpg`, year: 2000 + id, runtime: 100, voteAverage: 7, genres: ["Drama"], overview: "" });
const person = (id: string, likes: number[], passes: number[] = []): Swiper => ({ id, name: id, color: "#000", likes, passes, account: false });

describe("round codes", () => {
  it("uses only easy-to-read characters", () => {
    expect(CODE_ALPHABET).not.toMatch(/[01ILO]/);
    const random = seeded(7);
    for (let i = 0; i < 200; i++) expect(isRoundCode(newRoundCode(random))).toBe(true);
  });

  it("reads codes as people type or paste them", () => {
    expect(parseRoundCode("k7p 4qx")).toEqual({ code: "K7P4QX", lookAlike: false });
    expect(parseRoundCode(" K7P-4QX ")).toEqual({ code: "K7P4QX", lookAlike: false });
    expect(parseRoundCode("https://eyelevel-pi.vercel.app/swipe/K7P4QX")).toEqual({ code: "K7P4QX", lookAlike: false });
    expect(parseRoundCode("Join me! https://eyelevel-pi.vercel.app/swipe/k7p4qx?x=1").code).toBe("K7P4QX");
    expect(parseRoundCode("K7P4Q")).toEqual({ code: null, lookAlike: false });
    // Characters codes never use: say so rather than "not found".
    expect(parseRoundCode("K0P4QX")).toEqual({ code: null, lookAlike: true });
    expect(parseRoundCode("KIL4QX")).toEqual({ code: null, lookAlike: true });
  });

  it("is shown in two halves", () => {
    expect(formatRoundCode("K7P4QX")).toBe("K7P 4QX");
  });
});

describe("picking ten films", () => {
  const candidates = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, posterPath: i % 7 === 3 ? null : `/p${i}.jpg` }));

  it("takes ten films with posters from near the top, in a random order, none excluded", () => {
    const picked = pickRoundFilms(candidates, { exclude: new Set([1, 2]), random: seeded(3) });
    expect(picked).toHaveLength(10);
    expect(new Set(picked.map((f) => f.id)).size).toBe(10);
    for (const f of picked) {
      expect(f.posterPath).not.toBeNull();
      expect([1, 2]).not.toContain(f.id);
    }
    // From the first 40 eligible films.
    const eligible = candidates.filter((c) => c.posterPath && c.id > 2).slice(0, 40).map((c) => c.id);
    for (const f of picked) expect(eligible).toContain(f.id);
    // Shuffled, and differently with another seed.
    expect(picked.map((f) => f.id)).not.toEqual([...picked.map((f) => f.id)].sort((a, b) => a - b));
    expect(pickRoundFilms(candidates, { random: seeded(9) }).map((f) => f.id)).not.toEqual(picked.map((f) => f.id));
  });

  it("drops repeats, and returns what there is when there are fewer than ten", () => {
    const few = [
      { id: 1, posterPath: "/a" },
      { id: 1, posterPath: "/a" },
      { id: 2, posterPath: "/b" },
    ];
    expect(pickRoundFilms(few, { random: seeded() }).map((f) => f.id).sort()).toEqual([1, 2]);
  });
});

describe("a card's synopsis", () => {
  it("keeps whole words", () => {
    const long = "word ".repeat(100);
    const short = shortOverview(long, 40);
    expect(short.length).toBeLessThanOrEqual(40);
    expect(short.endsWith("word…")).toBe(true);
    expect(shortOverview("  A  short\nstory. ")).toBe("A short story.");
  });
});

describe("progress", () => {
  const films = [1, 2, 3, 4].map(film);
  it("counts the round's films swiped, either way", () => {
    expect(swipedCount(person("a", [1, 99], [2]), [1, 2, 3, 4])).toBe(2);
  });
  it("finds the next film to swipe", () => {
    expect(nextFilmIndex(null, films)).toBe(0);
    expect(nextFilmIndex(person("a", [1], [2]), films)).toBe(2);
    expect(nextFilmIndex(person("a", [1, 3], [2, 4]), films)).toBe(4);
    // A film skipped on another phone still comes up.
    expect(nextFilmIndex(person("a", [2], []), films)).toBe(0);
  });
});

describe("matches", () => {
  const films = [1, 2, 3, 4, 5].map(film);

  it("needs two people: on your own there's nothing to match", () => {
    const result = roundResult(films, [person("ana", [1, 2, 3, 4, 5])]);
    expect(result.everyone).toEqual([]);
    expect(result.finished).toBe(true);
  });

  it("matches films everyone liked, and keeps those that still could", () => {
    const ana = person("ana", [1, 2, 3], [4, 5]);
    const ben = person("ben", [2, 3], [1]); // hasn't swiped 4 and 5
    const result = roundResult(films, [ana, ben]);
    expect(result.everyone.map((v) => v.film.id)).toEqual([2, 3]);
    expect(result.possible).toEqual([]); // 4 and 5: Ana passed
    expect(result.finished).toBe(false);

    const cy = person("cy", [1]);
    const three = roundResult(films, [ana, ben, cy]);
    expect(three.everyone).toEqual([]);
    // 2 and 3: nobody passed, Cy still to swipe them.
    expect(three.possible.map((v) => v.film.id)).toEqual([2, 3]);
    // 1: everyone but Ben liked it.
    expect(three.almost.map((v) => v.film.id)).toEqual([1]);
    expect(three.almost[0].passedBy.map((s) => s.name)).toEqual(["ben"]);
  });

  it("knows who liked, passed and is still to swipe each film", () => {
    const [v] = filmVerdicts([film(1)], [person("ana", [1]), person("ben", [], [1]), person("cy", [])]);
    expect(v.likedBy.map((s) => s.id)).toEqual(["ana"]);
    expect(v.passedBy.map((s) => s.id)).toEqual(["ben"]);
    expect(v.waitingOn.map((s) => s.id)).toEqual(["cy"]);
  });

  it("is finished once everyone has swiped every film", () => {
    expect(roundResult(films, [person("ana", [1, 2], [3, 4, 5]), person("ben", [1], [2, 3, 4, 5])]).finished).toBe(true);
    expect(roundResult(films, []).finished).toBe(false);
  });

  it("picks one of the matches", () => {
    expect(pickOne([], seeded())).toBeNull();
    expect([1, 2, 3]).toContain(pickOne([1, 2, 3], seeded(5)));
  });
});

describe("guests and recent rounds", () => {
  it("gives a guest the same colour each time", () => {
    expect(guestColor("abc")).toBe(guestColor("abc"));
    expect(AVATAR_COLORS).toContain(guestColor("xyz"));
  });

  it("remembers the device's latest rounds while they last", () => {
    const now = 1_000_000_000_000;
    let list = rememberRound([], "AAAAAA", now - 2000);
    list = rememberRound(list, "BBBBBB", now - 1000);
    list = rememberRound(list, "AAAAAA", now);
    expect(list.map((r) => r.code)).toEqual(["AAAAAA", "BBBBBB"]);
    const stored = JSON.stringify([...list, { code: "CCCCCC", at: now - ROUND_HOURS * 3600 * 1000 - 1 }, { code: "nope", at: now }, null]);
    expect(parseRecentRounds(stored, now).map((r) => r.code)).toEqual(["AAAAAA", "BBBBBB"]);
    expect(parseRecentRounds("not json", now)).toEqual([]);
    expect(parseRecentRounds(null, now)).toEqual([]);
  });
});

describe("other languages and keyboards", () => {
  it("reads a code typed on a Japanese or Chinese keyboard (full-width)", () => {
    expect(parseRoundCode("Ｋ７Ｐ　４ＱＸ").code).toBe("K7P4QX");
    expect(parseRoundCode("ｋ７ｐ－４ｑｘ").code).toBe("K7P4QX");
  });

  it("reads Greek and Cyrillic letters that look like the code's", () => {
    // Cyrillic к, р, х and Greek Κ, Ρ, Χ, as those keyboards type them.
    expect(parseRoundCode("к7р4qх").code).toBe("K7P4QX");
    expect(parseRoundCode("Κ7Ρ 4QΧ").code).toBe("K7P4QX");
    // A Cyrillic О is still the O that codes never have.
    expect(parseRoundCode("К7Р4QО")).toEqual({ code: null, lookAlike: true });
  });

  it("ignores any separator, and reads full-width links", () => {
    expect(parseRoundCode("K7P·4QX").code).toBe("K7P4QX");
    expect(parseRoundCode("K7P_4QX").code).toBe("K7P4QX");
    expect(parseRoundCode("K7P.4QX").code).toBe("K7P4QX");
    expect(parseRoundCode("ｈｔｔｐｓ：／／eyelevel-pi.vercel.app／swipe／k7p4qx").code).toBe("K7P4QX");
  });

  it("gives every name a whole first letter for its avatar", () => {
    expect(firstLetter("ana")).toBe("A");
    expect(firstLetter("  ïris ")).toBe("Ï");
    expect(firstLetter("李雷")).toBe("李");
    expect(firstLetter("محمد")).toBe("م");
    expect(firstLetter("😀 Zoë")).toBe("😀");
    expect(firstLetter("🇯🇵 Yuki")).toBe("🇯🇵");
    expect(firstLetter("👩‍👩‍👧 family")).toBe("👩‍👩‍👧");
    expect(firstLetter("   ")).toBe("?");
  });
});
