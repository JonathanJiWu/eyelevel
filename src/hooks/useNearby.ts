/**
 * Looking for people nearby (src/data/nearby.ts): finds where you are, puts
 * your beacons in the cells round you, watches your cell for others, and
 * every minute checks where you are and refreshes the beacons. Stopping (or
 * five minutes on) takes your beacons away again. Where they were is kept on
 * this device until then, so beacons left by a visit that ended without
 * stopping (a closed tab) are taken away the next time you look.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import { NEARBY_REFRESH_MS, placeBeacons, removeBeacons, watchNearby, type NearbyPerson } from "@/src/data/nearby";
import { errorCode, friendlyError } from "@/src/lib/errors";
import { getFirebase } from "@/src/lib/firebase";
import { geohashNeighborhood, isNearbyCell } from "@/src/lib/geohash";
import { currentPosition, LocationError, type LocationProblem } from "@/src/lib/location";

/** Looking stops by itself after this long. */
export const NEARBY_MAX_MS = 5 * 60_000;

const STORED_CELLS = "eyelevel.nearby.cells";

export type NearbyStatus =
  | { step: "idle"; timedOut?: boolean }
  | { step: "locating" }
  | { step: "looking"; cell: string; accuracy: number }
  | { step: "failed"; message: string; problem?: LocationProblem };

async function storedCells(): Promise<string[]> {
  try {
    const value: unknown = JSON.parse((await AsyncStorage.getItem(STORED_CELLS)) ?? "[]");
    return Array.isArray(value) ? value.filter(isNearbyCell).slice(0, 9) : [];
  } catch {
    return [];
  }
}

const storeCells = (cells: string[]) =>
  (cells.length ? AsyncStorage.setItem(STORED_CELLS, JSON.stringify(cells)) : AsyncStorage.removeItem(STORED_CELLS)).catch(() => undefined);

interface Session {
  id: number;
  cells: string[];
  unwatch: (() => void) | null;
  timer: ReturnType<typeof setInterval> | null;
  deadline: number;
}

function problemMessage(error: unknown) {
  if (error instanceof LocationError) return { message: error.message, problem: error.problem };
  if (errorCode(error) === "permission-denied") return { message: "People nearby isn't available yet. Please try again later." };
  return { message: friendlyError(error, "Looking for people nearby didn't work. Please try again.") };
}

export function useNearby(uid: string | null) {
  const [status, setStatus] = useState<NearbyStatus>({ step: "idle" });
  const [people, setPeople] = useState<NearbyPerson[]>([]);
  const session = useRef<Session | null>(null);
  const runs = useRef(0);

  /** Ends the current look: stops watching and refreshing, and takes the beacons away. */
  const end = useCallback(() => {
    const current = session.current;
    session.current = null;
    runs.current += 1;
    if (!current) return;
    current.unwatch?.();
    if (current.timer) clearInterval(current.timer);
    if (uid && current.cells.length) {
      void removeBeacons(getFirebase().db, uid, current.cells)
        .then(() => storeCells([]))
        .catch(() => undefined);
    }
  }, [uid]);

  const stop = useCallback(
    (timedOut = false) => {
      end();
      setPeople([]);
      setStatus({ step: "idle", timedOut });
    },
    [end],
  );

  const fail = useCallback(
    (error: unknown) => {
      end();
      setPeople([]);
      setStatus({ step: "failed", ...problemMessage(error) });
    },
    [end],
  );

  const start = useCallback(async () => {
    if (!uid) return;
    end();
    const id = runs.current;
    const db = getFirebase().db;
    const current: Session = { id, cells: [], unwatch: null, timer: null, deadline: Date.now() + NEARBY_MAX_MS };
    session.current = current;
    setPeople([]);
    setStatus({ step: "locating" });
    const live = () => runs.current === id;

    /** Where you are now: beacons there (none where you were), and your cell watched. */
    const refresh = async () => {
      const position = await currentPosition();
      if (!live()) return null;
      const cells = geohashNeighborhood(position.latitude, position.longitude);
      const before = current.cells.length ? current.cells : await storedCells();
      await placeBeacons(db, uid, cells, before);
      if (!live()) {
        // Stopped while they were being placed.
        await removeBeacons(db, uid, cells).catch(() => undefined);
        return null;
      }
      current.cells = cells;
      void storeCells(cells);
      if (!current.unwatch || cells[0] !== before[0]) {
        current.unwatch?.();
        current.unwatch = watchNearby(
          db,
          cells[0],
          uid,
          (found) => {
            if (live()) setPeople(found);
          },
          (error) => {
            if (live()) fail(error);
          },
        );
      }
      setStatus({ step: "looking", cell: cells[0], accuracy: position.accuracy });
      return cells;
    };

    try {
      if (!(await refresh())) return;
      current.timer = setInterval(() => {
        if (!live()) return;
        if (Date.now() >= current.deadline) stop(true);
        else
          refresh().catch((error) => {
            if (live()) fail(error);
          });
      }, NEARBY_REFRESH_MS);
    } catch (error) {
      if (live()) fail(error);
    }
  }, [uid, end, stop, fail]);

  // Leaving (or signing out) stops looking.
  useEffect(() => () => end(), [end]);

  const stopLooking = useCallback(() => stop(false), [stop]);
  return { status, people, start, stop: stopLooking };
}
