/**
 * People nearby (Friends → Add friends in person): while you look, there's a
 * beacon of yours in each of the nine map cells round you (about 150 m each;
 * src/lib/geohash.ts), at nearby/{cell}/beacons/{uid}. You read the beacons
 * in your own cell, which the rules allow only while your own beacon is in it
 * too, so two people see each other only when both are looking, near each
 * other. A beacon says who, which cell they're in (nothing finer) and when
 * the server last heard from them. It's ignored two minutes after that, can't
 * be read at all after 15, is deleted when you stop looking, and anything
 * left (a closed tab) goes in the nightly clean-up (scripts/cleanup-rounds.js).
 */
import { collection, doc, onSnapshot, query, serverTimestamp, Timestamp, where, writeBatch } from "@/src/lib/firestore";
import type { DocumentData, Firestore, Unsubscribe } from "firebase/firestore";
import { isNearbyCell } from "@/src/lib/geohash";

/** A beacon nobody has refreshed for this long is ignored. */
export const NEARBY_TTL_MS = 2 * 60_000;
/** How often your beacons are refreshed (and your position checked) while you look. */
export const NEARBY_REFRESH_MS = 60_000;
/**
 * How far back a watch asks for beacons. The rules allow 15 minutes, so this
 * works with a phone clock up to 5 minutes slow or 8 fast (beacons more than
 * two minutes old are ignored anyway).
 */
const NEARBY_ASK_MS = 10 * 60_000;

export const beaconRef = (db: Firestore, cell: string, uid: string) => doc(db, "nearby", cell, "beacons", uid);

/** Where this device keeps the cells its beacons are in, until they're taken away. */
export const NEARBY_CELLS_KEY = "eyelevel.nearby.cells";

/** The cells kept on the device (at most nine), from storage. */
export function parseStoredCells(raw: string | null): string[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(value) ? value.filter(isNearbyCell).slice(0, 9) : [];
  } catch {
    return [];
  }
}
export const beaconsIn = (db: Firestore, cell: string) => collection(db, "nearby", cell, "beacons");

/** Someone looking near you. */
export interface NearbyPerson {
  uid: string;
  /** The cell they're in: yours means very close. */
  cell: string;
}

/**
 * Puts your beacon in each of these cells (the one you're in first), and
 * takes it out of any you were in before and aren't now.
 */
export async function placeBeacons(db: Firestore, uid: string, cells: string[], previous: string[] = []): Promise<void> {
  const [center] = cells;
  if (!center || !cells.every(isNearbyCell)) throw new Error("placeBeacons needs map cells, the one you're in first");
  const batch = writeBatch(db);
  for (const cell of cells) batch.set(beaconRef(db, cell, uid), { uid, center, updatedAt: serverTimestamp() });
  for (const cell of previous) if (!cells.includes(cell) && isNearbyCell(cell)) batch.delete(beaconRef(db, cell, uid));
  await batch.commit();
}

/** Takes your beacons out of these cells. */
export async function removeBeacons(db: Firestore, uid: string, cells: string[]): Promise<void> {
  const valid = cells.filter(isNearbyCell);
  if (!valid.length) return;
  const batch = writeBatch(db);
  for (const cell of valid) batch.delete(beaconRef(db, cell, uid));
  await batch.commit();
}

const millis = (data: DocumentData) => (data.updatedAt instanceof Timestamp ? data.updatedAt.toMillis() : null);

/**
 * The people looking near you: the beacons in your cell, less your own and
 * any nobody has refreshed for two minutes (by the server's clock: yours
 * against theirs, so a phone's wrong clock doesn't matter). Your own beacon
 * must be in the cell first. `settled` is false while it's what this device
 * already knew, before the server has answered. Watch afresh every few
 * minutes: what it asks for is fixed when it starts.
 */
export function watchNearby(
  db: Firestore,
  cell: string,
  uid: string,
  onPeople: (people: NearbyPerson[], settled: boolean) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(beaconsIn(db, cell), where("updatedAt", ">", Timestamp.fromMillis(Date.now() - NEARBY_ASK_MS))),
    { includeMetadataChanges: true },
    (snapshot) => {
      const beacons = snapshot.docs.map((d) => ({ id: d.id, data: d.data({ serverTimestamps: "estimate" }) }));
      const mine = beacons.find((b) => b.id === uid);
      const now = (mine && millis(mine.data)) ?? Date.now();
      const people: NearbyPerson[] = [];
      for (const { id, data } of beacons) {
        const at = millis(data);
        if (id === uid || at === null || now - at > NEARBY_TTL_MS || !isNearbyCell(data.center)) continue;
        people.push({ uid: id, cell: data.center });
      }
      onPeople(people, !snapshot.metadata.fromCache);
    },
    onError,
  );
}
