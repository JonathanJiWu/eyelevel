/**
 * Swipe together rounds against the Firestore emulator with the real rules:
 * the app's data-layer functions (src/data/swipes.ts) for members and guests,
 * raw allow/deny checks for everything they must not do, and guests kept out
 * of everything that isn't a round.
 *
 * Needs the Firestore emulator: run with `npm run test:rules`.
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, setLogLevel, Timestamp, updateDoc, type Firestore } from "firebase/firestore";
import { createRound, fetchRound, joinRound, recordSwipe, removeSwiper, roundRefs, RoundsOffError, startNextRound, toSwiper } from "@/src/data/swipes";
import type { RoundFilm } from "@/src/lib/swipe";

jest.setTimeout(60_000);
setLogLevel("error");

let testEnv: RulesTestEnvironment;
const RULES = readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8");

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({ projectId: "demo-eyelevel", firestore: { rules: RULES, host: "127.0.0.1", port: 8080 } });
});
afterAll(async () => testEnv?.cleanup());
beforeEach(async () => testEnv.clearFirestore());

const member = (uid: string) => testEnv.authenticatedContext(uid, { email_verified: true, firebase: { sign_in_provider: "password" } }).firestore() as unknown as Firestore;
// Someone who joined without an account: Firebase anonymous sign-in.
const guest = (uid: string) => testEnv.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } }).firestore() as unknown as Firestore;
const nobody = () => testEnv.unauthenticatedContext().firestore() as unknown as Firestore;

const film = (id: number): RoundFilm => ({
  id,
  title: `Film ${id}`,
  posterPath: `/p${id}.jpg`,
  year: 2001,
  runtime: 110,
  voteAverage: 7.4,
  genres: ["Drama", "Romance"],
  overview: "Two people, one city.",
});
const FILMS = Array.from({ length: 10 }, (_, i) => film(i + 1));
const codes = (...list: string[]) => () => list.shift() ?? "ZZZZZZ";

async function startRound(db: Firestore, uid: string, code = "K7P4QX") {
  return createRound(db, uid, { hostName: "Ana", pool: "Popular right now", films: FILMS }, codes(code));
}

async function asAdmin(fn: (db: Firestore) => Promise<void>) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => fn(ctx.firestore() as unknown as Firestore));
}

describe("a round", () => {
  it("a guest starts one, a member joins, both swipe, and both see everyone's swipes", async () => {
    const ana = guest("ana");
    const code = await startRound(ana, "ana");
    expect(code).toBe("K7P4QX");
    const round = (await fetchRound(ana, code))!;
    expect(round.films.map((f) => f.id)).toEqual(FILMS.map((f) => f.id));
    expect(round.hostName).toBe("Ana");
    expect(round.expiresAt.getTime() - Date.now()).toBeGreaterThan(23 * 3600 * 1000);

    await joinRound(ana, round, "ana", { name: "Ana", color: "#00897B", account: false });
    const ben = member("ben");
    await joinRound(ben, round, "ben", { name: "Ben", color: "#1E88E5", account: true });
    await recordSwipe(ana, code, "ana", 1, true);
    await recordSwipe(ana, code, "ana", 2, false);
    await recordSwipe(ben, code, "ben", 1, true);
    // Changing your mind moves the film to the other side.
    await recordSwipe(ben, code, "ben", 1, false);

    const people = (await getDocs(roundRefs.swipers(ana, code))).docs.map((d) => toSwiper(d)!);
    expect(people.find((p) => p.id === "ana")).toMatchObject({ likes: [1], passes: [2], account: false });
    expect(people.find((p) => p.id === "ben")).toMatchObject({ likes: [], passes: [1], account: true });

    // Joining again keeps your swipes.
    await joinRound(ana, round, "ana", { name: "Ana B.", color: "#00897B", account: false });
    expect(toSwiper(await getDoc(roundRefs.swiper(ana, code, "ana")))).toMatchObject({ name: "Ana B.", likes: [1], passes: [2] });
  });

  it("opens to anyone with the code, but rounds can't be listed and swipes need a sign-in", async () => {
    await startRound(guest("ana"), "ana");
    await assertSucceeds(getDoc(doc(nobody(), "swipes/K7P4QX")));
    await assertFails(getDocs(collection(nobody(), "swipes")));
    await assertFails(getDocs(collection(member("ben"), "swipes")));
    await assertFails(getDocs(roundRefs.swipers(nobody(), "K7P4QX")));
    await assertSucceeds(getDocs(roundRefs.swipers(guest("cy"), "K7P4QX")));
  });

  it("can't be started signed out, under a bad code, for someone else or with the wrong films", async () => {
    const ana = guest("ana");
    const good = {
      createdBy: "ana",
      hostName: "Ana",
      pool: "Popular right now",
      query: "",
      seen: [],
      films: FILMS,
      filmIds: FILMS.map((f) => f.id),
      number: 1,
      prev: null,
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + 24 * 3600 * 1000),
    };
    await assertFails(setDoc(doc(nobody(), "swipes/K7P4QX"), good));
    await assertFails(setDoc(doc(ana, "swipes/K0P4QX"), good)); // 0 never appears in codes
    await assertFails(setDoc(doc(ana, "swipes/K7P4Q"), good));
    await assertFails(setDoc(doc(ana, "swipes/K7P4QX"), { ...good, createdBy: "ben" }));
    await assertFails(setDoc(doc(ana, "swipes/K7P4QX"), { ...good, films: FILMS.slice(0, 9), filmIds: good.filmIds.slice(0, 9) }));
    await assertFails(setDoc(doc(ana, "swipes/K7P4QX"), { ...good, filmIds: [...good.filmIds.slice(1), 99] }));
    await assertFails(setDoc(doc(ana, "swipes/K7P4QX"), { ...good, films: [{ ...FILMS[0], overview: "x".repeat(301) }, ...FILMS.slice(1)] }));
    await assertFails(setDoc(doc(ana, "swipes/K7P4QX"), { ...good, films: [{ ...FILMS[0], cast: ["?"] }, ...FILMS.slice(1)] }));
    await assertFails(setDoc(doc(ana, "swipes/K7P4QX"), { ...good, expiresAt: Timestamp.fromMillis(Date.now() + 7 * 24 * 3600 * 1000) }));
    await assertFails(setDoc(doc(ana, "swipes/K7P4QX"), { ...good, extra: true }));
    await assertFails(setDoc(doc(ana, "swipes/K7P4QX"), { ...good, query: "x".repeat(501) }));
    await assertFails(setDoc(doc(ana, "swipes/K7P4QX"), { ...good, seen: Array.from({ length: 51 }, (_, i) => i + 100) }));
    await assertSucceeds(setDoc(doc(ana, "swipes/K7P4QX"), good));
    // Taken: starting it again would be an update, which is refused.
    await assertFails(setDoc(doc(guest("ben"), "swipes/K7P4QX"), { ...good, createdBy: "ben" }));
  });

  it("picks a free code when the first one is taken", async () => {
    await startRound(guest("ana"), "ana", "K7P4QX");
    const code = await createRound(guest("ben"), "ben", { hostName: "Ben", pool: "Hidden gems", films: FILMS }, codes("K7P4QX", "MN23XY"));
    expect(code).toBe("MN23XY");
  });

  it("says so when the rules for rounds aren't published", async () => {
    // Signed out, the same refusal a site without these rules gives.
    await expect(createRound(nobody(), "ana", { hostName: "Ana", pool: "Popular right now", films: FILMS }, codes("K7P4QX"))).rejects.toBeInstanceOf(RoundsOffError);
  });
});

describe("swipes", () => {
  beforeEach(async () => {
    await startRound(guest("ana"), "ana");
  });
  const base = (overrides: Record<string, unknown> = {}) => ({
    name: "Cy",
    color: "#43A047",
    likes: [],
    passes: [],
    account: false,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    expiresAt: Timestamp.fromMillis(0),
    ...overrides,
  });
  async function expiresAt() {
    return (await getDoc(doc(nobody(), "swipes/K7P4QX"))).data()!.expiresAt as Timestamp;
  }

  it("are each person's own, and only for the round's films", async () => {
    const cy = guest("cy");
    const exp = await expiresAt();
    await assertFails(setDoc(doc(cy, "swipes/K7P4QX/swipers/dee"), base({ expiresAt: exp })));
    await assertFails(setDoc(doc(cy, "swipes/K7P4QX/swipers/cy"), base({ expiresAt: exp, likes: [99] })));
    await assertFails(setDoc(doc(cy, "swipes/K7P4QX/swipers/cy"), base({ expiresAt: exp, name: "" })));
    await assertFails(setDoc(doc(cy, "swipes/K7P4QX/swipers/cy"), base({ expiresAt: exp, color: "red" })));
    // The round's expiry, not one of their own.
    await assertFails(setDoc(doc(cy, "swipes/K7P4QX/swipers/cy"), base({ expiresAt: Timestamp.fromMillis(Date.now() + 9e9) })));
    // Only members can say they have an account.
    await assertFails(setDoc(doc(cy, "swipes/K7P4QX/swipers/cy"), base({ expiresAt: exp, account: true })));
    await assertSucceeds(setDoc(doc(member("dee"), "swipes/K7P4QX/swipers/dee"), base({ expiresAt: exp, name: "Dee", account: true })));
    await assertSucceeds(setDoc(doc(cy, "swipes/K7P4QX/swipers/cy"), base({ expiresAt: exp, likes: [1, 2], passes: [3] })));
    // Joining time stays as it was.
    await assertFails(updateDoc(doc(cy, "swipes/K7P4QX/swipers/cy"), { joinedAt: Timestamp.fromMillis(1), updatedAt: serverTimestamp() }));
    // Someone else's swipes can't be changed or removed; your own can be removed.
    await assertFails(updateDoc(doc(guest("dee"), "swipes/K7P4QX/swipers/cy"), { likes: [], updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(guest("dee"), "swipes/K7P4QX/swipers/cy")));
    await assertSucceeds(deleteDoc(doc(cy, "swipes/K7P4QX/swipers/cy")));
  });

  it("can be taken out by the person who started the round, and no one else", async () => {
    const exp = await expiresAt();
    await setDoc(doc(guest("cy"), "swipes/K7P4QX/swipers/cy"), base({ expiresAt: exp }));
    await setDoc(doc(guest("dee"), "swipes/K7P4QX/swipers/dee"), base({ expiresAt: exp, name: "Dee" }));
    await assertFails(deleteDoc(doc(guest("dee"), "swipes/K7P4QX/swipers/cy")));
    await assertFails(deleteDoc(doc(member("eve"), "swipes/K7P4QX/swipers/cy")));
    await assertFails(deleteDoc(doc(nobody(), "swipes/K7P4QX/swipers/cy")));
    // Ana started it.
    await assertSucceeds(deleteDoc(doc(guest("ana"), "swipes/K7P4QX/swipers/cy")));
    await removeSwiper(guest("ana"), "K7P4QX", "dee");
    expect((await getDocs(roundRefs.swipers(guest("ana"), "K7P4QX"))).size).toBe(0);
  });

  it("stop once the round has expired", async () => {
    await asAdmin(async (db) => {
      await updateDoc(doc(db, "swipes/K7P4QX"), { expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
    });
    const exp = await expiresAt();
    await assertFails(setDoc(doc(guest("cy"), "swipes/K7P4QX/swipers/cy"), base({ expiresAt: exp })));
  });
});

describe("ten more", () => {
  it("points a round at the next one, once, and only from someone in it", async () => {
    const ana = guest("ana");
    await startRound(ana, "ana", "K7P4QX");
    const round = (await fetchRound(ana, "K7P4QX"))!;
    const cy = guest("cy");
    // Not in the round yet: can't move it on.
    await createRound(cy, "cy", { hostName: "Cy", pool: "Hidden gems", films: FILMS }, codes("CCCCCC"));
    await assertFails(updateDoc(doc(cy, "swipes/K7P4QX"), { next: "CCCCCC" }));

    await joinRound(ana, round, "ana", { name: "Ana", color: "#00897B", account: false });
    await assertFails(updateDoc(doc(ana, "swipes/K7P4QX"), { next: "NNNNNN" })); // no such round
    await assertFails(updateDoc(doc(ana, "swipes/K7P4QX"), { next: "K7P4QX" })); // itself
    await assertFails(updateDoc(doc(ana, "swipes/K7P4QX"), { next: "CCCCCC", pool: "Other" }));
    // Someone else's round, not started as this one's next: everyone would be sent there.
    await assertFails(updateDoc(doc(ana, "swipes/K7P4QX"), { next: "CCCCCC" }));

    const next = await startNextRound(ana, "ana", round, { hostName: "Ana", pool: "Popular right now", films: FILMS });
    const after = (await fetchRound(ana, "K7P4QX"))!;
    expect(after.next).toBe(next);
    expect((await fetchRound(ana, next))!).toMatchObject({ number: 2, prev: "K7P4QX", seen: FILMS.map((f) => f.id) });
    // Only once: someone pressing it a moment later joins the same next round.
    const ben = guest("ben");
    await joinRound(ben, round, "ben", { name: "Ben", color: "#1E88E5", account: false });
    await assertFails(updateDoc(doc(ben, "swipes/K7P4QX"), { next: "CCCCCC" }));
    expect(await startNextRound(ben, "ben", round, { hostName: "Ben", pool: "Popular right now", films: FILMS })).toBe(next);
  });
});

describe("the fullest round", () => {
  // Every field at its longest, in a round after another: the most a round's
  // rule ever has to check.
  const fullest = () => {
    const films = Array.from({ length: 10 }, (_, i) => ({
      ...film(i + 1),
      title: "T".repeat(200),
      posterPath: "/".padEnd(200, "p"),
      genres: ["Science Fiction", "Documentary", "Romance"],
      overview: "O".repeat(300),
    }));
    return {
      createdBy: "ana",
      hostName: "A".repeat(40),
      pool: "P".repeat(60),
      query: "q".repeat(500),
      seen: Array.from({ length: 50 }, (_, i) => 100 + i),
      films,
      filmIds: films.map((f) => f.id),
      number: 50,
      prev: "MN23XY",
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + 24 * 3600 * 1000),
    };
  };

  it("can be started", async () => {
    await assertSucceeds(setDoc(doc(guest("ana"), "swipes/K7P4QX"), fullest()));
  });

  // Rules stop after 1,000 expressions per write, and a round's ten films use
  // a good share of them (an earlier version of these rules ran out when a
  // round had a round before it). So the fullest round must also fit with 40
  // more checks, about 300 expressions, added to the round's rule.
  it("leaves room under the rules' 1,000-expression limit", async () => {
    const checks = Array.from({ length: 40 }, (_, i) => `d.number != -${i + 1}`);
    const extra = [checks.slice(0, 20), checks.slice(20)].map((c, i) => `function extra${i}(d) { return ${c.join(" && ")}; }`).join("\n    ");
    const anchor = "&& d.number is int && d.number >= 1 && d.number <= 50";
    expect(RULES.split(anchor)).toHaveLength(2);
    const rules = RULES.replace(anchor, `&& extra0(d) && extra1(d) ${anchor}`).replace("function validRound(d) {", `${extra}\n    function validRound(d) {`);
    const padded = await initializeTestEnvironment({ projectId: "demo-eyelevel-headroom", firestore: { rules, host: "127.0.0.1", port: 8080 } });
    try {
      const db = padded.authenticatedContext("ana", { firebase: { sign_in_provider: "anonymous" } }).firestore() as unknown as Firestore;
      await assertSucceeds(setDoc(doc(db, "swipes/K7P4QX"), fullest()));
    } finally {
      await padded.cleanup();
    }
  });

  it("reads back tidy whatever its films hold", async () => {
    const films = FILMS.map((f, i) =>
      i === 0 ? { id: f.id, title: `  ${"T".repeat(250)}`, posterPath: "https://example.com/x.jpg", year: "2001", genres: ["", "A", "B", "C", "D"], overview: "O".repeat(300) } : f,
    );
    await assertSucceeds(setDoc(doc(guest("ana"), "swipes/K7P4QX"), { ...fullest(), films: films.map((f, i) => (i === 0 ? { ...f, title: f.title.slice(0, 200) } : f)), prev: null, number: 1 }));
    const first = (await fetchRound(guest("ana"), "K7P4QX"))!.films[0];
    expect(first).toMatchObject({ id: 1, posterPath: null, year: null, genres: ["A", "B", "C"], runtime: null, voteAverage: null });
    expect(first.title).toBe("T".repeat(198));
    // A film without a title isn't shown at all.
    await asAdmin(async (db) => {
      await updateDoc(doc(db, "swipes/K7P4QX"), { films: FILMS.map((f, i) => (i === 1 ? { ...f, title: 7 } : f)) });
    });
    expect((await fetchRound(guest("ana"), "K7P4QX"))!.films.map((f) => f.id)).toEqual(FILMS.map((f) => f.id).filter((id) => id !== 2));
  });
});

describe("members before their email address is confirmed", () => {
  it("can't start or join a round (guests, with no address, can)", async () => {
    const una = testEnv.authenticatedContext("una", { email_verified: false, firebase: { sign_in_provider: "password" } }).firestore() as unknown as Firestore;
    await expect(startRound(una, "una")).rejects.toThrow();
    const code = await startRound(guest("ana"), "ana");
    const round = (await fetchRound(una, code))!;
    await expect(joinRound(una, round, "una", { name: "Una", color: "#E4572E", account: true })).rejects.toThrow();
    await expect(joinRound(guest("gus"), round, "gus", { name: "Gus", color: "#4C9F70", account: false })).resolves.toBeUndefined();
  });
});

describe("guests", () => {
  it("can take part in rounds and nothing else", async () => {
    await asAdmin(async (db) => {
      await setDoc(doc(db, "profiles/ana"), { uid: "ana", displayName: "Ana" });
      await setDoc(doc(db, "users/ana/shared/index"), { movies: {} });
      await setDoc(doc(db, "findBy/email:abc"), { uid: "ana" });
      await setDoc(doc(db, "programme/discover"), { title: "Tonight" });
    });
    const g = guest("visitor");
    await assertFails(getDoc(doc(g, "profiles/ana")));
    await assertFails(getDoc(doc(g, "findBy/email:abc")));
    await assertFails(getDoc(doc(g, "users/ana/shared/index")));
    await assertFails(setDoc(doc(g, "users/visitor"), { schemaVersion: 2 }));
    await assertFails(setDoc(doc(g, "usernames/visitor"), { uid: "visitor" }));
    // What everyone can see, a guest can too.
    await assertSucceeds(getDoc(doc(g, "programme/discover")));
    // Members still can.
    await assertSucceeds(getDoc(doc(member("ben"), "profiles/ana")));
  });
});
