/**
 * Sending a list by link, against the Firestore emulator with the real rules:
 * the send anyone with the link can read while it's open (sends/{code}), each
 * person's picks under it (sends/{code}/pickers/{uid}), the people its sender
 * removed (sends/{code}/removed/{uid}), and the queries across sends that the
 * sender's and the picker's apps make. Raw allow/deny checks; the app's data
 * layer comes with src/data/sends.ts.
 *
 * Needs the Firestore emulator: run with `npm run test:rules`.
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  setLogLevel,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
  type QueryConstraint,
} from "firebase/firestore";

jest.setTimeout(60_000);
setLogLevel("error");

let testEnv: RulesTestEnvironment;
const RULES = readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8");

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({ projectId: "demo-eyelevel", firestore: { rules: RULES, host: "127.0.0.1", port: 8080 } });
});
afterAll(async () => testEnv?.cleanup());
beforeEach(async () => testEnv.clearFirestore());

const member = (uid: string) => testEnv.authenticatedContext(uid, { firebase: { sign_in_provider: "password" } }).firestore() as unknown as Firestore;
// Someone signed in without an account: Firebase anonymous sign-in.
const guest = (uid: string) => testEnv.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } }).firestore() as unknown as Firestore;
const nobody = () => testEnv.unauthenticatedContext().firestore() as unknown as Firestore;

async function asAdmin<T>(fn: (db: Firestore) => Promise<T>): Promise<T> {
  let result: T | undefined;
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    result = await fn(ctx.firestore() as unknown as Firestore);
  });
  return result as T;
}
const adminGet = (path: string) => asAdmin(async (db) => (await getDoc(doc(db, path))).data());
const adminUpdate = (path: string, data: DocumentData) => asAdmin((db) => updateDoc(doc(db, path), data));

const CODE = "K7P4QXMN23";
const SEND = `sends/${CODE}`;
const pickerPath = (uid: string) => `${SEND}/pickers/${uid}`;
const removedPath = (uid: string) => `${SEND}/removed/${uid}`;
const DAY = 24 * 3600 * 1000;
const fromNow = (days: number) => Timestamp.fromMillis(Date.now() + days * DAY);
const past = () => Timestamp.fromMillis(Date.now() - 60_000);

/** A film as a list holds it (MovieSnapshot). */
const film = (id: number) => ({
  movieId: id,
  title: `Film ${id}`,
  posterPath: `/p${id}.jpg`,
  releaseDate: "2001-06-01",
  year: 2001,
  genreIds: [18, 10749],
  voteAverage: 7.4,
  originalLanguage: "en",
});
const FILMS = [1, 2, 3, 4].map(film);

/** Alex's Watchlist, sent: four films, open for 30 days. */
function send(overrides: DocumentData = {}): DocumentData {
  const films: DocumentData[] = overrides.films ?? FILMS;
  return {
    createdBy: "alex",
    senderName: "Alex",
    title: "Watchlist",
    note: "For the weekend",
    films,
    filmIds: films.map((f) => f.movieId),
    filmCount: films.length,
    from: { kind: "list", listId: "list1" },
    createdAt: serverTimestamp(),
    expiresAt: fromNow(30),
    stoppedAt: null,
    pickerCount: 0,
    ...overrides,
  };
}

const sendIt = (overrides: DocumentData = {}) => assertSucceeds(setDoc(doc(member("alex"), SEND), send(overrides)));

/** A pick's token, as the app makes one: 20 letters and digits (here from the uid, so each person's differs). */
const tokenOf = (uid: string) => `${uid}Token`.padEnd(20, "0");

/** Someone's picks as they start: nothing decided yet, 30 days to finish. */
const pick = (uid: string, overrides: DocumentData = {}): DocumentData => ({
  uid,
  sendCode: CODE,
  sendOwner: "alex",
  name: uid.charAt(0).toUpperCase() + uid.slice(1),
  token: tokenOf(uid),
  kept: [],
  skipped: [],
  done: false,
  startedAt: serverTimestamp(),
  finishedAt: null,
  updatedAt: serverTimestamp(),
  expiresAt: fromNow(30),
  ...overrides,
});

/** Starting: my picks, and the send's pickerCount + `by`, in one batch. */
function start(db: Firestore, uid: string, overrides: DocumentData = {}, by = 1) {
  const batch = writeBatch(db);
  batch.set(doc(db, pickerPath(uid)), pick(uid, overrides));
  if (by) batch.update(doc(db, SEND), { pickerCount: increment(by) });
  return batch.commit();
}

/** Continuing: what I've kept and skipped so far. */
const decide = (db: Firestore, uid: string, kept: number[], skipped: number[], extra: DocumentData = {}) =>
  updateDoc(doc(db, pickerPath(uid)), { kept, skipped, updatedAt: serverTimestamp(), ...extra });

/** Finishing: done now, kept for 90 days. */
const finish = (db: Firestore, uid: string, kept: number[], skipped: number[], extra: DocumentData = {}) =>
  updateDoc(doc(db, pickerPath(uid)), {
    kept,
    skipped,
    done: true,
    finishedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    expiresAt: fromNow(90),
    ...extra,
  });

/** A removed doc, as the sender writes it. */
const removal = (owner = "alex") => ({ sendOwner: owner, removedAt: serverTimestamp() });

/** Remove: the sender marks the person removed and deletes their picks, in one batch. */
function remove(db: Firestore, uid: string) {
  const batch = writeBatch(db);
  batch.set(doc(db, removedPath(uid)), removal());
  batch.delete(doc(db, pickerPath(uid)));
  return batch.commit();
}

/** A send's picks, or the people its sender removed, as a query. */
const pickersOf = (db: Firestore, ...filters: QueryConstraint[]) => getDocs(query(collection(db, `${SEND}/pickers`), ...filters));
const removedOf = (db: Firestore, ...filters: QueryConstraint[]) => getDocs(query(collection(db, `${SEND}/removed`), ...filters));
const ownedBy = (uid: string) => where("sendOwner", "==", uid);

const stopSharing = (db: Firestore) => updateDoc(doc(db, SEND), { stoppedAt: serverTimestamp() });

/** `owner` blocks `other` (written with rules off; blocking has its own tests). */
const block = (owner: string, other: string) => asAdmin((db) => setDoc(doc(db, `users/${owner}/blocked/${other}`), { createdAt: Timestamp.now() }));

const readSend = (db: Firestore) => getDoc(doc(db, SEND));

describe("a send", () => {
  it("a member creates a valid send; guests, signed-out visitors, other uids, 201 films, a 141-character note and a 32-day expiry are refused", async () => {
    const alex = member("alex");
    const at = (code: string) => doc(alex, `sends/${code}`);
    await assertFails(setDoc(doc(guest("gus"), SEND), send({ createdBy: "gus" })));
    await assertFails(setDoc(doc(nobody(), SEND), send()));
    await assertFails(setDoc(at(CODE), send({ createdBy: "sam" })));
    await assertFails(setDoc(at(CODE), send({ films: Array.from({ length: 201 }, (_, i) => film(i + 1)) })));
    await assertFails(setDoc(at(CODE), send({ note: "n".repeat(141) })));
    await assertFails(setDoc(at(CODE), send({ expiresAt: fromNow(32) })));
    // The rest of its shape.
    await assertFails(setDoc(at(CODE), send({ films: [] })));
    await assertFails(setDoc(at(CODE), send({ filmIds: [1, 2, 3] })));
    await assertFails(setDoc(at(CODE), send({ filmCount: 5 })));
    await assertFails(setDoc(at(CODE), send({ title: "" })));
    await assertFails(setDoc(at(CODE), send({ title: "t".repeat(61) })));
    await assertFails(setDoc(at(CODE), send({ senderName: "s".repeat(61) })));
    await assertFails(setDoc(at(CODE), send({ from: { kind: "diary", listId: "list1" } })));
    await assertFails(setDoc(at(CODE), send({ from: { kind: "list", listId: "l".repeat(65) } })));
    await assertFails(setDoc(at(CODE), send({ from: { kind: "list", listId: "list1", owner: "alex" } })));
    await assertFails(setDoc(at(CODE), send({ expiresAt: fromNow(28) })));
    await assertFails(setDoc(at(CODE), send({ createdAt: past() })));
    await assertFails(setDoc(at(CODE), send({ stoppedAt: serverTimestamp() })));
    await assertFails(setDoc(at(CODE), send({ pickerCount: 1 })));
    // Who's removed is never on the send: anyone with the link can read it.
    await assertFails(setDoc(at(CODE), send({ removed: [] })));
    await assertFails(setDoc(at(CODE), send({ extra: true })));

    await assertSucceeds(setDoc(at(CODE), send()));
    // Taken: sending under it again would be changing it, which is refused.
    await assertFails(setDoc(doc(member("sam"), SEND), send({ createdBy: "sam" })));
  });

  it("the 30- and 90-day expiries allow a phone's clock a day off: 23 hours either way is accepted, 25 hours refused, when sending, starting and finishing (M6)", async () => {
    const HOUR = 3600 * 1000;
    const off = (days: number, hours: number) => Timestamp.fromMillis(Date.now() + days * DAY + hours * HOUR);
    const alex = member("alex");
    // Sending: 30 days.
    await assertSucceeds(setDoc(doc(alex, "sends/K7P4QXMN22"), send({ expiresAt: off(30, 23) })));
    await assertSucceeds(setDoc(doc(alex, "sends/K7P4QXMN24"), send({ expiresAt: off(30, -23) })));
    await assertFails(setDoc(doc(alex, "sends/K7P4QXMN25"), send({ expiresAt: off(30, 25) })));
    await assertFails(setDoc(doc(alex, "sends/K7P4QXMN26"), send({ expiresAt: off(30, -25) })));
    // Starting: 30 days to finish.
    await sendIt();
    await assertFails(start(member("sam"), "sam", { expiresAt: off(30, 25) }));
    await assertFails(start(member("sam"), "sam", { expiresAt: off(30, -25) }));
    await assertSucceeds(start(member("sam"), "sam", { expiresAt: off(30, 23) }));
    await assertSucceeds(start(member("jo"), "jo", { expiresAt: off(30, -23) }));
    // Finishing: kept 90 days.
    await assertFails(finish(member("sam"), "sam", [1], [2], { expiresAt: off(90, 25) }));
    await assertFails(finish(member("sam"), "sam", [1], [2], { expiresAt: off(90, -25) }));
    await assertSucceeds(finish(member("sam"), "sam", [1], [2], { expiresAt: off(90, -23) }));
    await assertSucceeds(finish(member("jo"), "jo", [1], [2], { expiresAt: off(90, 23) }));
  });

  it("filmIds that don't start with a whole number, or that repeat a film, are refused (probe A5)", async () => {
    const at = doc(member("alex"), SEND);
    await assertFails(setDoc(at, send({ filmIds: ["x", { a: 1 }, null, "x"] })));
    await assertFails(setDoc(at, send({ filmIds: ["1", 2, 3, 4] })));
    await assertFails(setDoc(at, send({ filmIds: [1.5, 2, 3, 4] })));
    await assertFails(setDoc(at, send({ filmIds: [1, 2, 2, 4] })));
    await assertSucceeds(setDoc(at, send()));
  });

  it("a send's code is 10 characters of the round alphabet; a round's 6-character code is refused", async () => {
    const at = (code: string) => doc(member("alex"), `sends/${code}`);
    // A round's length, one short, one over, a 0, an O, and lower case.
    for (const code of ["K7P4QX", "K7P4QXMN2", "K7P4QXMN234", "K0P4QXMN23", "K7P4QXMN2O", "k7p4qxmn23"]) {
      await assertFails(setDoc(at(code), send()));
    }
    await assertSucceeds(setDoc(at("K7P4QXMN23"), send()));
  });

  // Rules stop after 1,000 expressions per request: the most a send and a
  // pick ever ask of them must still pass.
  it("the longest send, every text at its longest, can be sent and gone through to the end", async () => {
    const films = Array.from({ length: 200 }, (_, i) => ({ ...film(i + 1), title: "T".repeat(300), posterPath: "/".padEnd(200, "p") }));
    await sendIt({ films, senderName: "S".repeat(60), title: "T".repeat(60), note: "N".repeat(140), from: { kind: "collection", listId: "l".repeat(64) } });
    const sam = member("sam");
    const ids = films.map((f) => f.movieId);
    await assertSucceeds(start(sam, "sam", { name: "S".repeat(60) }));
    await assertSucceeds(decide(sam, "sam", ids.slice(0, 100), ids.slice(100, 199)));
    await assertSucceeds(finish(sam, "sam", ids.slice(0, 100), ids.slice(100)));
    expect(await adminGet(pickerPath("sam"))).toMatchObject({ done: true, kept: ids.slice(0, 100), skipped: ids.slice(100) });
  });

  it("anyone can get an open send by its code, except a signed-in person blocked either way; nobody can list sends except the sender's own (createdBy == me)", async () => {
    await sendIt();
    await assertSucceeds(readSend(nobody()));
    await assertSucceeds(readSend(guest("gus")));
    await assertSucceeds(readSend(member("sam")));
    await block("alex", "sam");
    await block("jo", "alex");
    await assertFails(readSend(member("sam")));
    await assertFails(readSend(member("jo")));
    await assertSucceeds(readSend(member("alex")));

    const sends = (db: Firestore, ...filters: QueryConstraint[]) => getDocs(query(collection(db, "sends"), ...filters));
    await assertFails(sends(nobody()));
    await assertFails(sends(member("kim")));
    await assertFails(sends(member("alex")));
    await assertFails(sends(member("kim"), where("createdBy", "==", "alex")));
    await assertFails(sends(nobody(), where("createdBy", "==", "alex")));
    const mine = await assertSucceeds(sends(member("alex"), where("createdBy", "==", "alex")));
    expect(mine.docs.map((d) => d.id)).toEqual([CODE]);
  });

  it("after Stop sharing, or after expiresAt: a newcomer and a signed-out visitor are refused, while the sender and an existing picker can still get it", async () => {
    await sendIt();
    await start(member("sam"), "sam");
    const closed = async () => {
      await assertFails(readSend(member("jo")));
      await assertFails(readSend(guest("gus")));
      await assertFails(readSend(nobody()));
      await assertSucceeds(readSend(member("alex")));
      await assertSucceeds(readSend(member("sam")));
    };
    await assertSucceeds(stopSharing(member("alex")));
    await closed();
    await adminUpdate(SEND, { stoppedAt: null, expiresAt: past() });
    await closed();
  });

  it("only the sender can set stoppedAt, once, to request.time; nobody can change other fields", async () => {
    await sendIt();
    const alex = member("alex");
    const sam = member("sam");
    await assertFails(stopSharing(sam));
    await assertFails(stopSharing(guest("gus")));
    await assertFails(stopSharing(nobody()));
    await assertFails(updateDoc(doc(alex, SEND), { stoppedAt: past() }));
    for (const change of [
      { title: "Renamed" },
      { note: "" },
      { senderName: "Al" },
      { films: FILMS.slice(0, 1), filmIds: [1], filmCount: 1 },
      { from: { kind: "collection", listId: "list2" } },
      { createdBy: "sam" },
      { createdAt: Timestamp.now() },
      { expiresAt: fromNow(60) },
      { pickerCount: 3 },
      // Who's removed isn't kept on the send (see "removed docs" below).
      { removed: ["jo"] },
    ]) {
      await assertFails(updateDoc(doc(alex, SEND), change));
    }
    await assertFails(updateDoc(doc(sam, SEND), { createdBy: "sam" }));

    // The one other change: someone starting adds exactly 1 to pickerCount,
    // in the batch that creates their picks; never more, never without them.
    await assertFails(updateDoc(doc(sam, SEND), { pickerCount: increment(1) }));
    await assertFails(start(sam, "sam", {}, 2));
    await assertSucceeds(start(sam, "sam"));
    expect((await adminGet(SEND))!.pickerCount).toBe(1);
    await assertFails(updateDoc(doc(sam, SEND), { pickerCount: increment(1) }));
    await assertFails(updateDoc(doc(alex, SEND), { pickerCount: increment(1) }));

    // Stop sharing: once.
    await assertSucceeds(stopSharing(alex));
    await assertFails(stopSharing(alex));
    await assertFails(updateDoc(doc(alex, SEND), { stoppedAt: null }));
    const after = (await adminGet(SEND))!;
    expect(after).toMatchObject({ title: "Watchlist", createdBy: "alex", pickerCount: 1 });
    expect(after).not.toHaveProperty("removed");
  });

  it("stopping or starting can't change anything else on the send in the same write (I1)", async () => {
    await sendIt();
    const sam = member("sam");
    // Starting, with a send update that also takes the send over.
    const hijack = writeBatch(sam);
    hijack.set(doc(sam, pickerPath("sam")), pick("sam"));
    hijack.update(doc(sam, SEND), { pickerCount: increment(1), createdBy: "sam", title: "Hijacked" });
    await assertFails(hijack.commit());
    // Stopping, while also renaming it, rewriting its films, or taking it over.
    const alex = member("alex");
    await assertFails(updateDoc(doc(alex, SEND), { stoppedAt: serverTimestamp(), title: "Renamed" }));
    await assertFails(updateDoc(doc(alex, SEND), { stoppedAt: serverTimestamp(), films: FILMS.slice(0, 1), filmIds: [1], filmCount: 1 }));
    await assertFails(updateDoc(doc(alex, SEND), { stoppedAt: serverTimestamp(), createdBy: "sam", pickerCount: 5 }));
    expect(await adminGet(SEND)).toMatchObject({ createdBy: "alex", title: "Watchlist", stoppedAt: null, pickerCount: 0, filmCount: 4 });
    expect(await adminGet(pickerPath("sam"))).toBeUndefined();
  });

  it("only the sender can delete it, as deleting their account does", async () => {
    await sendIt();
    await assertFails(deleteDoc(doc(member("sam"), SEND)));
    await assertFails(deleteDoc(doc(guest("gus"), SEND)));
    await assertFails(deleteDoc(doc(nobody(), SEND)));
    await assertSucceeds(deleteDoc(doc(member("alex"), SEND)));
  });
});

describe("picks", () => {
  beforeEach(async () => {
    await sendIt();
  });

  it("starting a pick: creating my picker document together with pickerCount + 1 in one batch succeeds; without the increment, as the sender, as a guest, on a stopped, expired or full (pickerCount 50) send, or across a block either way, it is refused", async () => {
    const sam = member("sam");
    await assertFails(start(sam, "sam", {}, 0));
    await assertFails(start(sam, "sam", {}, 2));
    await assertFails(start(member("alex"), "alex", { name: "Alex" }));
    await assertFails(start(guest("gus"), "gus"));
    // Only my own picks, for this send, as they are when starting.
    await assertFails(start(sam, "jo"));
    await assertFails(start(sam, "sam", { uid: "jo" }));
    await assertFails(start(sam, "sam", { sendCode: "MN23XYPQ45" }));
    await assertFails(start(sam, "sam", { sendOwner: "sam" }));
    await assertFails(start(sam, "sam", { name: "" }));
    await assertFails(start(sam, "sam", { kept: [99] }));
    await assertFails(start(sam, "sam", { done: true }));
    await assertFails(start(sam, "sam", { startedAt: past() }));
    await assertFails(start(sam, "sam", { finishedAt: serverTimestamp() }));
    await assertFails(start(sam, "sam", { expiresAt: fromNow(32) }));
    await assertFails(start(sam, "sam", { extra: true }));
    // No picks for a send that doesn't exist.
    await assertFails(setDoc(doc(sam, "sends/MN23XYPQ45/pickers/sam"), pick("sam", { sendCode: "MN23XYPQ45" })));

    await assertSucceeds(start(sam, "sam"));
    expect((await adminGet(SEND))!.pickerCount).toBe(1);
    expect(await adminGet(pickerPath("sam"))).toMatchObject({ uid: "sam", sendCode: CODE, sendOwner: "alex", name: "Sam", done: false });
    // Only once.
    await assertFails(start(sam, "sam"));

    // Across a block, either way.
    await block("alex", "jo");
    await block("kim", "alex");
    await assertFails(start(member("jo"), "jo"));
    await assertFails(start(member("kim"), "kim"));

    // Full: the 50th person gets in, the 51st doesn't.
    await adminUpdate(SEND, { pickerCount: 49 });
    await assertSucceeds(start(member("lee"), "lee"));
    await assertFails(start(member("max"), "max"));
    // Stopped, or expired.
    await adminUpdate(SEND, { pickerCount: 2 });
    await assertSucceeds(stopSharing(member("alex")));
    await assertFails(start(member("max"), "max"));
    await adminUpdate(SEND, { stoppedAt: null, expiresAt: past() });
    await assertFails(start(member("max"), "max"));
    expect((await adminGet(SEND))!.pickerCount).toBe(2);
  });

  it("a pick's token is 20 letters and digits, written when starting and never changed; only the picker and the sender can read it, and nobody can look a pick up by it (C1)", async () => {
    const sam = member("sam");
    // Starting without one, or with one that isn't 20 letters and digits (a send's code and a uid among them), is refused.
    const { token: _none, ...untokened } = pick("sam");
    const withoutToken = writeBatch(sam);
    withoutToken.set(doc(sam, pickerPath("sam")), untokened);
    withoutToken.update(doc(sam, SEND), { pickerCount: increment(1) });
    await assertFails(withoutToken.commit());
    for (const token of [`${CODE}_sam`, "samToken000000000000".slice(0, 19), "samToken0000000000000", "samToken00000000000-", "samToken 00000000000", 12345678901234567890, null]) {
      await assertFails(start(sam, "sam", { token }));
    }
    await assertSucceeds(start(sam, "sam"));
    expect((await adminGet(pickerPath("sam")))!.token).toBe(tokenOf("sam"));

    // Going through it and finishing keep it as it is.
    await assertFails(decide(sam, "sam", [1], [2], { token: tokenOf("other") }));
    await assertSucceeds(decide(sam, "sam", [1], [2]));
    await assertFails(finish(sam, "sam", [1], [2, 3], { token: tokenOf("other") }));
    await assertSucceeds(finish(sam, "sam", [1], [2, 3]));
    expect(await adminGet(pickerPath("sam"))).toMatchObject({ done: true, token: tokenOf("sam") });

    // The sender reads it (their copy of the collection is known by it); nobody else does, or finds a pick by it.
    expect((await assertSucceeds(getDoc(doc(member("alex"), pickerPath("sam"))))).data()!.token).toBe(tokenOf("sam"));
    await start(member("jo"), "jo");
    await assertFails(getDoc(doc(member("jo"), pickerPath("sam"))));
    await assertFails(getDoc(doc(nobody(), pickerPath("sam"))));
    for (const db of [member("jo"), member("alex"), nobody()]) {
      await assertFails(getDocs(query(collectionGroup(db, "pickers"), where("token", "==", tokenOf("sam")))));
      await assertFails(pickersOf(db, where("token", "==", tokenOf("sam"))));
    }
  });

  it("continuing: I can update my own kept/skipped while not done and before my expiresAt, and not someone else's; ids outside the send's filmIds, or more decisions than filmCount, are refused", async () => {
    const sam = member("sam");
    await start(sam, "sam");
    await start(member("jo"), "jo");
    await assertSucceeds(decide(sam, "sam", [1], [2]));
    await assertFails(decide(member("jo"), "sam", [1, 3], [2]));
    await assertFails(decide(member("alex"), "sam", [1, 3], [2]));
    await assertFails(decide(nobody(), "sam", [1, 3], [2]));
    await assertFails(decide(sam, "sam", [1, 99], [2]));
    await assertFails(decide(sam, "sam", [1], [2, 99]));
    await assertFails(decide(sam, "sam", [1, 2, 3, 4], [1]));
    // Nothing else changes while going through it.
    await assertFails(decide(sam, "sam", [1, 3], [2], { name: "Samuel" }));
    await assertFails(decide(sam, "sam", [1, 3], [2], { startedAt: Timestamp.now() }));
    await assertFails(decide(sam, "sam", [1, 3], [2], { expiresAt: fromNow(60) }));
    await assertFails(decide(sam, "sam", [1, 3], [2], { sendOwner: "jo" }));
    await assertFails(decide(sam, "sam", [1, 3], [2], { updatedAt: past() }));

    // Stopped mid-way: Sam, already in, carries on, even past the send's 30 days.
    await assertSucceeds(stopSharing(member("alex")));
    await assertSucceeds(decide(sam, "sam", [1, 3], [2]));
    await adminUpdate(SEND, { expiresAt: past() });
    await assertSucceeds(decide(sam, "sam", [1, 3], [2, 4]));
    expect(await adminGet(pickerPath("sam"))).toMatchObject({ kept: [1, 3], skipped: [2, 4], done: false });
    // Until their own 30 days are up.
    await adminUpdate(pickerPath("sam"), { expiresAt: past() });
    await assertFails(decide(sam, "sam", [1, 3], [2]));
  });

  it("finishing sets done, finishedAt = request.time and expiresAt within a day of request.time + 90 days; after done nothing can be updated", async () => {
    const sam = member("sam");
    await start(sam, "sam");
    await decide(sam, "sam", [1], [2]);
    await assertFails(finish(sam, "sam", [1, 3], [2], { finishedAt: past() }));
    await assertFails(finish(sam, "sam", [1, 3], [2], { finishedAt: null }));
    await assertFails(finish(sam, "sam", [1, 3], [2], { expiresAt: fromNow(30) }));
    await assertFails(finish(sam, "sam", [1, 3], [2], { expiresAt: fromNow(92) }));
    await assertFails(finish(sam, "sam", [1, 3], [2], { name: "Samuel" }));
    await assertFails(decide(sam, "sam", [1, 3], [2], { finishedAt: serverTimestamp() }));
    await assertFails(finish(member("jo"), "sam", [1, 3], [2]));

    // Stopped mid-way: Sam can still finish.
    await assertSucceeds(stopSharing(member("alex")));
    await assertSucceeds(finish(sam, "sam", [1, 3], [2]));
    const done = (await adminGet(pickerPath("sam")))!;
    expect(done).toMatchObject({ done: true, kept: [1, 3], skipped: [2] });
    expect(done.finishedAt).toEqual(done.updatedAt);
    const kept = (done.expiresAt as Timestamp).toMillis() - (done.finishedAt as Timestamp).toMillis();
    expect(Math.abs(kept - 90 * DAY)).toBeLessThan(3600 * 1000);

    // Finished is final.
    await assertFails(decide(sam, "sam", [1], [2, 3]));
    await assertFails(finish(sam, "sam", [1], [2, 3]));
    await assertFails(updateDoc(doc(sam, pickerPath("sam")), { done: false, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(sam, pickerPath("sam")), { expiresAt: fromNow(90), updatedAt: serverTimestamp() }));
  });

  it("a block after starting stops my updates and my reads of the send", async () => {
    const sam = member("sam");
    const jo = member("jo");
    await start(sam, "sam");
    await start(jo, "jo");
    await assertSucceeds(decide(sam, "sam", [1], []));
    await assertSucceeds(decide(jo, "jo", [1], []));
    await block("alex", "sam");
    await block("jo", "alex");
    for (const [db, uid] of [
      [sam, "sam"],
      [jo, "jo"],
    ] as const) {
      await assertFails(decide(db, uid, [1, 2], []));
      await assertFails(finish(db, uid, [1, 2], []));
      await assertFails(readSend(db));
    }
    // Once the link is closed too.
    await assertSucceeds(stopSharing(member("alex")));
    await assertFails(readSend(sam));
    await assertFails(readSend(jo));
  });

  it("a removed person can't start again or continue, and their picker doc is gone", async () => {
    const sam = member("sam");
    await start(sam, "sam");
    await start(member("jo"), "jo");
    await decide(sam, "sam", [1], [2]);
    await assertFails(remove(member("jo"), "sam"));
    await assertSucceeds(remove(member("alex"), "sam"));
    expect(await adminGet(pickerPath("sam"))).toBeUndefined();
    expect(await adminGet(removedPath("sam"))).toEqual({ sendOwner: "alex", removedAt: expect.any(Timestamp) });
    expect(await adminGet(SEND)).not.toHaveProperty("removed");
    // Sam can't start again while the link is open; Kim, new, can.
    await assertFails(start(sam, "sam"));
    await assertSucceeds(start(member("kim"), "kim"));
    // Nor carry on: Jo, marked removed alone, picks still there, can't
    // change them.
    await assertSucceeds(setDoc(doc(member("alex"), removedPath("jo")), removal()));
    await assertFails(decide(member("jo"), "jo", [1], []));
    await assertFails(finish(member("jo"), "jo", [1], []));
    // Once the link is closed, Sam can't read it either.
    await assertSucceeds(stopSharing(member("alex")));
    await assertFails(readSend(sam));
  });

  it("only the sender can read or write removed docs; the removed person and other pickers can't", async () => {
    await start(member("sam"), "sam");
    await start(member("jo"), "jo");
    await remove(member("alex"), "sam");
    const alex = member("alex");
    const all = await assertSucceeds(removedOf(alex, ownedBy("alex")));
    expect(all.docs.map((d) => d.id)).toEqual(["sam"]);
    await assertSucceeds(getDoc(doc(alex, removedPath("sam"))));
    // Even the sender only asks for their own.
    await assertFails(removedOf(alex));
    // Sam (removed), Jo (another picker), anyone else: not even to take Sam
    // back, or to remove someone in the sender's name.
    for (const db of [member("sam"), member("jo"), member("kim"), guest("gus"), nobody()]) {
      await assertFails(getDoc(doc(db, removedPath("sam"))));
      await assertFails(removedOf(db));
      await assertFails(removedOf(db, ownedBy("alex")));
      await assertFails(deleteDoc(doc(db, removedPath("sam"))));
      await assertFails(setDoc(doc(db, removedPath("jo")), removal()));
    }
    // The sender, stamped now, and never changed.
    await assertFails(setDoc(doc(alex, removedPath("kim")), removal("jo")));
    await assertFails(setDoc(doc(alex, removedPath("kim")), { removedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(alex, removedPath("kim")), { sendOwner: "alex", removedAt: past() }));
    await assertFails(setDoc(doc(alex, removedPath("kim")), { ...removal(), name: "Kim" }));
    await assertFails(setDoc(doc(alex, removedPath("kim")), {}));
    await assertFails(updateDoc(doc(alex, removedPath("sam")), { removedAt: serverTimestamp() }));
    // The sender can delete one (their account's deletion does).
    await assertSucceeds(deleteDoc(doc(alex, removedPath("sam"))));
  });

  it("a removed person can't get the send, whether it's open or closed; others still can", async () => {
    const alex = member("alex");
    await start(member("sam"), "sam");
    await start(member("jo"), "jo");
    await start(member("kim"), "kim");
    await assertSucceeds(readSend(member("sam")));
    // Sam removed as the app does it; Jo marked removed with their picks left.
    await assertSucceeds(remove(alex, "sam"));
    await assertSucceeds(setDoc(doc(alex, removedPath("jo")), removal()));
    // Open: not Sam or Jo; the sender, another picker, a newcomer, a guest
    // and a signed-out visitor can.
    await assertFails(readSend(member("sam")));
    await assertFails(readSend(member("jo")));
    for (const db of [alex, member("kim"), member("lee"), guest("gus"), nobody()]) {
      await assertSucceeds(readSend(db));
    }
    // Closed: still not Sam or Jo; the sender and another picker can.
    await assertSucceeds(stopSharing(alex));
    await assertFails(readSend(member("sam")));
    await assertFails(readSend(member("jo")));
    await assertSucceeds(readSend(alex));
    await assertSucceeds(readSend(member("kim")));
  });

  it("the sender can list and delete the send's pickers; a picker can get and delete only their own", async () => {
    await start(member("sam"), "sam");
    await start(member("jo"), "jo");
    const all = await assertSucceeds(pickersOf(member("alex"), ownedBy("alex")));
    expect(all.docs.map((d) => d.id).sort()).toEqual(["jo", "sam"]);
    await assertSucceeds(getDoc(doc(member("alex"), pickerPath("sam"))));
    // Even the sender only asks for their own.
    await assertFails(pickersOf(member("alex")));
    await assertFails(pickersOf(member("sam")));
    await assertFails(pickersOf(member("sam"), ownedBy("alex")));
    await assertFails(pickersOf(member("kim")));
    await assertFails(pickersOf(nobody()));
    await assertSucceeds(getDoc(doc(member("sam"), pickerPath("sam"))));
    await assertFails(getDoc(doc(member("sam"), pickerPath("jo"))));
    await assertFails(getDoc(doc(member("kim"), pickerPath("sam"))));
    await assertFails(getDoc(doc(nobody(), pickerPath("sam"))));

    await assertFails(deleteDoc(doc(member("sam"), pickerPath("jo"))));
    await assertFails(deleteDoc(doc(member("kim"), pickerPath("jo"))));
    await assertFails(deleteDoc(doc(nobody(), pickerPath("jo"))));
    await assertSucceeds(deleteDoc(doc(member("sam"), pickerPath("sam"))));
    await assertSucceeds(deleteDoc(doc(member("alex"), pickerPath("jo"))));
    expect((await asAdmin(async (db) => getDocs(collection(db, `${SEND}/pickers`)))).size).toBe(0);
  });

  it("a reused code's new owner can't read the old picks or removed docs (probe A3)", async () => {
    const alex = member("alex");
    const sam = member("sam");
    await start(sam, "sam");
    await decide(sam, "sam", [1, 2], []);
    // Jo was removed (her removed doc is written with rules off).
    await asAdmin((db) => setDoc(doc(db, removedPath("jo")), { sendOwner: "alex", removedAt: Timestamp.now() }));
    // Alex deletes the send, leaving its picks and removed list behind, and
    // Bob sends a list under the same code.
    await assertSucceeds(deleteDoc(doc(alex, SEND)));
    const bob = member("bob");
    await assertSucceeds(setDoc(doc(bob, SEND), send({ createdBy: "bob", senderName: "Bob" })));
    // Bob can't read or delete what was Alex's.
    await assertFails(pickersOf(bob));
    await assertFails(pickersOf(bob, ownedBy("alex")));
    await assertFails(getDoc(doc(bob, pickerPath("sam"))));
    await assertFails(deleteDoc(doc(bob, pickerPath("sam"))));
    await assertFails(removedOf(bob));
    await assertFails(removedOf(bob, ownedBy("alex")));
    await assertFails(getDoc(doc(bob, removedPath("jo"))));
    await assertFails(deleteDoc(doc(bob, removedPath("jo"))));
    // Asking for his own finds none of them.
    expect((await assertSucceeds(pickersOf(bob, ownedBy("bob")))).size).toBe(0);
    expect((await assertSucceeds(removedOf(bob, ownedBy("bob")))).size).toBe(0);
    // Alex still can, to delete them (as deleting an account does).
    expect((await assertSucceeds(pickersOf(alex, ownedBy("alex")))).docs.map((d) => d.id)).toEqual(["sam"]);
    expect((await assertSucceeds(removedOf(alex, ownedBy("alex")))).docs.map((d) => d.id)).toEqual(["jo"]);
    await assertSucceeds(deleteDoc(doc(alex, pickerPath("sam"))));
    await assertSucceeds(deleteDoc(doc(alex, removedPath("jo"))));
  });

  it("collection-group: the sender can query pickers where sendOwner == me and done == true; I can query pickers where uid == me; other queries are refused", async () => {
    // Sam has finished Alex's send and started Kim's; Jo is part-way through Alex's.
    await asAdmin(async (db) => {
      await setDoc(doc(db, "sends/MN23XYPQ45"), send({ createdBy: "kim", senderName: "Kim" }));
      await setDoc(doc(db, pickerPath("sam")), pick("sam", { kept: [1], skipped: [2, 3, 4], done: true, finishedAt: Timestamp.now(), updatedAt: Timestamp.now() }));
      await setDoc(doc(db, pickerPath("jo")), pick("jo", { kept: [2], updatedAt: Timestamp.now() }));
      await setDoc(doc(db, "sends/MN23XYPQ45/pickers/sam"), pick("sam", { sendCode: "MN23XYPQ45", sendOwner: "kim", updatedAt: Timestamp.now() }));
    });
    const pickers = (db: Firestore, ...filters: QueryConstraint[]) => getDocs(query(collectionGroup(db, "pickers"), ...filters));
    const paths = (snap: { docs: { ref: { path: string } }[] }) => snap.docs.map((d) => d.ref.path).sort();

    const finished = await assertSucceeds(pickers(member("alex"), where("sendOwner", "==", "alex"), where("done", "==", true)));
    expect(paths(finished)).toEqual([pickerPath("sam")]);
    const mine = await assertSucceeds(pickers(member("sam"), where("uid", "==", "sam")));
    expect(paths(mine)).toEqual(["sends/MN23XYPQ45/pickers/sam", pickerPath("sam")].sort());

    await assertFails(pickers(member("alex")));
    await assertFails(pickers(member("alex"), where("sendOwner", "==", "alex")));
    await assertFails(pickers(member("alex"), where("done", "==", true)));
    await assertFails(pickers(member("sam"), where("sendOwner", "==", "alex"), where("done", "==", true)));
    await assertFails(pickers(member("sam"), where("uid", "==", "jo")));
    await assertFails(pickers(nobody(), where("uid", "==", "sam")));
    await assertFails(pickers(nobody(), where("sendOwner", "==", "alex"), where("done", "==", true)));
  });
});

describe("dismissed collections (users/{uid}/dismissed/{token})", () => {
  const path = (uid: string, token = tokenOf("sam")) => `users/${uid}/dismissed/${token}`;

  it("only the owner can create, write again, get, list and delete; it holds exactly dismissedAt = request.time", async () => {
    const alex = member("alex");
    await assertSucceeds(setDoc(doc(alex, path("alex")), { dismissedAt: serverTimestamp() }));
    await assertSucceeds(getDoc(doc(alex, path("alex"))));
    expect((await assertSucceeds(getDocs(collection(alex, "users/alex/dismissed")))).docs.map((d) => d.id)).toEqual([tokenOf("sam")]);

    // Others, guests and signed-out visitors can do none of it, on Alex's or in their own name for Alex.
    for (const other of [member("sam"), guest("alex"), nobody()]) {
      await assertFails(getDoc(doc(other, path("alex"))));
      await assertFails(getDocs(collection(other, "users/alex/dismissed")));
      await assertFails(setDoc(doc(other, path("alex", tokenOf("other"))), { dismissedAt: serverTimestamp() }));
      await assertFails(deleteDoc(doc(other, path("alex"))));
    }

    // Extra keys, a made-up time and a missing key are refused, and so is an id that isn't a pick's
    // token (20 letters and digits: never a send's code).
    await assertFails(setDoc(doc(alex, path("alex", tokenOf("b"))), { dismissedAt: serverTimestamp(), extra: 1 }));
    await assertFails(setDoc(doc(alex, path("alex", tokenOf("c"))), { dismissedAt: Timestamp.fromMillis(1000) }));
    await assertFails(setDoc(doc(alex, path("alex", tokenOf("d"))), {}));
    for (const id of [`${CODE}_sam`, "x".repeat(21), "x".repeat(19), "x".repeat(80)]) {
      await assertFails(setDoc(doc(alex, path("alex", id)), { dismissedAt: serverTimestamp() }));
    }
    await assertSucceeds(setDoc(doc(alex, path("alex", "x".repeat(20))), { dismissedAt: serverTimestamp() }));

    // A collection deleted, made again and deleted again (I1): the delete writes it again, in the same shape only, as only its owner.
    await assertSucceeds(setDoc(doc(alex, path("alex")), { dismissedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(alex, path("alex")), { dismissedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alex, path("alex")), { dismissedAt: Timestamp.fromMillis(1000) }));
    await assertFails(setDoc(doc(alex, path("alex")), { dismissedAt: serverTimestamp(), extra: 1 }));
    await assertFails(setDoc(doc(alex, path("alex")), {}));
    for (const other of [member("sam"), guest("alex"), nobody()]) {
      await assertFails(setDoc(doc(other, path("alex")), { dismissedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(other, path("alex")), { dismissedAt: serverTimestamp() }));
    }

    await assertSucceeds(deleteDoc(doc(alex, path("alex"))));
  });
});

