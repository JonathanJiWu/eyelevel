/**
 * People nearby against the Firestore emulator with the real rules: the
 * data layer (src/data/nearby.ts) for two people looking near each other,
 * and allow/deny checks for everything else: someone far away, a beacon gone
 * quiet, other people's beacons, extra fields, guests.
 *
 * Needs the Firestore emulator: run with `npm run test:rules`.
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, getDoc, getDocs, query, serverTimestamp, setDoc, setLogLevel, Timestamp, where, type Firestore } from "firebase/firestore";
import { beaconRef, beaconsIn, placeBeacons, removeBeacons, watchNearby, type NearbyPerson } from "@/src/data/nearby";
import { encodeGeohash, geohashNeighborhood } from "@/src/lib/geohash";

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
const guest = (uid: string) => testEnv.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } }).firestore() as unknown as Firestore;
const nobody = () => testEnv.unauthenticatedContext().firestore() as unknown as Firestore;

// Two people across a street from each other in Boston, and one in Cambridge, 3 km away.
const ANA = geohashNeighborhood(42.33985, -71.08925);
const BEN = geohashNeighborhood(42.33992, -71.08890);
const CARA = geohashNeighborhood(42.3736, -71.1097);

const beacon = (uid: string, center: string, extra: Record<string, unknown> = {}) => ({ uid, center, updatedAt: serverTimestamp(), ...extra });
/** A time from the phone's clock, a minute behind, so never the request's time (Timestamp.now() can be, when the emulator handles the write within the same millisecond). */
const phoneTime = () => Timestamp.fromMillis(Date.now() - 60_000);
const minutesAgo = (minutes: number) => Timestamp.fromMillis(Date.now() - minutes * 60_000);
/** As the app asks: only beacons refreshed in the last few minutes. */
const recentIn = (db: Firestore, cell: string, minutes = 10) => query(beaconsIn(db, cell), where("updatedAt", ">", minutesAgo(minutes)));

/** The people someone looking in `cell` sees, once the server has answered. */
function seenFrom(db: Firestore, cell: string, uid: string): Promise<NearbyPerson[]> {
  return new Promise((done, fail) => {
    const stop = watchNearby(
      db,
      cell,
      uid,
      (people, settled) => {
        if (!settled) return;
        stop();
        done(people);
      },
      fail,
    );
  });
}

describe("people nearby", () => {
  it("two people looking near each other see each other, and stop seeing each other when one stops", async () => {
    expect(ANA[0]).toBe(encodeGeohash(42.33985, -71.08925));
    const ana = member("ana");
    const ben = member("ben");
    await placeBeacons(ana, "ana", ANA);
    await placeBeacons(ben, "ben", BEN);
    expect(await seenFrom(ana, ANA[0], "ana")).toEqual([{ uid: "ben", cell: BEN[0] }]);
    expect(await seenFrom(ben, BEN[0], "ben")).toEqual([{ uid: "ana", cell: ANA[0] }]);

    await removeBeacons(ben, "ben", BEN);
    expect(await seenFrom(ana, ANA[0], "ana")).toEqual([]);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const left = await getDocs(beaconsIn(ctx.firestore() as unknown as Firestore, BEN[0]));
      expect(left.docs.map((d) => d.id)).not.toContain("ben");
    });
  });

  it("moving takes your beacon out of the cells you left", async () => {
    const ana = member("ana");
    await placeBeacons(ana, "ana", ANA);
    await placeBeacons(ana, "ana", CARA, ANA);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      for (const cell of ANA.filter((c) => !CARA.includes(c))) expect((await getDoc(beaconRef(db, cell, "ana"))).exists()).toBe(false);
      for (const cell of CARA) expect((await getDoc(beaconRef(db, cell, "ana"))).exists()).toBe(true);
    });
  });

  it("someone not looking there, or not looking any more, can't see who is", async () => {
    await placeBeacons(member("ana"), "ana", ANA);
    const cara = member("cara");
    // Not looking at all, then looking 3 km away.
    await assertFails(getDocs(recentIn(cara, ANA[0])));
    await assertFails(getDoc(beaconRef(cara, ANA[0], "ana")));
    await placeBeacons(cara, "cara", CARA);
    await assertFails(getDocs(recentIn(cara, ANA[0])));
    await assertSucceeds(getDocs(recentIn(cara, CARA[0])));

    // A beacon nobody refreshed for over two minutes doesn't let you look.
    const ben = member("ben");
    await placeBeacons(ben, "ben", BEN);
    await assertSucceeds(getDocs(recentIn(ben, BEN[0])));
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(beaconRef(ctx.firestore() as unknown as Firestore, BEN[0], "ben"), { uid: "ben", center: BEN[0], updatedAt: minutesAgo(3) });
    });
    await assertFails(getDocs(recentIn(ben, BEN[0])));

    // Guests and visitors never can.
    await assertFails(getDocs(recentIn(guest("gus"), ANA[0])));
    await assertFails(getDocs(recentIn(nobody(), ANA[0])));
  });

  it("beacons left behind can't be read after 15 minutes, even by someone looking right there", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      await setDoc(beaconRef(db, ANA[0], "gone"), { uid: "gone", center: ANA[0], updatedAt: minutesAgo(20) });
      await setDoc(beaconRef(db, ANA[0], "quiet"), { uid: "quiet", center: ANA[0], updatedAt: minutesAgo(5) });
    });
    const ana = member("ana");
    await placeBeacons(ana, "ana", ANA);
    // Asking for everything, or for anything older than 15 minutes, is refused.
    await assertFails(getDocs(beaconsIn(ana, ANA[0])));
    await assertFails(getDocs(recentIn(ana, ANA[0], 30)));
    await assertFails(getDoc(beaconRef(ana, ANA[0], "gone")));
    // The app's question gets the recent ones; it shows only those under two minutes old.
    const recent = await getDocs(recentIn(ana, ANA[0]));
    expect(recent.docs.map((d) => d.id).sort()).toEqual(["ana", "quiet"]);
    expect(await seenFrom(ana, ANA[0], "ana")).toEqual([]);
  });

  it("beacons are your own, and say only who and which cell", async () => {
    const ana = member("ana");
    const cell = ANA[0];
    await assertSucceeds(setDoc(beaconRef(ana, cell, "ana"), beacon("ana", cell)));
    // Not someone else's, or in someone else's name.
    await assertFails(setDoc(beaconRef(ana, cell, "ben"), beacon("ben", cell)));
    await assertFails(setDoc(beaconRef(ana, cell, "ana"), beacon("ben", cell)));
    // Nothing more precise than the cell.
    await assertFails(setDoc(beaconRef(ana, cell, "ana"), beacon("ana", cell, { latitude: 42.33985, longitude: -71.08925 })));
    await assertFails(setDoc(beaconRef(ana, cell, "ana"), beacon("ana", "drt2zp2q")));
    await assertFails(setDoc(beaconRef(ana, "drt2zpa", "ana"), beacon("ana", cell)));
    // The server's time, not the phone's.
    await assertFails(setDoc(beaconRef(ana, cell, "ana"), beacon("ana", cell, { updatedAt: phoneTime() })));
    await assertFails(setDoc(beaconRef(ana, cell, "ana"), beacon("ana", cell, { expiresAt: Timestamp.fromMillis(Date.now() + 60_000) })));
    // Guests can't look.
    await assertFails(setDoc(beaconRef(guest("gus"), cell, "gus"), beacon("gus", cell)));

    // Only you can take yours away.
    await placeBeacons(member("ben"), "ben", BEN);
    await assertFails(deleteDoc(beaconRef(ana, BEN[0], "ben")));
    await assertSucceeds(deleteDoc(beaconRef(ana, cell, "ana")));
  });
});
