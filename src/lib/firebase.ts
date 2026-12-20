/**
 * Firebase, loaded on demand.
 *
 * The SDK is about 580 KB of JavaScript, so on the website it isn't part of
 * what every page loads: loadFirebase() fetches it once (./firebaseServices)
 * and starts it. AuthProvider asks for it as soon as the app is on screen.
 * Code that can run before then waits for it (loadFirebase, withFirebase);
 * code that runs after sign-in can use getFirebase(), because signing in
 * needed it.
 *
 * Firestore uses the in-memory cache on purpose: a persistent (IndexedDB)
 * cache would keep one account's private data on a shared device after
 * sign-out.
 */
import type { FirebaseApp } from "firebase/app";
import type { Auth } from "firebase/auth";
import type { Firestore } from "firebase/firestore";
import { isFirebaseConfigured } from "@/src/config/env";

export interface FirebaseServices {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

let services: FirebaseServices | null = null;
let loading: Promise<FirebaseServices> | null = null;

const NOT_CONFIGURED = "Firebase is not configured. Set the EXPO_PUBLIC_FIREBASE_* environment variables (see .env.example).";

/** Firebase can only run in a client (browser or device), never during static rendering. */
export const canUseFirebase = () => isFirebaseConfigured && typeof window !== "undefined";

/** Whether Firebase has loaded, so getFirebase() works without waiting. */
export const firebaseLoaded = () => services !== null;

/** Loads and starts Firebase, once. Rejects when it isn't configured, or couldn't be fetched. */
export function loadFirebase(): Promise<FirebaseServices> {
  if (services) return Promise.resolve(services);
  if (!canUseFirebase()) return Promise.reject(new Error(NOT_CONFIGURED));
  loading ??= import("./firebaseServices")
    .then((module) => (services = module.createServices()))
    .catch((error: unknown) => {
      loading = null; // Try again next time (e.g. after a network error).
      throw error;
    });
  return loading;
}

/**
 * Firebase, for code that runs once it has loaded: after sign-in, or inside
 * withFirebase. Throws before then, and when Firebase isn't configured.
 */
export function getFirebase(): FirebaseServices {
  if (services) return services;
  throw new Error(canUseFirebase() ? "eyelevel is still starting. Please try again in a moment." : NOT_CONFIGURED);
}

/**
 * Runs `start` once Firebase has loaded (straight away if it has), for
 * effects. The returned cleanup cancels `start` while Firebase is still
 * loading, or runs the cleanup `start` returned.
 */
export function withFirebase(start: (services: FirebaseServices) => void | (() => void), onError?: (error: unknown) => void): () => void {
  let cancelled = false;
  let stop: void | (() => void);
  if (services) {
    stop = start(services);
  } else {
    loadFirebase().then(
      (ready) => {
        if (!cancelled) stop = start(ready);
      },
      (error: unknown) => {
        if (!cancelled) onError?.(error);
      },
    );
  }
  return () => {
    cancelled = true;
    if (typeof stop === "function") stop();
  };
}
