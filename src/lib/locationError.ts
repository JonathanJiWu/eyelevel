/** Where you are, and why it may not be known (shared by location.ts and location.native.ts). */

export interface Position {
  latitude: number;
  longitude: number;
  /** How far off it may be, in metres. */
  accuracy: number;
}

export type LocationProblem = "denied" | "blocked" | "unavailable" | "timeout" | "unsupported";

export const LOCATION_PROBLEMS: Record<LocationProblem, string> = {
  denied: "People nearby needs your location. Allow it when you're asked, or in the site's settings.",
  blocked: "Location is turned off for eyelevel. Turn it on in your phone's settings, then try again.",
  unavailable: "Your location isn't available right now. Check that location is on, then try again.",
  timeout: "Finding your location took too long. Try again, near a window or outside if you can.",
  unsupported: "This browser can't share your location.",
};

/** Why there's no position: what to tell the person. */
export class LocationError extends Error {
  constructor(readonly problem: LocationProblem) {
    super(LOCATION_PROBLEMS[problem]);
    this.name = "LocationError";
  }
}
