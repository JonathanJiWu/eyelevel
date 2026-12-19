/**
 * Public client configuration.
 *
 * Only variables prefixed with EXPO_PUBLIC_ are inlined into the client
 * bundle (they must be referenced as `process.env.EXPO_PUBLIC_X` literally).
 * Nothing secret belongs here: the Firebase web config is a public project
 * identifier (access is enforced by Firestore security rules), and the TMDB
 * credential lives only on the server (see src/server/tmdb.ts).
 */

export const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? "",
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? "",
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ?? "",
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? "",
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID ?? "",
};

export const useFirebaseEmulators = process.env.EXPO_PUBLIC_USE_FIREBASE_EMULATORS === "true";
export const emulatorHost = process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_HOST || "127.0.0.1";
export const authEmulatorPort = Number(process.env.EXPO_PUBLIC_AUTH_EMULATOR_PORT || 9099);
export const firestoreEmulatorPort = Number(process.env.EXPO_PUBLIC_FIRESTORE_EMULATOR_PORT || 8080);

export const isFirebaseConfigured = useFirebaseEmulators
  ? Boolean(firebaseConfig.projectId)
  : Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);

/**
 * Base URL of the eyelevel API. Empty on web (same origin). Native builds
 * must set EXPO_PUBLIC_API_BASE_URL to the deployed site, e.g.
 * https://eyelevel.example.com
 */
export const apiBaseUrl = (process.env.EXPO_PUBLIC_API_BASE_URL ?? "").replace(/\/+$/, "");

export const tmdbImageBaseUrl = (process.env.EXPO_PUBLIC_TMDB_IMAGE_BASE_URL || "https://image.tmdb.org/t/p").replace(
  /\/+$/,
  "",
);

export type SignInProvider = "google" | "github" | "facebook";
const KNOWN_PROVIDERS: readonly SignInProvider[] = ["google", "github", "facebook"];

/**
 * Sign-in options offered on the web besides email and password, from
 * EXPO_PUBLIC_SIGN_IN_PROVIDERS: a comma-separated list of google, github and
 * facebook (always shown in that order). Unset or blank means Google only;
 * "none" means email and password only. Each one must also be enabled under
 * Firebase Auth → Sign-in method. server/csp.js reads the same variable the same way.
 */
export function parseSignInProviders(value: string | undefined): SignInProvider[] {
  if (value === undefined || value.trim() === "") return ["google"];
  const wanted = value.toLowerCase().split(/[\s,]+/);
  return KNOWN_PROVIDERS.filter((provider) => wanted.includes(provider));
}

export const signInProviders = parseSignInProviders(process.env.EXPO_PUBLIC_SIGN_IN_PROVIDERS);

/**
 * Google sign-in in the Android app: the OAuth web client ID of the Firebase
 * project's Google provider (Firebase console → Authentication → Sign-in
 * method → Google → Web SDK configuration). It's public, like the rest of the
 * Firebase config. Without it the app offers email and password only; the
 * website doesn't need it. See DEPLOYMENT.md, "Google sign-in in the Android app".
 */
export const googleWebClientId = (process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? "").trim();

/** reCAPTCHA v3 site key for Firebase App Check on web (optional). */
export const appCheckSiteKey = process.env.EXPO_PUBLIC_FIREBASE_APPCHECK_SITE_KEY ?? "";
/** App Check debug token for local development builds (never set in production). */
export const appCheckDebugToken = process.env.EXPO_PUBLIC_FIREBASE_APPCHECK_DEBUG_TOKEN ?? "";
