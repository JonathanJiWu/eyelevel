// Web: persist sessions in IndexedDB (falls back to localStorage).
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  indexedDBLocalPersistence,
  initializeAuth,
  type Auth,
} from "firebase/auth";
import type { FirebaseApp } from "firebase/app";
import { signInProviders } from "@/src/config/env";

export function createAuth(app: FirebaseApp): Auth {
  return initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    // With a popup/redirect resolver installed, Firebase initializes it as soon
    // as Auth starts on phones and in Safari, which loads Google's API script.
    // Only popup sign-in (Google, GitHub, Facebook, X) needs it, and the
    // Content-Security-Policy allows that script only when one of them is on
    // (server/csp.js). The popup calls in AuthContext pass the resolver themselves.
    ...(signInProviders.length ? { popupRedirectResolver: browserPopupRedirectResolver } : {}),
  });
}
