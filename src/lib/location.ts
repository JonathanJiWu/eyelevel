/**
 * Where you are, for People nearby (Friends): the browser's location, asked
 * for when you open it (the browser remembers your answer). The apps use
 * expo-location instead (location.native.ts).
 */
import { LocationError, type Position } from "./locationError";

export { LocationError, LOCATION_PROBLEMS, type LocationProblem, type Position } from "./locationError";

export async function currentPosition(): Promise<Position> {
  if (typeof navigator === "undefined" || !navigator.geolocation) throw new LocationError("unsupported");
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy }),
      (error) => reject(new LocationError(error.code === 1 ? "denied" : error.code === 3 ? "timeout" : "unavailable")),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 },
    );
  });
}

/** Opens the phone's settings for the app (the apps only: a website can't). */
export const openLocationSettings: (() => void) | null = null;
