/**
 * The nightly cleanup (scripts/cleanup-rounds.js) against the Firestore
 * emulator: closed rounds go, with everyone's swipes; open rounds stay.
 * People nearby beacons left behind go too; ones still being refreshed stay.
 * So do reports handled more than 90 days ago; recent and open ones stay.
 * Sent lists: expired picks go, then closed sends with none left.
 *
 * Needs the Firestore emulator: run with `npm run test:rules`.
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setLogLevel, Timestamp, writeBatch, type Firestore } from "firebase/firestore";

type Options = { baseUrl: string; project: string; token: string; dryRun?: boolean; log?: (line: string) => void };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { cleanupRounds, cleanupBeacons, cleanupReports, cleanupSends } = require("../../scripts/cleanup-rounds.js") as {
  cleanupRounds: (options: Options) => Promise<{ rounds: number; swipes: number }>;
  cleanupBeacons: (options: Options) => Promise<number>;
  cleanupReports: (options: Options & { now?: Date }) => Promise<number>;
  cleanupSends: (options: Options & { now?: Date }) => Promise<{ sends: number; picks: number }>;
};

jest.setTimeout(60_000);
setLogLevel("error");

const PROJECT = "demo-eyelevel-cleanup";
let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
afterAll(async () => testEnv?.cleanup());
beforeEach(async () => testEnv.clearFirestore());

const HOUR = 3600 * 1000;
const run = (options: { dryRun?: boolean } = {}) =>
  cleanupRounds({ baseUrl: "http://127.0.0.1:8080", project: PROJECT, token: "owner", log: () => undefined, ...options });

/** Rounds by code, each closing `hoursLeft` from now (negative: closed), with these people in it. */
async function seed(rounds: { code: string; hoursLeft: number; people: string[] }[]) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    let batch = writeBatch(db);
    let writes = 0;
    for (const round of rounds) {
      const expiresAt = Timestamp.fromMillis(Date.now() + round.hoursLeft * HOUR);
      batch.set(doc(db, `swipes/${round.code}`), { createdBy: round.people[0] ?? "host", hostName: "Ana", films: [], filmIds: [], expiresAt });
      for (const person of round.people) batch.set(doc(db, `swipes/${round.code}/swipers/${person}`), { name: person, likes: [1], passes: [], expiresAt });
      writes += 1 + round.people.length;
      if (writes > 400) {
        await batch.commit();
        batch = writeBatch(db);
        writes = 0;
      }
    }
    await batch.commit();
  });
}

async function exists(path: string) {
  let found = false;
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    found = (await getDoc(doc(ctx.firestore() as unknown as Firestore, path))).exists();
  });
  return found;
}

async function count(path: string) {
  let n = 0;
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    n = (await getDocs(collection(ctx.firestore() as unknown as Firestore, path))).size;
  });
  return n;
}

describe("the nightly cleanup", () => {
  it("deletes closed rounds with everyone's swipes, and leaves open ones alone", async () => {
    await seed([
      { code: "CLOSED", hoursLeft: -2, people: ["ana", "ben"] },
      { code: "EMPTYA", hoursLeft: -30, people: [] },
      { code: "OPENNN", hoursLeft: 5, people: ["cy"] },
    ]);
    expect(await run()).toEqual({ rounds: 2, swipes: 2 });
    expect(await exists("swipes/CLOSED")).toBe(false);
    expect(await exists("swipes/CLOSED/swipers/ana")).toBe(false);
    expect(await exists("swipes/CLOSED/swipers/ben")).toBe(false);
    expect(await exists("swipes/EMPTYA")).toBe(false);
    expect(await exists("swipes/OPENNN")).toBe(true);
    expect(await exists("swipes/OPENNN/swipers/cy")).toBe(true);
    // Nothing left to do the next night.
    expect(await run()).toEqual({ rounds: 0, swipes: 0 });
  });

  it("only says what it would delete on a dry run", async () => {
    await seed([{ code: "CLOSED", hoursLeft: -1, people: ["ana"] }]);
    const lines: string[] = [];
    expect(await cleanupRounds({ baseUrl: "http://127.0.0.1:8080", project: PROJECT, token: "owner", dryRun: true, log: (line) => lines.push(line) })).toEqual({
      rounds: 1,
      swipes: 1,
    });
    expect(lines).toEqual(["Would delete round CLOSED and 1 person's swipes"]);
    expect(await exists("swipes/CLOSED")).toBe(true);
    expect(await exists("swipes/CLOSED/swipers/ana")).toBe(true);
  });

  it("gets through more closed rounds than fit in one page", async () => {
    const closed = Array.from({ length: 130 }, (_, i) => ({ code: `C${String(i).padStart(5, "0")}`, hoursLeft: -1 - i / 100, people: i % 10 === 0 ? ["ana"] : [] }));
    await seed([...closed, { code: "OPENNN", hoursLeft: 20, people: ["cy"] }]);
    expect(await run()).toEqual({ rounds: 130, swipes: 13 });
    expect(await count("swipes")).toBe(1);
    expect(await exists("swipes/OPENNN/swipers/cy")).toBe(true);
  });

  it("deletes People nearby beacons left behind, and leaves ones still being refreshed alone", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      const batch = writeBatch(db);
      const beacon = (uid: string, minutesAgo: number) => ({ uid, center: "drt2y7d", updatedAt: Timestamp.fromMillis(Date.now() - minutesAgo * 60_000) });
      for (const cell of ["drt2y7d", "drt2y7e", "drt2y76"]) batch.set(doc(db, `nearby/${cell}/beacons/ana`), beacon("ana", 30));
      batch.set(doc(db, "nearby/drt2y7d/beacons/ben"), beacon("ben", 1));
      await batch.commit();
    });
    const lines: string[] = [];
    const options = { baseUrl: "http://127.0.0.1:8080", project: PROJECT, token: "owner", log: (line: string) => lines.push(line) };
    expect(await cleanupBeacons({ ...options, dryRun: true })).toBe(3);
    expect(await exists("nearby/drt2y7e/beacons/ana")).toBe(true);
    expect(await cleanupBeacons(options)).toBe(3);
    expect(lines).toEqual(["Would delete 3 People nearby beacons left behind", "Deleted 3 People nearby beacons left behind"]);
    expect(await exists("nearby/drt2y7d/beacons/ana")).toBe(false);
    expect(await exists("nearby/drt2y7e/beacons/ana")).toBe(false);
    expect(await exists("nearby/drt2y76/beacons/ana")).toBe(false);
    expect(await exists("nearby/drt2y7d/beacons/ben")).toBe(true);
    // Rounds aren't touched by it, nor beacons by the rounds' cleanup.
    expect(await run()).toEqual({ rounds: 0, swipes: 0 });
    expect(await exists("nearby/drt2y7d/beacons/ben")).toBe(true);
  });

  it("deletes reports handled more than 90 days ago, and keeps recent and open ones", async () => {
    const DAY = 24 * HOUR;
    const now = new Date();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      const batch = writeBatch(db);
      const report = { kind: "comment", reason: "spam", reporter: "ben", subject: "ana", createdAt: Timestamp.fromMillis(now.getTime() - 365 * DAY) };
      const handled = (daysAgo: number) => ({ ...report, status: "handled", handledBy: "ed", handledAt: Timestamp.fromMillis(now.getTime() - daysAgo * DAY) });
      batch.set(doc(db, "reports/old"), handled(91));
      batch.set(doc(db, "reports/recent"), handled(89));
      batch.set(doc(db, "reports/open"), { ...report, status: "open" });
      await batch.commit();
    });
    const lines: string[] = [];
    const options = { baseUrl: "http://127.0.0.1:8080", project: PROJECT, token: "owner", now, log: (line: string) => lines.push(line) };
    expect(await cleanupReports({ ...options, dryRun: true })).toBe(1);
    expect(await exists("reports/old")).toBe(true);
    expect(await cleanupReports(options)).toBe(1);
    expect(lines).toEqual(["Would delete 1 report handled over 90 days ago", "Deleted 1 report handled over 90 days ago"]);
    expect(await exists("reports/old")).toBe(false);
    expect(await exists("reports/recent")).toBe(true);
    expect(await exists("reports/open")).toBe(true);
  });

  it("deletes expired picks (unfinished, and finished 90 days on) and closed sends with none left, and keeps open sends and closed ones with a live pick", async () => {
    const DAY = 24 * HOUR;
    const at = (days: number) => Timestamp.fromMillis(Date.now() + days * DAY);
    const send = (expiresInDays: number, extra: Record<string, unknown> = {}) => ({ createdBy: "alex", senderName: "Alex", title: "T", note: "", films: [], filmIds: [], filmCount: 0, expiresAt: at(expiresInDays), stoppedAt: null, pickerCount: 0, ...extra });
    const pick = (uid: string, expiresInDays: number, done: boolean) => ({ uid, sendOwner: "alex", sendCode: "x", name: uid, kept: [], skipped: [], done, expiresAt: at(expiresInDays) });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      const batch = writeBatch(db);
      // Past its 30 days, two picks expired (one unfinished, one finished and kept 90 days), and a removed person: all go.
      batch.set(doc(db, "sends/EXPIREDAAA"), send(-1));
      batch.set(doc(db, "sends/EXPIREDAAA/pickers/ana"), pick("ana", -2, false));
      batch.set(doc(db, "sends/EXPIREDAAA/pickers/ben"), pick("ben", -1, true));
      batch.set(doc(db, "sends/EXPIREDAAA/removed/zed"), { sendOwner: "alex", removedAt: at(-40) });
      // Stopped, no pickers: goes.
      batch.set(doc(db, "sends/STOPPEDAAA"), send(20, { stoppedAt: at(-3) }));
      // Closed, but one person finished 10 days ago (kept 80 more): the send and that pick stay, the expired one goes.
      batch.set(doc(db, "sends/LIVEPICKAA"), send(-5));
      batch.set(doc(db, "sends/LIVEPICKAA/pickers/cy"), pick("cy", 80, true));
      batch.set(doc(db, "sends/LIVEPICKAA/pickers/di"), pick("di", -1, false));
      batch.set(doc(db, "sends/LIVEPICKAA/removed/zed"), { sendOwner: "alex", removedAt: at(-40) });
      // Open, with an expired pick (it goes) and an open one with no pickers: stay.
      batch.set(doc(db, "sends/OPENSENDAA"), send(20));
      batch.set(doc(db, "sends/OPENSENDAA/pickers/ed"), pick("ed", -1, false));
      batch.set(doc(db, "sends/OPENSENDBB"), send(20));
      batch.set(doc(db, "sends/OPENSENDBB/pickers/flo"), pick("flo", 10, false));
      await batch.commit();
    });
    const lines: string[] = [];
    const options = { baseUrl: "http://127.0.0.1:8080", project: PROJECT, token: "owner", log: (line: string) => lines.push(line) };
    expect(await cleanupSends({ ...options, dryRun: true })).toEqual({ sends: 2, picks: 4 });
    expect(await exists("sends/EXPIREDAAA/pickers/ana")).toBe(true);
    expect(await cleanupSends(options)).toEqual({ sends: 2, picks: 4 });
    expect(lines).toEqual(["Would delete 4 expired picks", "Would delete 2 closed sends", "Deleted 4 expired picks", "Deleted 2 closed sends"]);
    for (const path of ["sends/EXPIREDAAA", "sends/EXPIREDAAA/pickers/ana", "sends/EXPIREDAAA/pickers/ben", "sends/EXPIREDAAA/removed/zed", "sends/STOPPEDAAA", "sends/LIVEPICKAA/pickers/di", "sends/OPENSENDAA/pickers/ed"]) {
      expect(await exists(path)).toBe(false);
    }
    for (const path of ["sends/LIVEPICKAA", "sends/LIVEPICKAA/pickers/cy", "sends/LIVEPICKAA/removed/zed", "sends/OPENSENDAA", "sends/OPENSENDBB", "sends/OPENSENDBB/pickers/flo"]) {
      expect(await exists(path)).toBe(true);
    }
    // Nothing left to do the next night.
    expect(await cleanupSends(options)).toEqual({ sends: 0, picks: 0 });
  });

  it("fails loudly without access", async () => {
    // Google answers a token it can't use with 401 or 403; the emulator, 400.
    await expect(cleanupRounds({ baseUrl: "http://127.0.0.1:8080", project: PROJECT, token: "not-a-token", log: () => undefined })).rejects.toThrow(
      /documents:runQuery: HTTP (400|401|403)/,
    );
  });
});
