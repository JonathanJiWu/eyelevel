/**
 * What Discover's cards remember on this device: the films you discarded (so
 * they don't come back), and the films you swiped right on before signing in
 * (saved to your watchlist once you do), and whether you have swiped at all
 * (the line explaining the cards goes after the first swipe).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { MovieSnapshot } from "@/src/data/types";

const DISCARDED_KEY = "eyelevel.explore.discarded";
const PENDING_KEY = "eyelevel.explore.pending";
const SWIPED_KEY = "eyelevel.explore.swiped";
/** The most discarded films remembered; the oldest are forgotten first. */
export const MAX_DISCARDED = 2000;
/** The most films kept for after sign-in. */
export const MAX_PENDING = 200;

async function readList<T>(key: string, valid: (item: unknown) => item is T): Promise<T[]> {
  try {
    const raw = await AsyncStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(valid) : [];
  } catch {
    return [];
  }
}

async function writeList(key: string, items: unknown[]): Promise<void> {
  try {
    if (items.length) await AsyncStorage.setItem(key, JSON.stringify(items));
    else await AsyncStorage.removeItem(key);
  } catch {
    // Storage full or unavailable (a private window): the cards still work, they just don't remember.
  }
}

const isFilmId = (item: unknown): item is number => typeof item === "number" && Number.isInteger(item) && item > 0;
const isSnapshot = (item: unknown): item is MovieSnapshot =>
  !!item && typeof item === "object" && isFilmId((item as MovieSnapshot).movieId) && typeof (item as MovieSnapshot).title === "string";

export const loadDiscarded = () => readList(DISCARDED_KEY, isFilmId);
/** Keeps the latest `MAX_DISCARDED` (the list is oldest first). */
export const saveDiscarded = (ids: number[]) => writeList(DISCARDED_KEY, ids.slice(-MAX_DISCARDED));

export const loadPending = () => readList(PENDING_KEY, isSnapshot);
export const savePending = (movies: MovieSnapshot[]) => writeList(PENDING_KEY, movies.slice(-MAX_PENDING));

/** Whether a film has ever been swiped on this device. */
export async function loadHasSwiped(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(SWIPED_KEY)) === "1";
  } catch {
    return false;
  }
}

export async function saveHasSwiped(): Promise<void> {
  try {
    await AsyncStorage.setItem(SWIPED_KEY, "1");
  } catch {
    // Unavailable (a private window): the line comes back next visit.
  }
}
