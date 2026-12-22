/**
 * Authentication + account state.
 *
 * - Firebase Auth handles credentials and session persistence (IndexedDB on
 *   web, AsyncStorage on native), so sessions survive refreshes and restarts.
 * - After sign-in the user's public profile and private user doc are
 *   subscribed. Missing profiles are created automatically (new accounts,
 *   Google sign-ins, and legacy v1 users, whose data is migrated without
 *   deleting anything).
 * - Guests: someone who joins a swipe round without an account gets an
 *   anonymous Firebase sign-in. To the rest of the app they're signed out
 *   (`user` is null); `guest` is that sign-in, for rounds only.
 */
import {
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  getIdToken,
  getIdTokenResult,
  GithubAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  popupRedirectResolver,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  unlink,
  updatePassword,
  updateProfile as updateAuthProfile,
} from "@/src/lib/auth";
import type { OAuthCredential, User, UserInfo } from "firebase/auth";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getDoc, getDocs, limit, onSnapshot, query, serverTimestamp, setDoc } from "@/src/lib/firestore";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
import { googleWebClientId, isFirebaseConfigured, type SignInProvider } from "@/src/config/env";
import { deleteUserData } from "@/src/data/account";
import { NEARBY_CELLS_KEY, parseStoredCells } from "@/src/data/nearby";
import { setFindable as saveFindable, syncFindKeys } from "@/src/data/findFriends";
import { sendFriendRequest } from "@/src/data/friends";
import {
  clearProfileCache,
  FALLBACK_DISPLAY_NAME,
  generatedUsername,
  setupAccount,
  setupAccountWithGeneratedUsername,
  setupFallbackNotice,
  updatePreferences as savePreferences,
  updatePrivacy as savePrivacy,
  updateProfile as saveProfile,
  UsernameTakenError,
  type ProfilePatch,
} from "@/src/data/profile";
import { refs, toProfile, toUserDoc } from "@/src/data/refs";
import {
  DEFAULT_PREFERENCES,
  DEFAULT_PRIVACY,
  LIMITS,
  SCHEMA_VERSION,
  type Preferences,
  type PrivacySettings,
  type Profile,
  type UserDoc,
} from "@/src/data/types";
import { authProvider, credentialFromError, linkedProviders, PROVIDER_LABELS } from "@/src/lib/authProviders";
import { errorCode, friendlyError } from "@/src/lib/errors";
import { ownFindKeys, type FindKey } from "@/src/lib/findKeys";
import { googleIdToken, googleSignOut } from "@/src/lib/googleSignIn";
import { canUseFirebase, firebaseLoaded, getFirebase, loadFirebase, withFirebase } from "@/src/lib/firebase";
import { isAllowed } from "@/src/lib/moderation";
import { parseRecentRounds, RECENT_ROUNDS_KEY } from "@/src/lib/swipe";
import { sanitizeText } from "@/src/lib/validation";

/** Google sign-in in the Android app (Google's own screen), once its client ID is built in. */
const googleInApp = Platform.OS === "android" && !!googleWebClientId;

export interface SignInResult {
  /** A provider connected to the account by this sign-in (see `pendingLink`), if any. */
  linked: SignInProvider | null;
}

/** How long a provider waits to be connected after its sign-in found an existing account. */
const PENDING_LINK_MS = 10 * 60 * 1000;

export interface SignUpInput {
  email: string;
  password: string;
  displayName: string;
  username: string;
  /** "Let friends find me" as chosen on the sign-up form. */
  findable?: boolean;
}

/**
 * The keys this account can be found by (src/lib/findKeys.ts), from a sign-in
 * token that knows about an email address verified, or a GitHub account
 * connected or removed, since it was issued: the rules check that token.
 */
async function currentFindKeys(user: User): Promise<FindKey[]> {
  if (user.email && !user.emailVerified) await reload(user).catch(() => undefined);
  let { claims } = await getIdTokenResult(user);
  const identities = (claims.firebase as { identities?: Record<string, unknown> } | undefined)?.identities ?? {};
  const github = user.providerData.some((p) => p.providerId === "github.com");
  if ((user.emailVerified && claims.email_verified !== true) || github !== Array.isArray(identities["github.com"])) {
    ({ claims } = await getIdTokenResult(user, true));
  }
  return ownFindKeys(claims);
}

/** Guests can't join without an account: anonymous sign-in is off in the Firebase project. */
export class GuestsOffError extends Error {
  constructor() {
    super("Joining without an account isn't switched on yet. Sign in or create an account to join.");
    this.name = "GuestsOffError";
  }
}

/** A way to sign in to an account, as shown when one is removed. */
export interface SignInMethod {
  providerId: string;
  /** "A password", "Google", "GitHub", "Facebook". */
  label: string;
  /** Whose account it is, when the provider says (a name or an email address). */
  detail: string | null;
}

/**
 * Ways to sign in that were removed because they were added before the email
 * address was confirmed (see removeEarlierSignIns). With `newPassword`, a new
 * password is asked for: changing it signs this account out on every other device.
 */
export interface SignInCheck {
  removed: SignInMethod[];
  newPassword: boolean;
}

const METHOD_LABELS: Record<string, string> = { password: "A password", "google.com": "Google", "github.com": "GitHub", "facebook.com": "Facebook" };

function describeMethod(info: UserInfo): SignInMethod {
  return {
    providerId: info.providerId,
    label: METHOD_LABELS[info.providerId] ?? info.providerId,
    detail: info.providerId === "password" ? null : info.email || info.displayName || null,
  };
}

/**
 * Removes every way to sign in to `user` except the one this session used,
 * and returns what it removed. Only right after the email address was
 * confirmed (on the confirmation panel), or when a new account is first set up
 * (only possible once it's confirmed): anything else was added before anyone
 * had shown they own the address, so it may belong to someone who set up an
 * account in this person's name to keep a way in.
 */
async function removeEarlierSignIns(user: User): Promise<{ removed: SignInMethod[]; method: string | null }> {
  const method = (await getIdTokenResult(user)).signInProvider ?? null;
  if (!method || !user.providerData.some((info) => info.providerId === method)) return { removed: [], method };
  const removed: SignInMethod[] = [];
  for (const info of user.providerData.filter((other) => other.providerId !== method)) {
    await unlink(user, info.providerId);
    removed.push(describeMethod(info));
  }
  return { removed, method };
}

// A removal still waiting for its new password, on this device.
const CHECK_KEY = (uid: string) => `eyelevel.signInCheck.${uid}`;

function parseStoredCheck(raw: string | null): SignInCheck | null {
  try {
    const value = raw ? (JSON.parse(raw) as SignInCheck) : null;
    return value && Array.isArray(value.removed) && value.removed.length > 0 && value.newPassword === true ? value : null;
  } catch {
    return null;
  }
}

/** Sends the link that confirms the account's email address; afterwards it leads back to eyelevel. */
async function sendConfirmationEmail(user: User): Promise<void> {
  const origin = Platform.OS === "web" && typeof window !== "undefined" ? window.location.origin : null;
  try {
    await sendEmailVerification(user, origin ? { url: `${origin}/` } : undefined);
  } catch (error) {
    const code = errorCode(error);
    if (!origin || (code !== "auth/unauthorized-continue-uri" && code !== "auth/invalid-continue-uri")) throw error;
    await sendEmailVerification(user);
  }
}

interface AuthValue {
  configured: boolean;
  initializing: boolean;
  /** The signed-in member (never a guest). */
  user: User | null;
  /** A guest in swipe rounds: an anonymous sign-in, with no account. */
  guest: User | null;
  /**
   * The member or guest who is signed in, or a new guest (anonymous sign-in).
   * Throws GuestsOffError when the Firebase project doesn't allow guests.
   */
  startGuest: () => Promise<User>;
  profile: Profile | null;
  userDoc: UserDoc | null;
  /** Signed in AND profile + private doc are loaded. */
  accountReady: boolean;
  accountError: string | null;
  /** Set when sign-up couldn't use the names chosen (a username just taken, or a name the word filter refuses). */
  usernameNotice: string | null;
  clearUsernameNotice: () => void;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  signUp: (input: SignUpInput) => Promise<void>;
  /**
   * Google, GitHub or Facebook in a popup (web only); creates the account on
   * first use, with "Let friends find me" set to `findable` when given.
   */
  signInWithProvider: (provider: SignInProvider, options?: { findable?: boolean }) => Promise<SignInResult>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  deleteAccount: (password: string | null) => Promise<void>;
  updateProfile: (patch: ProfilePatch) => Promise<void>;
  updatePrivacy: (privacy: PrivacySettings) => Promise<void>;
  /**
   * Turn "Let friends find me" on or off. Resolves with the number of ways
   * friends can find you now (0 until your email address is verified).
   */
  setFindable: (findable: boolean) => Promise<number>;
  /**
   * An access token for the GitHub account connected to this one, to read who
   * you follow (web only). Connects GitHub first if needed; asks GitHub in a
   * popup either way.
   */
  githubToken: () => Promise<string>;
  updatePreferences: (preferences: Preferences) => Promise<void>;
  retrySetup: () => void;
  /** Resolves with the signed-in user (or null) once the session is restored. */
  waitForAuth: () => Promise<User | null>;
  /**
   * Signed in, but the email address isn't confirmed yet: the account isn't
   * set up and nothing is saved until it is.
   */
  needsConfirmation: boolean;
  /** A confirmation link was sent from this device since the app started. */
  confirmationSent: boolean;
  /** Checks again whether the email address is confirmed (after the link was opened). */
  checkConfirmation: () => Promise<boolean>;
  signInCheck: SignInCheck | null;
  /** Closes the notice of what was removed (when no new password is owed). */
  finishSignInCheck: () => void;
  /**
   * The new password asked for after ways to sign in were removed. Pass
   * `currentPassword` when Firebase asks for a recent sign-in first.
   */
  setNewPassword: (password: string, currentPassword?: string) => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

interface PendingRegistration {
  email: string;
  displayName: string;
  username: string;
  findable?: boolean;
}

// The chosen username survives a reload during sign-up (account setup is a
// separate write after the Firebase Auth account is created).
const PENDING_KEY = "eyelevel.pendingRegistration";
async function readPendingRegistration(email: string | null): Promise<PendingRegistration | null> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_KEY);
    const value = raw ? (JSON.parse(raw) as PendingRegistration) : null;
    return value && email && value.email.toLowerCase() === email.toLowerCase() ? value : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [initializing, setInitializing] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [guest, setGuest] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [userDoc, setUserDoc] = useState<UserDoc | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [userDocLoaded, setUserDocLoaded] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [usernameNotice, setUsernameNotice] = useState<string | null>(null);
  const [setupAttempt, setSetupAttempt] = useState(0);
  const [emailConfirmed, setEmailConfirmed] = useState(false);
  const [confirmationSent, setConfirmationSent] = useState(false);
  const [signInCheck, setSignInCheck] = useState<SignInCheck | null>(null);
  const pending = useRef<PendingRegistration | null>(null);
  // A provider sign-in whose email already has an account (made with a password
  // or another provider) can't sign in by itself. Its credential waits here, in
  // memory only, until this person signs in the way they did before; then it is
  // connected to that account.
  const pendingLink = useRef<{ email: string; provider: SignInProvider; credential: OAuthCredential; at: number } | null>(null);
  // "Let friends find me" as ticked on the sign-up page before a provider
  // sign-in, for the account that sign-in creates.
  const providerFindable = useRef<boolean | undefined>(undefined);
  // Whose lookup entries have been brought up to date this session.
  const findKeysSynced = useRef<string | null>(null);
  const setupInFlight = useRef(new Map<string, Promise<void>>());
  // While an account is being deleted its profile disappears; never "repair" it.
  const deleting = useRef(false);
  const initializingRef = useRef(true);
  const userRef = useRef<User | null>(null);
  const authWaiters = useRef<((user: User | null) => void)[]>([]);

  useEffect(() => {
    const settle = (next: User | null) => {
      userRef.current = next;
      initializingRef.current = false;
      const waiters = authWaiters.current;
      authWaiters.current = [];
      waiters.forEach((resolve) => resolve(next));
    };
    if (!canUseFirebase()) {
      setInitializing(false);
      settle(null);
      return;
    }
    return withFirebase(
      ({ auth }) =>
        onAuthStateChanged(auth, (next) => {
          // A guest isn't signed in as far as the rest of the app is concerned.
          const member = next && !next.isAnonymous ? next : null;
          setUser(member);
          setEmailConfirmed(Boolean(member?.emailVerified));
          setGuest(next?.isAnonymous ? next : null);
          setInitializing(false);
          settle(member);
        }),
      (error) => {
        // Firebase couldn't be fetched (offline?): carry on signed out.
        console.warn("[auth] Firebase didn't load:", error);
        setInitializing(false);
        settle(null);
      },
    );
  }, []);

  const startGuest = useCallback(async (): Promise<User> => {
    const { auth } = await loadFirebase();
    if (auth.currentUser) return auth.currentUser;
    try {
      return (await signInAnonymously(auth)).user;
    } catch (error) {
      if (["auth/operation-not-allowed", "auth/admin-restricted-operation"].includes(errorCode(error) ?? "")) throw new GuestsOffError();
      throw error;
    }
  }, []);

  const waitForAuth = useCallback(
    () =>
      initializingRef.current
        ? new Promise<User | null>((resolve) => authWaiters.current.push(resolve))
        : Promise.resolve(userRef.current),
    [],
  );

  const needsConfirmation = Boolean(user && !emailConfirmed);

  // Subscribe to the signed-in user's profile and private doc.
  useEffect(() => {
    if (!user) deleting.current = false;
    setSignInCheck(null);
    setProfile(null);
    setUserDoc(null);
    setProfileLoaded(false);
    setUserDocLoaded(false);
    setAccountError(null);
    if (!user) return;
    const { db } = getFirebase();
    const onError = (error: unknown) => setAccountError(friendlyError(error, "We couldn't load your account."));
    const unsubProfile = onSnapshot(
      refs.profile(db, user.uid),
      (snap) => {
        if (!snap.exists() && snap.metadata.fromCache) return;
        setProfile(toProfile(snap));
        setProfileLoaded(true);
      },
      onError,
    );
    const unsubUser = onSnapshot(
      refs.user(db, user.uid),
      (snap) => {
        if (!snap.exists() && snap.metadata.fromCache) return;
        setUserDoc(toUserDoc(snap));
        setUserDocLoaded(true);
      },
      onError,
    );
    return () => {
      unsubProfile();
      unsubUser();
    };
  }, [user]);

  /** Removes ways to sign in added before the address was confirmed, and says so. */
  const removeUnconfirmedSignIns = useCallback(async (current: User) => {
    const { removed, method } = await removeEarlierSignIns(current);
    if (!removed.length) return;
    const check: SignInCheck = { removed, newPassword: method === "password" };
    setSignInCheck(check);
    if (check.newPassword) AsyncStorage.setItem(CHECK_KEY(current.uid), JSON.stringify(check)).catch(() => undefined);
  }, []);

  /** Create profile/defaults (or migrate legacy data) exactly once per user. */
  const ensureAccount = useCallback((current: User): Promise<void> => {
    const existingRun = setupInFlight.current.get(current.uid);
    if (existingRun) return existingRun;
    const run = (async () => {
      const { db } = getFirebase();
      const [profileSnap, userSnap, listsSnap] = await Promise.all([
        getDoc(refs.profile(db, current.uid)),
        getDoc(refs.user(db, current.uid)),
        getDocs(query(refs.watchlists(db, current.uid), limit(1))),
      ]);
      const existing = toUserDoc(userSnap);
      if (profileSnap.exists()) {
        if (!existing || existing.schemaVersion < SCHEMA_VERSION) {
          await setDoc(
            refs.user(db, current.uid),
            {
              email: current.email,
              privacy: existing?.privacy ?? DEFAULT_PRIVACY,
              preferences: existing?.preferences ?? DEFAULT_PREFERENCES,
              schemaVersion: SCHEMA_VERSION,
              updatedAt: serverTimestamp(),
            },
            { merge: true },
          );
        }
        return;
      }
      // A brand-new account, set up only now that its email address is confirmed
      // (perhaps by a password reset, so the confirmation panel never showed).
      if (!existing) await removeUnconfirmedSignIns(current);
      const registration =
        pending.current && current.email && pending.current.email.toLowerCase() === current.email.toLowerCase()
          ? pending.current
          : await readPendingRegistration(current.email);
      const fallbackName =
        registration?.displayName ||
        existing?.name ||
        current.displayName ||
        (current.email ? current.email.split("@")[0] : "Movie fan");
      // The sign-up form checks these same values with the word filter (app/register.tsx).
      const base = { uid: current.uid, email: current.email, displayName: sanitizeText(fallbackName, LIMITS.displayName), existing, hasLists: !listsSnap.empty };
      const findable = registration ? registration.findable : providerFindable.current;
      // A name the word filter refuses (chosen before the form checked names, a
      // social sign-in's own, or the word list changed since) is replaced, and
      // only that one, so the account is set up rather than never finishing;
      // the notice says what changed.
      const displayNameRefused = !(await isAllowed(base.displayName, "talk"));
      const named = displayNameRefused ? { ...base, displayName: FALLBACK_DISPLAY_NAME } : base;
      if (registration) {
        const usernameRefused = !(await isAllowed(registration.username, "name"));
        let created: Profile;
        let taken = false;
        if (usernameRefused) {
          created = await setupAccountWithGeneratedUsername(db, { ...named, preferredUsername: registration.username });
        } else {
          try {
            created = await setupAccount(db, { ...named, username: registration.username });
          } catch (error) {
            if (!(error instanceof UsernameTakenError)) throw error;
            taken = true;
            created = await setupAccountWithGeneratedUsername(db, { ...named, preferredUsername: registration.username });
          }
        }
        const notice = setupFallbackNotice(registration.username, created, { taken, usernameRefused, displayNameRefused });
        if (notice) setUsernameNotice(notice);
      } else {
        // No names chosen on this device (a social sign-in, say): the username
        // is made from the display name or the email address.
        const username = generatedUsername(named);
        const usernameRefused = !(await isAllowed(username, "name"));
        const created = await setupAccountWithGeneratedUsername(db, named);
        const notice = setupFallbackNotice(username, created, { usernameRefused, displayNameRefused });
        if (notice) setUsernameNotice(notice);
      }
      pending.current = null;
      providerFindable.current = undefined;
      AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
      // "Let friends find me" as chosen while signing up. A separate write, so
      // signing up still works where the database rules for it aren't
      // published yet (the Friends tab then asks again).
      if (findable !== undefined) {
        try {
          await saveFindable(db, current.uid, findable, findable ? await currentFindKeys(current) : []);
          findKeysSynced.current = current.uid;
        } catch {
          // Asked again on the Friends tab.
        }
      }
      // Legacy friends were one-directional; invite them to confirm instead of
      // silently creating friendships they never agreed to.
      const legacyFriends = Array.isArray(existing?.friends) ? existing!.friends : [];
      for (const friend of legacyFriends.slice(0, 50)) {
        const id = friend && typeof friend === "object" ? (friend as { id?: unknown }).id : null;
        if (typeof id === "string" && id && id !== current.uid) {
          await sendFriendRequest(db, current.uid, id).catch(() => undefined);
        }
      }
    })().finally(() => setupInFlight.current.delete(current.uid));
    setupInFlight.current.set(current.uid, run);
    return run;
  }, [removeUnconfirmedSignIns]);

  useEffect(() => {
    if (!user || needsConfirmation || !profileLoaded || !userDocLoaded || deleting.current) return;
    if (profile && userDoc && userDoc.schemaVersion >= SCHEMA_VERSION) return;
    let cancelled = false;
    ensureAccount(user).catch((error) => {
      if (cancelled) return;
      // People see a general message, and only on pages that need the account,
      // so log what went wrong: it's the only trace of an unexpected error.
      console.error("[auth] couldn't set up the account:", error);
      setAccountError(friendlyError(error, "We couldn't finish setting up your account."));
    });
    return () => {
      cancelled = true;
    };
  }, [user, needsConfirmation, profile, userDoc, profileLoaded, userDocLoaded, ensureAccount, setupAttempt]);

  /** Connects the waiting provider credential if this account has its email. */
  const connectPendingLink = useCallback(async (current: User): Promise<SignInProvider | null> => {
    const link = pendingLink.current;
    if (!link || Date.now() - link.at > PENDING_LINK_MS) return null;
    if (!current.email || current.email.toLowerCase() !== link.email.toLowerCase()) return null;
    // Connected only to an account whose email address is confirmed (see removeEarlierSignIns).
    if (!current.emailVerified) return null;
    pendingLink.current = null;
    try {
      await linkWithCredential(current, link.credential);
      return link.provider;
    } catch {
      // The sign-in itself worked; the provider can be connected by trying it again.
      return null;
    }
  }, []);

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> => {
      const { auth } = await loadFirebase();
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
      return { linked: await connectPendingLink(credential.user) };
    },
    [connectPendingLink],
  );

  const signUp = useCallback(
    async (input: SignUpInput) => {
      const { auth } = await loadFirebase();
      const email = input.email.trim();
      pending.current = { email, displayName: input.displayName, username: input.username.trim(), findable: input.findable };
      await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending.current)).catch(() => undefined);
      let credential;
      try {
        credential = await createUserWithEmailAndPassword(auth, email, input.password);
      } catch (error) {
        pending.current = null;
        AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
        throw error;
      }
      await updateAuthProfile(credential.user, { displayName: sanitizeText(input.displayName, 40) }).catch(() => undefined);
      // The account is set up once the email address is confirmed (see needsConfirmation).
      await sendConfirmationEmail(credential.user)
        .then(() => setConfirmationSent(true))
        .catch(() => undefined);
    },
    [],
  );

  const signInWithProvider = useCallback(
    async (provider: SignInProvider, options?: { findable?: boolean }): Promise<SignInResult> => {
      // In the apps, only Google, with Google's own sign-in screen (Android).
      const native = Platform.OS !== "web";
      if (native && !(provider === "google" && googleInApp)) throw new Error(`${PROVIDER_LABELS[provider]} sign-in is available on the web app.`);
      const { auth } = firebaseLoaded() ? getFirebase() : await loadFirebase();
      providerFindable.current = options?.findable;
      try {
        if (native) {
          const idToken = await googleIdToken(googleWebClientId);
          if (!idToken) throw Object.assign(new Error("Google sign-in was cancelled."), { code: "auth/cancelled-popup-request" });
          const credential = await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
          return { linked: await connectPendingLink(credential.user) };
        }
        // Auth has no default popup resolver when every sign-in provider is
        // off (see src/lib/firebaseAuth.ts), so popup calls pass one.
        const credential = await signInWithPopup(auth, authProvider(provider), popupRedirectResolver());
        return { linked: await connectPendingLink(credential.user) };
      } catch (error) {
        if (errorCode(error) === "auth/account-exists-with-different-credential") {
          const credential = credentialFromError(provider, error);
          const email = (error as { customData?: { email?: unknown } }).customData?.email;
          pendingLink.current = credential && typeof email === "string" ? { email, provider, credential, at: Date.now() } : null;
        }
        throw error;
      }
    },
    [connectPendingLink],
  );

  const signOut = useCallback(async () => {
    const { auth } = await loadFirebase();
    pendingLink.current = null;
    providerFindable.current = undefined;
    await firebaseSignOut(auth);
    await googleSignOut(googleWebClientId);
    clearProfileCache();
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const { auth } = await loadFirebase();
    const origin = Platform.OS === "web" && typeof window !== "undefined" ? window.location.origin : null;
    try {
      await sendPasswordResetEmail(auth, email.trim(), origin ? { url: `${origin}/login` } : undefined);
    } catch (error) {
      const code = errorCode(error);
      if (origin && (code === "auth/unauthorized-continue-uri" || code === "auth/invalid-continue-uri")) {
        await sendPasswordResetEmail(auth, email.trim());
        return;
      }
      // Don't reveal whether an account exists for this address.
      if (code === "auth/user-not-found") return;
      throw error;
    }
  }, []);

  const resendVerification = useCallback(async () => {
    const { auth } = await loadFirebase();
    if (!auth.currentUser) throw new Error("Please sign in again.");
    await sendConfirmationEmail(auth.currentUser);
    setConfirmationSent(true);
  }, []);

  const checkConfirmation = useCallback(async () => {
    const { auth } = await loadFirebase();
    const current = auth.currentUser;
    if (!current) return false;
    await reload(current);
    if (!current.emailVerified) return false;
    // A new sign-in token, so the database sees the confirmed address too.
    await getIdToken(current, true);
    // Until now anyone could have added a way in; a new account is checked
    // again when it's set up.
    await removeUnconfirmedSignIns(current).catch((error: unknown) => console.warn("[auth] couldn't check sign-in methods:", error));
    setEmailConfirmed(true);
    return true;
  }, [removeUnconfirmedSignIns]);

  const reauthenticate = useCallback(async (password: string | null) => {
    const { auth } = firebaseLoaded() ? getFirebase() : await loadFirebase();
    const current = auth.currentUser;
    if (!current) throw new Error("Please sign in again.");
    const usesPassword = current.providerData.some((p) => p.providerId === "password");
    if (usesPassword) {
      if (!password) throw new Error("Enter your current password.");
      await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email ?? "", password));
    } else if (Platform.OS === "web") {
      const [provider] = linkedProviders(current);
      if (!provider) throw new Error("Please sign out, sign in again, and retry.");
      // Reached even after the account's provider has been turned off for sign-in.
      await reauthenticateWithPopup(current, authProvider(provider), popupRedirectResolver());
    } else if (googleInApp && current.providerData.some((p) => p.providerId === "google.com")) {
      // Firebase asks for a recent sign-in before deleting an account: Google's sign-in screen again.
      const idToken = await googleIdToken(googleWebClientId);
      if (!idToken) throw new Error("Choose your Google account to continue.");
      await reauthenticateWithCredential(current, GoogleAuthProvider.credential(idToken));
    } else {
      // Checked before anything changes, so nothing is half done.
      throw new Error("For your security, sign in on eyelevel's website and do this there.");
    }
    return current;
  }, []);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      const current = await reauthenticate(currentPassword);
      await updatePassword(current, newPassword);
    },
    [reauthenticate],
  );

  const deleteAccount = useCallback(
    async (password: string | null) => {
      const current = await reauthenticate(password);
      const { db } = getFirebase();
      deleting.current = true;
      try {
        // What only this device knows: rounds it joined, its People nearby beacons.
        const [rounds, nearbyCells] = await Promise.all([
          AsyncStorage.getItem(RECENT_ROUNDS_KEY)
            .then((raw) => parseRecentRounds(raw, Date.now()).map((r) => r.code))
            .catch(() => []),
          AsyncStorage.getItem(NEARBY_CELLS_KEY)
            .then(parseStoredCells)
            .catch(() => []),
        ]);
        await deleteUserData(db, current.uid, profile?.usernameLower ?? null, { rounds, nearbyCells });
        await deleteUser(current);
      } catch (error) {
        deleting.current = false;
        throw error;
      }
      clearProfileCache();
    },
    [reauthenticate, profile],
  );

  const updateProfile = useCallback(
    async (patch: ProfilePatch) => {
      if (!profile) throw new Error("Your profile is still loading.");
      await saveProfile(getFirebase().db, profile, patch);
    },
    [profile],
  );

  const updatePrivacy = useCallback(
    async (privacy: PrivacySettings) => {
      if (!user) throw new Error("Please sign in.");
      await savePrivacy(getFirebase().db, user.uid, privacy);
    },
    [user],
  );

  const updatePreferences = useCallback(
    async (preferences: Preferences) => {
      if (!user) throw new Error("Please sign in.");
      await savePreferences(getFirebase().db, user.uid, preferences);
    },
    [user],
  );

  const setFindable = useCallback(async (findable: boolean) => {
    const { auth, db } = await loadFirebase();
    const current = auth.currentUser;
    if (!current) throw new Error("Please sign in.");
    const keys = findable ? await currentFindKeys(current) : [];
    await saveFindable(db, current.uid, findable, keys);
    findKeysSynced.current = current.uid;
    return keys.length;
  }, []);

  const findable = userDoc?.privacy.findable === true;

  const githubToken = useCallback(async () => {
    if (Platform.OS !== "web") throw new Error("Finding people you follow on GitHub is available on the web app.");
    const { auth, db } = firebaseLoaded() ? getFirebase() : await loadFirebase();
    const current = auth.currentUser;
    if (!current) throw new Error("Please sign in.");
    if (!current.emailVerified) throw new Error("Confirm your email address first.");
    const provider = authProvider("github");
    const connected = current.providerData.some((p) => p.providerId === "github.com");
    const result = connected
      ? await reauthenticateWithPopup(current, provider, popupRedirectResolver())
      : await linkWithPopup(current, provider, popupRedirectResolver());
    const token = GithubAuthProvider.credentialFromResult(result)?.accessToken;
    if (!token) throw new Error("GitHub didn't say who you follow. Please try again.");
    // Newly connected: friends can find you by it too, if you let them.
    if (!connected && findable) {
      await currentFindKeys(current)
        .then((keys) => syncFindKeys(db, current.uid, keys))
        .catch(() => undefined);
    }
    return token;
  }, [findable]);

  const accountReady = Boolean(user && !needsConfirmation && profile && userDoc && userDoc.schemaVersion >= SCHEMA_VERSION);

  // A new password still owed after a removal is asked for again (on this device).
  useEffect(() => {
    if (!user || !accountReady) return;
    let cancelled = false;
    AsyncStorage.getItem(CHECK_KEY(user.uid))
      .then((raw) => {
        const owed = parseStoredCheck(raw);
        if (owed && !cancelled) setSignInCheck((current) => current ?? owed);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user, accountReady]);

  const finishSignInCheck = useCallback(() => setSignInCheck(null), []);

  const setNewPassword = useCallback(async (password: string, currentPassword?: string) => {
    const { auth } = await loadFirebase();
    const current = auth.currentUser;
    if (!current) throw new Error("Please sign in again.");
    if (currentPassword) await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email ?? "", currentPassword));
    await updatePassword(current, password);
    AsyncStorage.removeItem(CHECK_KEY(current.uid)).catch(() => undefined);
    setSignInCheck(null);
  }, []);

  // Once a session, for someone who can be found: keep their lookup entries
  // in step with an email address verified, or a GitHub account connected or
  // removed, since last time.
  useEffect(() => {
    if (!user || !accountReady || !findable || findKeysSynced.current === user.uid) return;
    findKeysSynced.current = user.uid;
    currentFindKeys(user)
      .then((keys) => syncFindKeys(getFirebase().db, user.uid, keys))
      .catch(() => undefined);
  }, [user, accountReady, findable]);

  const value = useMemo<AuthValue>(
    () => ({
      configured: isFirebaseConfigured,
      initializing,
      user,
      guest,
      startGuest,
      profile,
      userDoc,
      accountReady,
      accountError,
      usernameNotice,
      clearUsernameNotice: () => setUsernameNotice(null),
      signIn,
      signUp,
      signInWithProvider,
      signOut,
      sendPasswordReset,
      resendVerification,
      changePassword,
      deleteAccount,
      updateProfile,
      updatePrivacy,
      setFindable,
      githubToken,
      updatePreferences,
      retrySetup: () => {
        setAccountError(null);
        setSetupAttempt((n) => n + 1);
      },
      waitForAuth,
      needsConfirmation,
      confirmationSent,
      checkConfirmation,
      signInCheck,
      finishSignInCheck,
      setNewPassword,
    }),
    [
      initializing,
      user,
      guest,
      startGuest,
      profile,
      userDoc,
      accountReady,
      accountError,
      usernameNotice,
      signIn,
      signUp,
      signInWithProvider,
      signOut,
      sendPasswordReset,
      resendVerification,
      changePassword,
      deleteAccount,
      updateProfile,
      updatePrivacy,
      setFindable,
      githubToken,
      updatePreferences,
      waitForAuth,
      needsConfirmation,
      confirmationSent,
      checkConfirmation,
      signInCheck,
      finishSignInCheck,
      setNewPassword,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
