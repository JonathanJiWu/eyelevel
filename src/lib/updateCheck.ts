/**
 * Finding a newer release of the Android app (see src/lib/appVersion.ts).
 * The website is always the latest version, so only the Android app asks.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { apiGet } from "./api";
import { isNewer, parseVersion, UPDATE_CHECK_EVERY_MS, updatesOffered, type LatestRelease } from "./appVersion";

const CHECKED_KEY = "eyelevel.updateCheck";
const OFFERED_KEY = "eyelevel.updateOffered";

/** Whether this app offers updates: the Android app installed from GitHub, not a store's version. */
export const offersUpdates = updatesOffered(Platform.OS, process.env.EXPO_PUBLIC_DISTRIBUTION);

/** This app's version as built (app.json), e.g. "1.2.2". */
export const appVersion = (): string | null => parseVersion(Constants.expoConfig?.version);

async function read<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/**
 * A release newer than this app, or null. Asks the website at most once a
 * day (the answer is kept on the device), or now with `force`.
 */
export async function findUpdate({ force = false, now = Date.now() }: { force?: boolean; now?: number } = {}): Promise<LatestRelease | null> {
  if (!offersUpdates) return null;
  const checked = await read<{ at: number; latest: LatestRelease | null }>(CHECKED_KEY);
  let latest = checked?.latest ?? null;
  if (force || !checked || now - checked.at >= UPDATE_CHECK_EVERY_MS) {
    const answer = await apiGet<Partial<LatestRelease>>("/api/app-version", {}, { cacheIf: () => false });
    const version = parseVersion(answer.version);
    latest = version && typeof answer.url === "string" ? { version, url: answer.url, apk: typeof answer.apk === "string" ? answer.apk : null } : null;
    AsyncStorage.setItem(CHECKED_KEY, JSON.stringify({ at: now, latest })).catch(() => undefined);
  }
  return isNewer(latest, appVersion()) ? latest : null;
}

/**
 * Whether to mention this update now: once a day at most, so the notice
 * doesn't come back every time the app opens. Remembers that it did.
 */
export async function shouldOffer(update: LatestRelease, now = Date.now()): Promise<boolean> {
  const offered = await read<{ version: string; at: number }>(OFFERED_KEY);
  if (offered?.version === update.version && now - offered.at < UPDATE_CHECK_EVERY_MS) return false;
  AsyncStorage.setItem(OFFERED_KEY, JSON.stringify({ version: update.version, at: now })).catch(() => undefined);
  return true;
}
