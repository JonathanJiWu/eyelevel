/**
 * Sign-in providers (src/lib/authProviders.ts). X signs in through Firebase's
 * Twitter provider, whose credential is an OAuth 1.0 token and secret. When X
 * is refused because its email already has an eyelevel account, that token and
 * secret are what connect X to the account after the usual sign-in.
 */
import { FacebookAuthProvider, GithubAuthProvider, GoogleAuthProvider, TwitterAuthProvider, type User } from "firebase/auth";
import { authProvider, credentialFromError, linkedProviders, PROVIDER_LABELS } from "@/src/lib/authProviders";

/** The error Firebase raises when a sign-in's email already has an account (auth/account-exists-with-different-credential). */
const accountExists = (tokenResponse: Record<string, string>) => ({
  code: "auth/account-exists-with-different-credential",
  customData: { email: "hal@example.com", _tokenResponse: tokenResponse },
});

describe("sign-in providers", () => {
  it("signs in to X through Firebase's Twitter provider", () => {
    expect(authProvider("x")).toBeInstanceOf(TwitterAuthProvider);
    expect(authProvider("x").providerId).toBe("twitter.com");
    expect(PROVIDER_LABELS.x).toBe("X");
    expect(authProvider("google")).toBeInstanceOf(GoogleAuthProvider);
    expect(authProvider("github")).toBeInstanceOf(GithubAuthProvider);
    expect(authProvider("facebook")).toBeInstanceOf(FacebookAuthProvider);
  });

  it("keeps X's token and secret from a sign-in refused because the email already has an account", () => {
    const credential = credentialFromError("x", accountExists({ providerId: "twitter.com", oauthAccessToken: "token", oauthTokenSecret: "secret" }));
    expect(credential).toMatchObject({ providerId: "twitter.com", accessToken: "token", secret: "secret" });
    // Without the secret there is nothing to connect.
    expect(credentialFromError("x", accountExists({ providerId: "twitter.com", oauthAccessToken: "token" }))).toBeNull();
  });

  it("keeps the access token for GitHub and Facebook", () => {
    expect(credentialFromError("github", accountExists({ providerId: "github.com", oauthAccessToken: "gh" }))).toMatchObject({ accessToken: "gh" });
    expect(credentialFromError("facebook", accountExists({ providerId: "facebook.com", oauthAccessToken: "fb" }))).toMatchObject({ accessToken: "fb" });
  });

  it("lists the account's providers in display order, X included", () => {
    const user = { providerData: [{ providerId: "twitter.com" }, { providerId: "password" }, { providerId: "google.com" }] } as unknown as User;
    expect(linkedProviders(user)).toEqual(["google", "x"]);
  });
});
