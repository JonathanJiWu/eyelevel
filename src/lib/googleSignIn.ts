/**
 * On the web, Google sign-in is Firebase's popup (AuthContext); the app's
 * native Google sign-in lives in googleSignIn.native.ts. These stand-ins keep
 * the web bundle free of the native module.
 */

/** Not used on the web. */
export async function googleIdToken(_webClientId: string): Promise<string | null> {
  throw new Error("Google sign-in on the web uses Firebase's popup.");
}

/** Nothing to forget on the web: Firebase's sign-out is enough. */
export async function googleSignOut(_webClientId: string): Promise<void> {}
