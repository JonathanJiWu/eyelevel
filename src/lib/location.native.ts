/**
 * Where you are, for People nearby, in the apps: Android and iOS ask once
 * for permission (while the app is in use, never in the background).
 */
import * as Location from "expo-location";
import { Linking } from "react-native";
import { LocationError, type Position } from "./locationError";

export { LocationError, LOCATION_PROBLEMS, type LocationProblem, type Position } from "./locationError";

export async function currentPosition(): Promise<Position> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (permission.status !== "granted") throw new LocationError(permission.canAskAgain ? "denied" : "blocked");
  if (!(await Location.hasServicesEnabledAsync())) throw new LocationError("unavailable");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const position = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new LocationError("timeout")), 20_000);
      }),
    ]);
    return { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy ?? 1000 };
  } catch (error) {
    if (error instanceof LocationError) throw error;
    throw new LocationError("unavailable");
  } finally {
    clearTimeout(timer);
  }
}

/** Opens the phone's settings for the app, to allow location after saying no for good. */
export const openLocationSettings: (() => void) | null = () => void Linking.openSettings();
