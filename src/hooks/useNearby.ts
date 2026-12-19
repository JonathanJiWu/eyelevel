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
  /** The cells your beacons are in, and any being put there now (taken away too if you stop meanwhile). */
  cells: string[];
  placing: string[];
  unwatch: (() => void) | null;
  timer: ReturnType<typeof setInterval> | null;
  deadline: ReturnType<typeof setTimeout> | null;
}

/** Placing the first beacons gives up after this long (offline, say). */
const FIRST_PLACE_MS = 20_000;

class NoConnection extends Error {
  constructor() {
    super("Couldn't reach eyelevel. Check your connection, then try again.");
    this.name = "NoConnection";
  }
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new NoConnection()), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function problemMessage(error: unknown) {
  if (error instanceof LocationError) return { message: error.message, problem: error.problem };
  if (error instanceof NoConnection) return { message: error.message };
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
    if (current.deadline) clearTimeout(current.deadline);
    const placed = [...new Set([...current.cells, ...current.placing])];
    if (uid && placed.length) {
      void removeBeacons(getFirebase().db, uid, placed)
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
    const live = () => runs.current === id;
    // Five minutes from the tap, whatever happens meanwhile.
    const deadline = setTimeout(() => {
      if (live()) stop(true);
    }, NEARBY_MAX_MS);
    const current: Session = { id, cells: [], placing: [], unwatch: null, timer: null, deadline };
    session.current = current;
    setPeople([]);
    setStatus({ step: "locating" });

    /** Beacons in these cells (none in the ones before), and the cell you're in watched afresh. */
    const place = async (cells: string[], before: string[], first: boolean) => {
      current.placing = cells;
      const placing = placeBeacons(db, uid, cells, before);
      await (first ? withTimeout(placing, FIRST_PLACE_MS) : placing);
      current.placing = [];
      if (!live()) return false;
      current.cells = cells;
      void storeCells(cells);
      // What a watch asks for is fixed when it starts: start afresh each time.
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
      return true;
    };

    try {
      const position = await currentPosition();
      if (!live()) return;
      const cells = geohashNeighborhood(position.latitude, position.longitude);
      if (!(await place(cells, await storedCells(), true))) return;
      setStatus({ step: "looking", cell: cells[0], accuracy: position.accuracy });
    } catch (error) {
      if (live()) fail(error);
      return;
    }

    // Every minute: where you are now. If the phone can't say this time (a
    // weak signal indoors), stay where you were; a dropped connection is
    // tried again next minute. Only being refused ends the look.
    current.timer = setInterval(() => {
      if (!live()) return;
      void (async () => {
        try {
          const position = await currentPosition().catch((error: unknown) => {
            if (error instanceof LocationError && (error.problem === "timeout" || error.problem === "unavailable")) return null;
            throw error;
          });
          if (!live()) return;
          const cells = position ? geohashNeighborhood(position.latitude, position.longitude) : current.cells;
          if (await place(cells, current.cells, false)) {
            setStatus((now) => (now.step === "looking" ? { ...now, cell: cells[0], accuracy: position?.accuracy ?? now.accuracy } : now));
          }
        } catch (error) {
          if (live() && (error instanceof LocationError || errorCode(error) === "permission-denied")) fail(error);
        }
      })();
    }, NEARBY_REFRESH_MS);
  }, [uid, end, stop, fail]);

  // Leaving (or signing out) stops looking.
  useEffect(() => () => end(), [end]);

  const stopLooking = useCallback(() => stop(false), [stop]);
  return { status, people, start, stop: stopLooking };
}
