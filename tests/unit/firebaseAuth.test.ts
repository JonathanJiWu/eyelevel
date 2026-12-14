/**
 * Firebase Auth setup on web (src/lib/firebaseAuth.ts).
 *
 * On phones and in Safari, Firebase initializes the popup/redirect resolver as
 * soon as Auth starts, which loads Google's API script. The resolver is only
 * installed when a popup sign-in provider is on, the only case in which the
 * Content-Security-Policy allows that script.
 */
import type { SignInProvider } from "@/src/config/env";

const mockInitializeAuth = jest.fn((_app: unknown, options: unknown) => options);

jest.mock("firebase/auth", () => ({
  browserLocalPersistence: "browserLocalPersistence",
  browserPopupRedirectResolver: "browserPopupRedirectResolver",
  indexedDBLocalPersistence: "indexedDBLocalPersistence",
  initializeAuth: (app: unknown, options: unknown) => mockInitializeAuth(app, options),
}));

/** The options createAuth passes to initializeAuth, for a build offering these sign-in providers. */
function authOptions(signInProviders: SignInProvider[]) {
  let options: unknown;
  jest.isolateModules(() => {
    jest.doMock("@/src/config/env", () => ({ signInProviders }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { createAuth } = require("@/src/lib/firebaseAuth") as { createAuth: (app: unknown) => unknown };
    options = createAuth({});
  });
  return options;
}

const persistence = ["indexedDBLocalPersistence", "browserLocalPersistence"];

describe("createAuth (web)", () => {
  it("leaves out the popup/redirect resolver when no sign-in provider is on", () => {
    expect(authOptions([])).toEqual({ persistence });
  });

  it("installs the popup/redirect resolver when any sign-in provider is on", () => {
    for (const providers of [["google"], ["github"], ["x"], ["google", "github", "facebook", "x"]] as SignInProvider[][]) {
      expect(authOptions(providers)).toEqual({ persistence, popupRedirectResolver: "browserPopupRedirectResolver" });
    }
  });
});
