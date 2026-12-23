import { Timestamp } from "firebase/firestore";
import type { LibraryEntry, MovieSnapshot, Send, SendPick } from "@/src/data/types";
import { newSendCode, CODE_ALPHABET } from "@/src/lib/swipe";
import { collectionName, collectionShown, isPickToken, newPickToken, pickProgress, pickUrl, sendFilms, sendSizeNote, sendState, toRoundFilm } from "@/src/lib/sends";

const entry = (id: number, addedAt: number | null): LibraryEntry => ({
  movieId: id,
  title: `Film ${id}`,
  posterPath: null,
  releaseDate: null,
  year: 2000,
  genreIds: [18],
  voteAverage: 7,
  originalLanguage: "en",
  listIds: ["a", "b"],
  watched: true,
  watchedAt: null,
  rating: 4,
  ratedAt: null,
  liked: true,
  addedAt: addedAt === null ? null : Timestamp.fromMillis(addedAt),
  updatedAt: null,
});

const DAY = 24 * 3600 * 1000;
const NOW = new Date("2026-12-23T12:00:00Z");

function send(extra: Partial<Send> = {}): Send {
  return {
    code: "ABCDEFGHJK",
    createdBy: "alex",
    senderName: "Alex",
    title: "Date night",
    note: "",
    films: [],
    filmIds: [1, 2, 3, 4],
    filmCount: 4,
    from: { kind: "list", listId: "l1" },
    createdAt: Timestamp.fromMillis(NOW.getTime() - DAY),
    expiresAt: Timestamp.fromMillis(NOW.getTime() + DAY),
    stoppedAt: null,
    pickerCount: 0,
    ...extra,
  };
}

function pick(kept: number[], skipped: number[]): SendPick {
  return { uid: "sam", sendCode: "ABCDEFGHJK", sendOwner: "alex", name: "Sam", token: "SamToken000000000001", kept, skipped, done: false, startedAt: null, finishedAt: null, updatedAt: null, expiresAt: null };
}

describe("sendFilms", () => {
  test("newest addedAt first, capped at 200, with the full total", () => {
    const entries = Array.from({ length: 205 }, (_, i) => entry(i + 1, 1000 + i));
    const { films, total } = sendFilms(entries);
    expect(total).toBe(205);
    expect(films).toHaveLength(200);
    expect(films[0].movieId).toBe(205);
    expect(films[199].movieId).toBe(6);
  });

  test("keeps only the snapshot fields (never listIds or library fields)", () => {
    const { films } = sendFilms([entry(1, 5)]);
    expect(Object.keys(films[0]).sort()).toEqual(["genreIds", "movieId", "originalLanguage", "posterPath", "releaseDate", "title", "voteAverage", "year"]);
  });

  test("entries with no addedAt go last", () => {
    const { films } = sendFilms([entry(1, null), entry(2, 10)]);
    expect(films.map((f) => f.movieId)).toEqual([2, 1]);
  });
});

describe("sendSizeNote", () => {
  test("says so above 200, and is null at 200", () => {
    expect(sendSizeNote(201)).toBe("This sends the newest 200 of its 201 films.");
    expect(sendSizeNote(200)).toBeNull();
  });
});

describe("sendState", () => {
  test("open before expiresAt", () => expect(sendState(send(), NOW)).toBe("open"));
  test("stopped when stoppedAt is set", () => expect(sendState(send({ stoppedAt: Timestamp.fromMillis(NOW.getTime() - 1) }), NOW)).toBe("stopped"));
  test("expired at or after expiresAt", () => {
    expect(sendState(send({ expiresAt: Timestamp.fromMillis(NOW.getTime()) }), NOW)).toBe("expired");
    expect(sendState(send({ expiresAt: Timestamp.fromMillis(NOW.getTime() - 1) }), NOW)).toBe("expired");
  });
  test("full at 50 people", () => {
    expect(sendState(send({ pickerCount: 49 }), NOW)).toBe("open");
    expect(sendState(send({ pickerCount: 50 }), NOW)).toBe("full");
  });
});

describe("collectionName", () => {
  test("sender first, then picker", () => expect(collectionName("Alex", "Sam", [])).toBe("Alex & Sam"));
  test("numbers it when the name is taken, ignoring case", () => {
    expect(collectionName("Alex", "Sam", ["alex & sam"])).toBe("Alex & Sam 2");
    expect(collectionName("Alex", "Sam", ["Alex & Sam", "Alex & Sam 2"])).toBe("Alex & Sam 3");
  });
  test("long names are shortened to at most 60, suffix included", () => {
    const long = "A".repeat(50);
    expect(collectionName(long, long, []).length).toBeLessThanOrEqual(60);
    const taken = [collectionName(long, long, [])];
    const second = collectionName(long, long, taken);
    expect(second.length).toBeLessThanOrEqual(60);
    expect(second.endsWith(" 2")).toBe(true);
    expect(second).not.toBe(taken[0]);
  });
});

describe("collectionShown", () => {
  const entries: Record<number, { listIds: string[] }> = { 1: { listIds: ["c1"] }, 2: { listIds: ["other"] } };
  const entryFor = (id: number) => entries[id];
  test("every film has an entry that lists the collection", () => expect(collectionShown("c1", [1], entryFor)).toBe(true));
  test("an entry without the collection isn't settled", () => expect(collectionShown("c1", [1, 2], entryFor)).toBe(false));
  test("a film with no entry yet isn't settled: the library hasn't caught up", () => expect(collectionShown("c1", [1, 3], entryFor)).toBe(false));
  test("a film already in as many lists as it can be was left out, so it's settled", () => {
    const full = { listIds: Array.from({ length: 150 }, (_, i) => `x${i}`) };
    expect(collectionShown("c1", [1, 4], (id) => (id === 4 ? full : entries[id]))).toBe(true);
  });
});

describe("a pick's token (what both copies of its collection are known by)", () => {
  test("newPickToken is 20 random letters and digits, from the given random source", () => {
    const token = newPickToken();
    expect(token).toMatch(/^[A-Za-z0-9]{20}$/);
    expect(newPickToken()).not.toBe(token);
    expect(newPickToken(() => 0)).toBe("A".repeat(20));
    expect(newPickToken(() => 0.9999999)).toBe("9".repeat(20));
  });
  test("isPickToken takes exactly that, and never a send's code with a uid (C1)", () => {
    expect(isPickToken(newPickToken())).toBe(true);
    for (const value of ["ABCDEFGHJK_sam", "ABCDEFGHJK", "a".repeat(19), "a".repeat(21), "aaaaaaaaaaaaaaaaaaa-", "", null, undefined, 12345]) {
      expect(isPickToken(value)).toBe(false);
    }
  });
});

test("pickUrl", () => {
  expect(pickUrl("ABCDEFGHJK")).toMatch(/\/pick\/ABCDEFGHJK$/);
});

describe("pickProgress", () => {
  test("0 with no pick", () => expect(pickProgress(send(), null)).toEqual({ decided: 0, total: 4, nextIndex: 0 }));
  test("nextIndex is the first film neither kept nor skipped", () => {
    expect(pickProgress(send(), pick([1], [2]))).toEqual({ decided: 2, total: 4, nextIndex: 2 });
    expect(pickProgress(send(), pick([2], [1, 3]))).toEqual({ decided: 3, total: 4, nextIndex: 3 });
  });
  test("a gap is the next film, and all decided is past the end", () => {
    expect(pickProgress(send(), pick([2], []))).toEqual({ decided: 1, total: 4, nextIndex: 0 });
    expect(pickProgress(send(), pick([1, 2], [3, 4]))).toEqual({ decided: 4, total: 4, nextIndex: 4 });
  });
});

describe("toRoundFilm", () => {
  const film: MovieSnapshot = { movieId: 603, title: "The Matrix", posterPath: "/m.jpg", releaseDate: "1999-03-31", year: 1999, genreIds: [28, 878, 53, 12], voteAverage: 8.2, originalLanguage: "en" };
  test("maps genre ids to names (first three), with no runtime or overview", () => {
    expect(toRoundFilm(film)).toEqual({ id: 603, title: "The Matrix", posterPath: "/m.jpg", year: 1999, runtime: null, voteAverage: 8.2, genres: ["Action", "Science Fiction", "Thriller"], overview: "" });
  });
  test("uses a given lookup, and drops unknown ids", () => {
    expect(toRoundFilm(film, (id) => (id === 28 ? "Fights" : undefined)).genres).toEqual(["Fights"]);
  });
});

test("newSendCode is 10 characters of the code alphabet", () => {
  const code = newSendCode();
  expect(code).toHaveLength(10);
  for (const ch of code) expect(CODE_ALPHABET).toContain(ch);
  expect(newSendCode(() => 0)).toBe("AAAAAAAAAA");
});
