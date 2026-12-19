/**
 * Google sign-in in the Android app, with Google's own sign-in screen (the
 * website's popup can't open inside an app). It hands back an ID token for the
 * Firebase project's web client, which Firebase Auth turns into a sign-in.
 * Needs an Android OAuth client for the app's package name and signing key in
 * the same Google Cloud project (DEPLOYMENT.md, "Google sign-in in the Android app").
 */
import { GoogleSignin, isErrorWithCode, statusCodes } from "@react-native-google-signin/google-signin";

let configuredFor = "";

function configureFor(webClientId: string) {
  if (configuredFor === webClientId) return;
  GoogleSignin.configure({ webClientId });
  configuredFor = webClientId;
}

/** Google's ID token for the account the person picks, or null if they backed out. */
export async function googleIdToken(webClientId: string): Promise<string | null> {
  configureFor(webClientId);
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (response.type !== "success") return null;
    if (!response.data.idToken) throw new Error("Google didn't send a sign-in token. Try again.");
    return response.data.idToken;
  } catch (error) {
    if (isErrorWithCode(error)) {
      if (error.code === statusCodes.SIGN_IN_CANCELLED) return null;
      if (error.code === statusCodes.IN_PROGRESS) throw new Error("Google sign-in is already open.");
      if (error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) throw new Error("Google sign-in needs Google Play services on this phone.");
      // DEVELOPER_ERROR: the app's package name or signing key isn't registered for this project.
      if (String(error.code) === "10" || error.code === "DEVELOPER_ERROR") {
        throw new Error("Google sign-in isn't set up for this version of the app yet. Sign in with your email and password for now.");
      }
    }
    throw error;
  }
}

/**
 * Forgets the Google account on this phone too, so the next sign-in offers
 * the account picker again: also after the app has restarted (Firebase keeps
 * you signed in; Google's library needs setting up again first).
 */
export async function googleSignOut(webClientId: string): Promise<void> {
  if (!webClientId) return;
  try {
    configureFor(webClientId);
    await GoogleSignin.signOut();
  } catch {
    // Not signed in with Google on this phone: nothing to forget.
  }
}
