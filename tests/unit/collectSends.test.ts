/**
 * The sender's collector, one pass (src/lib/collectSends.ts, run by
 * useCollectSends): which finished picks get your copy of their collection,
 * and what it's called. Your lists are a stand-in that shows each collection
 * as soon as it's made, as LibraryContext's listeners do a moment after.
 */
import { Timestamp } from "firebase/firestore";
import type { CollectionInput } from "@/src/data/library";
import type { CollectionInfo, MovieSnapshot, Send, SendPick } from "@/src/data/types";
import { makeMissingCollections, type CollectorLibrary, type CollectorPass } from "@/src/lib/collectSends";

const film = (id: number): MovieSnapshot => ({
  movieId: id,
  title: `Film ${id}`,
  posterPath: null,
  releaseDate: null,
  year: 2001,
  genreIds: [18],
  voteAverage: 7,
  originalLanguage: "en",
});

/** Alex's "Noir", sent: films 1 to 4. */
const send = (code: string): Send => ({
  code,
  createdBy: "alex",
  senderName: "Alex",
  title: "Noir",
  note: "",
  films: [1, 2, 3, 4].map(film),
  filmIds: [1, 2, 3, 4],
  filmCount: 4,
  from: { kind: "list", listId: "noir" },
  createdAt: Timestamp.now(),
  expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
  stoppedAt: null,
  pickerCount: 1,
});

const tokenOf = (uid: string) => `${uid}Token`.padEnd(20, "0");

/** A finished pick on Alex's send. */
const pick = (uid: string, name: string, kept: number[], extra: Partial<SendPick> = {}): SendPick => ({
  uid,
  sendCode: "K7P4QXMN23",
  sendOwner: "alex",
  name,
  token: tokenOf(uid),
  kept,
  skipped: [1, 2, 3, 4].filter((id) => !kept.includes(id)),
  done: true,
  startedAt: null,
  finishedAt: null,
  updatedAt: null,
  expiresAt: null,
  ...extra,
});

type Listed = { id: string; name: string; collection: CollectionInfo | null };

/** Someone's lists: what createCollection was asked to make, shown at once unless `slow` (then when `show()` is called). */
function lists(start: Listed[] = [], { slow = false } = {}) {
  const all = [...start];
  const memberships = new Map<number, string[]>();
  const made: CollectionInput[] = [];
  const waiting: (() => void)[] = [];
  const library: CollectorLibrary = {
    get lists() {
      return all;
    },
    get collections() {
      return all.filter((l) => l.collection);
    },
    entryFor: (movieId) => (memberships.has(movieId) ? { listIds: memberships.get(movieId)! } : undefined),
    createCollection: async (input) => {
      made.push(input);
      const appear = () => {
        all.push({ id: input.info.source, name: input.name, collection: input.info });
        for (const f of input.films) memberships.set(f.movieId, [...(memberships.get(f.movieId) ?? []), input.info.source]);
      };
      if (slow) waiting.push(appear);
      else appear();
      return input.info.source;
    },
  };
  return { library, made, show: () => waiting.splice(0).forEach((appear) => appear()) };
}

/** A pass for Alex over these picks, with Alex's lists; `extra` replaces any part of it. */
function passOver(picks: SendPick[], library: CollectorLibrary, extra: Partial<CollectorPass> = {}) {
  const failed = new Set<string>();
  const waiting: number[] = [];
  const pass: CollectorPass = {
    picks,
    library: () => library,
    isBlocked: () => false,
    dismissed: () => new Set(),
    failed: () => failed,
    stillYou: () => true,
    getSend: async (code) => send(code),
    setWaiting: (count) => waiting.push(count),
    settleMs: 2000,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 5))),
    ...extra,
  };
  return { pass, failed, waiting };
}

const until = async (ok: () => boolean) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  expect(ok()).toBe(true);
};

describe("a pass makes your copy of each collection that's missing", () => {
  test("one per finished pick that kept something, named sender & picker, holding only the films kept, known by the pick's token", async () => {
    const alex = lists();
    const { pass, waiting } = passOver([pick("sam", "Sam", [1, 2]), pick("jo", "Jo", []), pick("kim", "Kim", [3])], alex.library);
    await makeMissingCollections(pass);
    expect(alex.made).toEqual([
      { name: "Alex & Sam", info: { with: ["Sam"], fromTitle: "Noir", fromName: "Alex", source: tokenOf("sam") }, films: [film(1), film(2)] },
      { name: "Alex & Kim", info: { with: ["Kim"], fromTitle: "Noir", fromName: "Alex", source: tokenOf("kim") }, films: [film(3)] },
    ]);
    expect(waiting).toEqual([0]);
  });

  test("not one already made, one you deleted, one from someone you've blocked, one that failed before, or a pick without a token", async () => {
    const alex = lists([
      { id: tokenOf("sam"), name: "Alex & Sam", collection: { with: ["Sam"], fromTitle: "Noir", fromName: "Alex", source: tokenOf("sam") } },
    ]);
    const picks = [
      pick("sam", "Sam", [1]),
      pick("jo", "Jo", [1]),
      pick("kim", "Kim", [1]),
      pick("lee", "Lee", [1]),
      pick("max", "Max", [1], { token: "" }),
      pick("ann", "Ann", [2]),
    ];
    const { pass, failed } = passOver(picks, alex.library, { dismissed: () => new Set([tokenOf("jo")]), isBlocked: (uid) => uid === "kim" });
    failed.add(tokenOf("lee"));
    await makeMissingCollections(pass);
    expect(alex.made.map((m) => m.name)).toEqual(["Alex & Ann"]);
  });

  test("the same two people twice: the second is named with a 2", async () => {
    const alex = lists([
      { id: "OldToken000000000000", name: "Alex & Sam", collection: { with: ["Sam"], fromTitle: "Noir", fromName: "Alex", source: "OldToken000000000000" } },
    ]);
    await makeMissingCollections(passOver([pick("sam", "Sam", [4])], alex.library).pass);
    expect(alex.made.map((m) => m.name)).toEqual(["Alex & Sam 2"]);
  });

  test("a send it can't read is skipped, and not tried again until eyelevel restarts", async () => {
    const alex = lists();
    const { pass, failed } = passOver([pick("sam", "Sam", [1]), pick("jo", "Jo", [2], { sendCode: "GONEGONE23" })], alex.library, {
      getSend: async (code) => (code === "GONEGONE23" ? null : send(code)),
    });
    await makeMissingCollections(pass);
    expect(alex.made.map((m) => m.name)).toEqual(["Alex & Sam"]);
    expect([...failed]).toEqual([tokenOf("jo")]);
  });

  test("at 100 collections, the rest wait, and the Lists tab hears how many", async () => {
    const full = Array.from({ length: 100 }, (_, i) => {
      const id = `Filler${String(i).padStart(14, "0")}`;
      return { id, name: `Filler ${i}`, collection: { with: ["X"], fromTitle: "T", fromName: "N", source: id } };
    });
    const alex = lists(full);
    const { pass, waiting } = passOver([pick("sam", "Sam", [1]), pick("jo", "Jo", [2])], alex.library);
    await makeMissingCollections(pass);
    expect(alex.made).toEqual([]);
    expect(waiting).toEqual([2]);
  });
});

// :103: a pass runs on through Alex's picks after Alex signs out, while the
// app's lists (LibraryContext) are already the next account's.
describe("an account switch during a pass writes nothing into the second account", () => {
  test("switched while a send is being read: nothing is made in either account's lists, and nothing marked failed or waiting", async () => {
    let signedIn = "alex";
    const alex = lists();
    const bob = lists();
    let answer = () => {};
    const { pass, failed, waiting } = passOver([pick("sam", "Sam", [1, 2])], alex.library, {
      library: () => (signedIn === "alex" ? alex.library : bob.library),
      stillYou: () => signedIn === "alex",
      getSend: (code) => new Promise((resolve) => (answer = () => resolve(send(code)))),
    });
    const running = makeMissingCollections(pass);
    // Alex signs out and Bob signs in before the send arrives.
    signedIn = "bob";
    answer();
    await running;
    expect(bob.made).toEqual([]);
    expect(alex.made).toEqual([]);
    expect([...failed]).toEqual([]);
    expect(waiting).toEqual([]);
  });

  test("switched while a collection settles: the next one isn't made, in Bob's lists or Alex's", async () => {
    let signedIn = "alex";
    const alex = lists([], { slow: true });
    const bob = lists();
    const { pass, waiting } = passOver([pick("sam", "Sam", [1]), pick("jo", "Jo", [2])], alex.library, {
      library: () => (signedIn === "alex" ? alex.library : bob.library),
      stillYou: () => signedIn === "alex",
    });
    const running = makeMissingCollections(pass);
    // Sam's collection is made in Alex's lists; before they show it, Bob is signed in.
    await until(() => alex.made.length === 1);
    signedIn = "bob";
    await running;
    expect(alex.made.map((m) => m.name)).toEqual(["Alex & Sam"]);
    expect(bob.made).toEqual([]);
    expect(waiting).toEqual([]);
  });

  test("signed out (no account) while a send is being read: nothing is made", async () => {
    let signedIn: string | null = "alex";
    const alex = lists();
    const nobody = lists();
    let answer = () => {};
    const { pass } = passOver([pick("sam", "Sam", [1])], alex.library, {
      library: () => (signedIn === "alex" ? alex.library : nobody.library),
      stillYou: () => signedIn === "alex",
      getSend: (code) => new Promise((resolve) => (answer = () => resolve(send(code)))),
    });
    const running = makeMissingCollections(pass);
    signedIn = null;
    answer();
    await running;
    expect([...alex.made, ...nobody.made]).toEqual([]);
  });
});

// M7: a pick's name is whatever its picker wrote, and it names your collection without you doing anything.
describe("the picker's name in your collection", () => {
  test("a name the word filter refuses for a name is Someone, in the collection's name and its with", async () => {
    const alex = lists();
    await makeMissingCollections(passOver([pick("sam", "Dickhead", [1]), pick("jo", "Jo", [2])], alex.library).pass);
    expect(alex.made.map((m) => [m.name, m.info.with])).toEqual([
      ["Alex & Someone", ["Someone"]],
      ["Alex & Jo", ["Jo"]],
    ]);
  });
});
