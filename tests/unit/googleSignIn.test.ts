/**
 * Google sign-in in the Android app (src/lib/googleSignIn.native.ts), with
 * Google's sign-in library stood in for: what each of its answers becomes.
 */
const mockConfigure = jest.fn();
const mockHasPlayServices = jest.fn(async () => true);
const mockSignIn = jest.fn();
const mockSignOut = jest.fn(async () => undefined);

jest.mock("@react-native-google-signin/google-signin", () => ({
  GoogleSignin: {
    configure: (...args: unknown[]) => mockConfigure(...args),
    hasPlayServices: (...args: unknown[]) => mockHasPlayServices(...(args as [])),
    signIn: (...args: unknown[]) => mockSignIn(...args),
    signOut: (...args: unknown[]) => mockSignOut(...(args as [])),
  },
  statusCodes: { SIGN_IN_CANCELLED: "SIGN_IN_CANCELLED", IN_PROGRESS: "IN_PROGRESS", PLAY_SERVICES_NOT_AVAILABLE: "PLAY_SERVICES_NOT_AVAILABLE" },
  isErrorWithCode: (error: unknown) => typeof error === "object" && error !== null && "code" in error,
}));

// eslint-disable-next-line import/first
import { googleIdToken, googleSignOut } from "@/src/lib/googleSignIn.native";

const CLIENT = "1234567890-abcdefghijklmnop.apps.googleusercontent.com";
const fail = (code: string | number) => Object.assign(new Error(`Google said ${code}`), { code });

beforeEach(() => {
  mockSignIn.mockReset();
  mockSignOut.mockClear();
});

describe("googleIdToken", () => {
  it("hands back the ID token for the account picked, set up once for the web client", async () => {
    mockSignIn.mockResolvedValue({ type: "success", data: { idToken: "google-id-token", user: { email: "a@example.com" } } });
    await expect(googleIdToken(CLIENT)).resolves.toBe("google-id-token");
    await expect(googleIdToken(CLIENT)).resolves.toBe("google-id-token");
    expect(mockConfigure).toHaveBeenCalledTimes(1);
    expect(mockConfigure).toHaveBeenCalledWith({ webClientId: CLIENT });
    expect(mockHasPlayServices).toHaveBeenCalledWith({ showPlayServicesUpdateDialog: true });
  });

  it("is null when the person backs out", async () => {
    mockSignIn.mockResolvedValue({ type: "cancelled", data: null });
    await expect(googleIdToken(CLIENT)).resolves.toBeNull();
    mockSignIn.mockRejectedValue(fail("SIGN_IN_CANCELLED"));
    await expect(googleIdToken(CLIENT)).resolves.toBeNull();
  });

  it("says plainly what went wrong otherwise", async () => {
    mockSignIn.mockRejectedValue(fail(10));
    await expect(googleIdToken(CLIENT)).rejects.toThrow("Google sign-in isn't set up for this version of the app yet");
    mockSignIn.mockRejectedValue(fail("DEVELOPER_ERROR"));
    await expect(googleIdToken(CLIENT)).rejects.toThrow("Google sign-in isn't set up for this version of the app yet");
    mockSignIn.mockRejectedValue(fail("PLAY_SERVICES_NOT_AVAILABLE"));
    await expect(googleIdToken(CLIENT)).rejects.toThrow("needs Google Play services");
    mockSignIn.mockRejectedValue(fail("IN_PROGRESS"));
    await expect(googleIdToken(CLIENT)).rejects.toThrow("already open");
    mockSignIn.mockResolvedValue({ type: "success", data: { idToken: null } });
    await expect(googleIdToken(CLIENT)).rejects.toThrow("Google didn't send a sign-in token");
    // Anything else goes on as it was.
    mockSignIn.mockRejectedValue(fail("NETWORK_ERROR"));
    await expect(googleIdToken(CLIENT)).rejects.toThrow("Google said NETWORK_ERROR");
  });
});

describe("googleSignOut", () => {
  it("forgets the Google account on the phone, and never fails sign-out", async () => {
    await googleSignOut(CLIENT);
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    mockSignOut.mockRejectedValueOnce(new Error("not signed in"));
    await expect(googleSignOut(CLIENT)).resolves.toBeUndefined();
  });

  it("works after the app restarts, before any Google sign-in (Firebase kept you signed in)", async () => {
    let fresh: typeof import("@/src/lib/googleSignIn.native") | undefined;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      fresh = require("@/src/lib/googleSignIn.native");
    });
    mockConfigure.mockClear();
    await fresh!.googleSignOut(CLIENT);
    expect(mockConfigure).toHaveBeenCalledWith({ webClientId: CLIENT });
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it("does nothing without Google sign-in built in", async () => {
    await googleSignOut("");
    expect(mockSignOut).not.toHaveBeenCalled();
  });
});
