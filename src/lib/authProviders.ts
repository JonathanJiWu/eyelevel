/**
 * Sign-in providers other than email and password (Google, GitHub, Facebook, X),
 * which sign in through a Firebase popup on the web. Firebase calls X by its old
 * name, Twitter.
 */
import type { FirebaseError } from "firebase/app";
import {
  FacebookAuthProvider,
  GithubAuthProvider,
  GoogleAuthProvider,
  TwitterAuthProvider,
  type AuthProvider,
  type OAuthCredential,
  type User,
} from "firebase/auth";
import type { SignInProvider } from "@/src/config/env";

export const PROVIDER_LABELS: Record<SignInProvider, string> = { google: "Google", github: "GitHub", facebook: "Facebook", x: "X" };

const FIREBASE_IDS: Record<SignInProvider, string> = { google: "google.com", github: "github.com", facebook: "facebook.com", x: "twitter.com" };

/**
 * The Firebase provider for a sign-in option. GitHub and Facebook are asked for the
 * email address too; X shares it when the X app is allowed to ask for it.
 */
export function authProvider(provider: SignInProvider): AuthProvider {
  if (provider === "github") {
    const github = new GithubAuthProvider();
    github.addScope("user:email");
    return github;
  }
  if (provider === "facebook") {
    const facebook = new FacebookAuthProvider();
    facebook.addScope("email");
    return facebook;
  }
  if (provider === "x") return new TwitterAuthProvider();
  return new GoogleAuthProvider();
}

/** The credential a failed popup sign-in carried, so it can be connected to an existing account. */
export function credentialFromError(provider: SignInProvider, error: unknown): OAuthCredential | null {
  const e = error as FirebaseError;
  if (provider === "github") return GithubAuthProvider.credentialFromError(e);
  if (provider === "facebook") return FacebookAuthProvider.credentialFromError(e);
  if (provider === "x") return TwitterAuthProvider.credentialFromError(e);
  return GoogleAuthProvider.credentialFromError(e);
}

/** Providers connected to this account, in display order. */
export function linkedProviders(user: Pick<User, "providerData">): SignInProvider[] {
  return (Object.keys(FIREBASE_IDS) as SignInProvider[]).filter((provider) =>
    user.providerData.some((info) => info.providerId === FIREBASE_IDS[provider]),
  );
}

export const connectedMessage = (provider: SignInProvider) =>
  `${PROVIDER_LABELS[provider]} is now connected to your account, so you can sign in with it next time.`;
