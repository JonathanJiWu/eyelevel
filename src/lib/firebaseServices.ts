/**
 * Starts Firebase. Loaded on its own, after the page starts (loadFirebase in
 * ./firebase), so the SDK isn't part of the JavaScript every page loads.
 */
import { getApp, getApps, initializeApp } from "firebase/app";
import * as auth from "firebase/auth";
import * as firestore from "firebase/firestore";
import { authEmulatorPort, emulatorHost, firebaseConfig, firestoreEmulatorPort, useFirebaseEmulators } from "@/src/config/env";
import { startAppCheck } from "./appCheck";
import type { FirebaseServices } from "./firebase";
import { createAuth } from "./firebaseAuth";
import { registerFirebaseSdk } from "./firebaseSdk";

registerFirebaseSdk({ auth, firestore });

export function createServices(): FirebaseServices {
  const fresh = !getApps().length;
  const app = fresh ? initializeApp(firebaseConfig.apiKey ? firebaseConfig : { ...firebaseConfig, apiKey: "demo-api-key" }) : getApp();
  // Before any Auth / Firestore request, so they carry App Check tokens.
  if (fresh) startAppCheck(app);
  const authService = createAuth(app);
  const db = firestore.initializeFirestore(app, { localCache: firestore.memoryLocalCache(), ignoreUndefinedProperties: true });
  if (useFirebaseEmulators) {
    auth.connectAuthEmulator(authService, `http://${emulatorHost}:${authEmulatorPort}`, { disableWarnings: true });
    firestore.connectFirestoreEmulator(db, emulatorHost, firestoreEmulatorPort);
    // Test hook (emulator builds only): lets end-to-end tests wait until all
    // local writes are acknowledged before reloading the page.
    (window as unknown as { __eyelevel?: object }).__eyelevel = { waitForPendingWrites: () => firestore.waitForPendingWrites(db) };
  }
  return { app, auth: authService, db };
}
