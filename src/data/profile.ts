/**
 * Profiles, unique usernames and first-run setup / legacy migration.
 */
import { doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, Timestamp, updateDoc, where, writeBatch } from "@/src/lib/firestore";
import type { DocumentData, Firestore } from "firebase/firestore";
import { errorCode } from "@/src/lib/errors";
import { COMMUNITY_RULES_VERSION } from "@/src/lib/links";
import { computeSharedIndex } from "@/src/lib/sharedIndex";
import { assertAllowed, isAllowed, ModerationError, type TextKind } from "@/src/lib/moderation";
import { sanitizeMultiline, sanitizeText, usernameFromName, validateUsername } from "@/src/lib/validation";
import { refs, toProfile, toUserDoc } from "./refs";
import {
  AVATAR_COLORS,
  DEFAULT_PREFERENCES,
  DEFAULT_PRIVACY,
  LIMITS,
  SCHEMA_VERSION,
  type LibraryEntry,
  type PrivacySettings,
  type Preferences,
  type Profile,
  type StreamingSettings,
  type UserDoc,
  type Visibility,
  type Watchlist,
} from "./types";

export class UsernameTakenError extends Error {
  constructor(public readonly username: string) {
    super(`@${username} is already taken.`);
    this.name = "UsernameTakenError";
  }
}

const profileCache = new Map<string, { at: number; value: Promise<Profile | null> }>();
const PROFILE_TTL = 2 * 60 * 1000;

export function clearProfileCache() {
  profileCache.clear();
}

export function getProfileCached(db: Firestore, uid: string): Promise<Profile | null> {
  const hit = profileCache.get(uid);
  if (hit && Date.now() - hit.at < PROFILE_TTL) return hit.value;
  const value = getDoc(refs.profile(db, uid))
    .then(toProfile)
    .catch((error) => {
      profileCache.delete(uid);
      throw error;
    });
  profileCache.set(uid, { at: Date.now(), value });
  return value;
}

export function primeProfileCache(profile: Profile) {
  profileCache.set(profile.uid, { at: Date.now(), value: Promise.resolve(profile) });
}

export async function isUsernameAvailable(db: Firestore, username: string, uid?: string): Promise<boolean> {
  const snap = await getDoc(refs.username(db, username.trim().toLowerCase()));
  return !snap.exists() || (uid !== undefined && snap.data()?.uid === uid);
}

function avatarColorFor(uid: string) {
  let hash = 0;
  for (const ch of uid) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

interface LegacyMovie {
  id?: unknown;
  title?: unknown;
  original_title?: unknown;
  poster_path?: unknown;
  release_date?: unknown;
  genre_ids?: unknown;
  genres?: unknown;
  vote_average?: unknown;
  original_language?: unknown;
}

/** Convert legacy v1 watchlist items (raw TMDB objects) into library entries. */
export function legacyEntries(watchlist: unknown[] | undefined, listId: string): LibraryEntry[] {
  if (!Array.isArray(watchlist)) return [];
  const seen = new Set<number>();
  const out: LibraryEntry[] = [];
  for (const raw of watchlist as LegacyMovie[]) {
    const id = typeof raw?.id === "number" ? raw.id : Number(raw?.id);
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) continue;
    const title = typeof raw.title === "string" ? raw.title : typeof raw.original_title === "string" ? raw.original_title : null;
    if (!title) continue;
    seen.add(id);
    const date = typeof raw.release_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.release_date) ? raw.release_date : null;
    const genreIds = Array.isArray(raw.genre_ids)
      ? raw.genre_ids.filter((g): g is number => Number.isInteger(g))
      : Array.isArray(raw.genres)
        ? (raw.genres as { id?: unknown }[]).map((g) => g?.id).filter((g): g is number => Number.isInteger(g))
        : [];
    out.push({
      movieId: id,
      title: sanitizeText(title, 300),
      posterPath: typeof raw.poster_path === "string" && raw.poster_path.startsWith("/") ? raw.poster_path : null,
      releaseDate: date,
      year: date ? Number(date.slice(0, 4)) : null,
      genreIds: genreIds.slice(0, 20),
      voteAverage: typeof raw.vote_average === "number" ? Math.round(raw.vote_average * 10) / 10 : 0,
      originalLanguage: typeof raw.original_language === "string" ? raw.original_language : null,
      listIds: [listId],
      watched: false,
      watchedAt: null,
      rating: null,
      ratedAt: null,
      liked: false,
      addedAt: null,
      updatedAt: null,
    });
  }
  return out;
}

export interface SetupInput {
  uid: string;
  email: string | null;
  displayName: string;
  username: string;
  /** Existing users/{uid} doc (legacy v1 data), if any. */
  existing: UserDoc | null;
  /** Whether the user already has v2 watchlists (skip creating a default list). */
  hasLists: boolean;
}

/**
 * Records that `uid` agreed to the community rules (the current version,
 * COMMUNITY_RULES_VERSION): at sign-up, and before the first review or comment
 * of an account from before the rules (src/components/safety/RulesAgreement.tsx).
 */
export async function acceptCommunityRules(db: Firestore, uid: string): Promise<void> {
  await updateDoc(refs.user(db, uid), { rulesAccepted: COMMUNITY_RULES_VERSION, updatedAt: serverTimestamp() });
}

/**
 * The version of the community rules `uid` agreed to (users/{uid}.rulesAccepted),
 * null if none: for a post made before their account has loaded (src/lib/rulesGate.ts).
 */
export async function readRulesAccepted(db: Firestore, uid: string): Promise<number | null> {
  return toUserDoc(await getDoc(refs.user(db, uid)))?.rulesAccepted ?? null;
}

/**
 * Only call this when the profile is known NOT to exist (a confirmed server
 * read): re-running it for an existing account is rejected by the rules.
 *
 * Create profile + username claim + private user doc + a default list, and
 * migrate legacy v1 data (users/{uid}.watchlist) into the new structure.
 * Legacy fields are left untouched (non-destructive); schemaVersion marks
 * the migration as done. A new account also records that it agreed to the
 * community rules.
 */
export async function setupAccount(db: Firestore, input: SetupInput): Promise<Profile> {
  await assertAllowed([input.displayName], "talk");
  await assertAllowed([input.username], "name");
  const usernameError = validateUsername(input.username);
  if (usernameError) throw new Error(usernameError);
  const username = input.username.trim();
  const usernameLower = username.toLowerCase();
  if (!(await isUsernameAvailable(db, username, input.uid))) throw new UsernameTakenError(username);

  const displayName = sanitizeText(input.displayName, LIMITS.displayName) || username;
  const isLegacy = Boolean(input.existing && (input.existing.schemaVersion ?? 1) < SCHEMA_VERSION);
  const legacyCount = isLegacy && Array.isArray(input.existing?.watchlist) ? input.existing!.watchlist!.length : 0;

  const batch = writeBatch(db);
  batch.set(refs.username(db, usernameLower), { uid: input.uid, createdAt: serverTimestamp() });
  const profileData = {
    uid: input.uid,
    displayName,
    displayNameLower: displayName.toLowerCase(),
    username,
    usernameLower,
    bio: "",
    avatarColor: avatarColorFor(input.uid),
    discoverable: true,
    allowFriendRequests: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  batch.set(refs.profile(db, input.uid), profileData);
  batch.set(
    refs.user(db, input.uid),
    {
      email: input.email,
      privacy: input.existing?.privacy ?? DEFAULT_PRIVACY,
      preferences: input.existing?.preferences ?? DEFAULT_PREFERENCES,
      schemaVersion: SCHEMA_VERSION,
      ...(isLegacy ? { migratedAt: serverTimestamp() } : { createdAt: serverTimestamp() }),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  let lists: Watchlist[] = [];
  let library: LibraryEntry[] = [];
  let overflow: LibraryEntry[] = [];
  if (!input.hasLists) {
    const listRef = doc(refs.watchlists(db, input.uid));
    const now = Timestamp.now();
    // Imported legacy data stays private until the user chooses to share it.
    const visibility: Visibility = legacyCount > 0 ? "private" : "friends";
    const list: Watchlist = {
      id: listRef.id,
      name: "Watchlist",
      description: legacyCount > 0 ? "Imported from your previous watchlist." : "",
      visibility,
      collection: null,
      createdAt: now,
      updatedAt: now,
    };
    batch.set(listRef, { name: list.name, description: list.description, visibility, createdAt: now, updatedAt: now });
    lists = [list];
    if (legacyCount > 0) {
      const imported = legacyEntries(input.existing!.watchlist, listRef.id);
      library = imported.slice(0, 400);
      overflow = imported.slice(400);
      for (const entry of library) batch.set(refs.libraryEntry(db, input.uid, entry.movieId), importedEntryData(entry));
    }
    batch.set(refs.sharedIndex(db, input.uid), {
      ...computeSharedIndex(lists, library, input.existing?.privacy ?? DEFAULT_PRIVACY),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  // Creating an account agrees to the community rules (every way to sign up
  // says so). A separate write, so signing up still works where the database
  // rules that accept it aren't published yet (the website goes live first):
  // the rules are then asked about before the first post instead. So is a
  // migrated legacy account, which never saw a sign-up page.
  if (!isLegacy) {
    await acceptCommunityRules(db, input.uid).catch((error: unknown) => {
      if (errorCode(error) !== "permission-denied") throw error;
    });
  }
  // Very large legacy watchlists: import the remainder in further batches.
  // The imported list is private, so the shared index is unaffected.
  for (let i = 0; i < overflow.length; i += 450) {
    const extra = writeBatch(db);
    for (const entry of overflow.slice(i, i + 450)) extra.set(refs.libraryEntry(db, input.uid, entry.movieId), importedEntryData(entry));
    await extra.commit();
  }
  const profile: Profile = { ...profileData, createdAt: Timestamp.now(), updatedAt: Timestamp.now() };
  primeProfileCache(profile);
  return profile;
}

function importedEntryData(entry: LibraryEntry) {
  const { movieId, title, posterPath, releaseDate, year, genreIds, voteAverage, originalLanguage, listIds } = entry;
  return {
    movieId,
    title,
    posterPath,
    releaseDate,
    year,
    genreIds,
    voteAverage,
    originalLanguage,
    listIds,
    watched: false,
    watchedAt: null,
    rating: null,
    ratedAt: null,
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

/** The display name a new account gets in place of one the word filter refuses. */
export const FALLBACK_DISPLAY_NAME = "Film fan";

/** The username a generated set-up tries first: the preferred one, else one made from the display name or email address. */
export function generatedUsername(input: { preferredUsername?: string; displayName: string; email: string | null }): string {
  return usernameFromName(input.preferredUsername || input.displayName || input.email || "user");
}

/** Setup with an auto-generated username, retrying on collisions. */
export async function setupAccountWithGeneratedUsername(
  db: Firestore,
  input: Omit<SetupInput, "username"> & { preferredUsername?: string },
): Promise<Profile> {
  // A display name the filter refuses is replaced, so sign-up still works.
  const displayName = input.displayName && !(await isAllowed(input.displayName, "talk")) ? FALLBACK_DISPLAY_NAME : input.displayName;
  let base = generatedUsername({ ...input, displayName });
  let lastError: unknown;
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate = attempt === 0 ? base : `${base.slice(0, 14)}${Math.floor(1000 + Math.random() * 9000)}`;
    try {
      return await setupAccount(db, { ...input, displayName, username: candidate });
    } catch (error) {
      lastError = error;
      // A username the filter refuses (e.g. from "Dick Smith") falls back to "member1234".
      if (error instanceof ModerationError) base = "member";
      else if (!(error instanceof UsernameTakenError)) throw error;
    }
  }
  throw lastError;
}

/** Why sign-up set an account up with other names than the ones chosen on the form. */
export interface SetupFallback {
  /** Someone else claimed the username first. */
  taken?: boolean;
  /** The word filter refuses the username. */
  usernameRefused?: boolean;
  /** The word filter refuses the display name. */
  displayNameRefused?: boolean;
}

/**
 * What sign-up tells someone whose chosen names it couldn't all use: which
 * changed, why, and what they are now. Null when both were used.
 */
export function setupFallbackNotice(requestedUsername: string, created: Pick<Profile, "username" | "displayName">, why: SetupFallback): string | null {
  const usernameChanged = Boolean(why.usernameRefused || why.taken);
  const username = why.usernameRefused ? `@${requestedUsername} isn't allowed` : `@${requestedUsername} was just taken`;
  if (!why.displayNameRefused) return usernameChanged ? `${username}, so you're @${created.username}. You can change it in your profile.` : null;
  if (!usernameChanged) return `Your display name isn't allowed, so it's ${created.displayName}. You can change it in your profile.`;
  const reason = why.usernameRefused ? `@${requestedUsername} and your display name aren't allowed` : `Your display name isn't allowed and ${username}`;
  return `${reason}, so you're ${created.displayName} (@${created.username}). You can change them in your profile.`;
}

export interface ProfilePatch {
  displayName?: string;
  username?: string;
  bio?: string;
  avatarColor?: string;
  discoverable?: boolean;
  allowFriendRequests?: boolean;
}

/** The profile fields the word filter checks. */
export type ProfileTextField = "displayName" | "username" | "bio";

/** The word filter refuses what a profile edit puts in these fields (the form shows its message on each). */
export class ProfileModerationError extends ModerationError {
  constructor(public readonly fields: ProfileTextField[]) {
    super();
  }
}

export async function updateProfile(db: Firestore, current: Profile, patch: ProfilePatch): Promise<void> {
  const displayName = patch.displayName === undefined ? undefined : sanitizeText(patch.displayName, LIMITS.displayName);
  const bio = patch.bio === undefined ? undefined : sanitizeMultiline(patch.bio, LIMITS.bio);
  const username = patch.username?.trim();
  // Only what changes goes through the word filter: a name from before it (or
  // from before its word list changed) mustn't stop the rest being edited.
  const checks: [ProfileTextField, string | undefined, TextKind][] = [
    ["displayName", displayName !== current.displayName ? displayName : undefined, "talk"],
    ["username", username?.toLowerCase() !== current.usernameLower ? username : undefined, "name"],
    ["bio", bio !== current.bio ? bio : undefined, "talk"],
  ];
  const refused: ProfileTextField[] = [];
  for (const [field, text, kind] of checks) if (text && !(await isAllowed(text, kind))) refused.push(field);
  if (refused.length) throw new ProfileModerationError(refused);
  const batch = writeBatch(db);
  const data: DocumentData = { updatedAt: serverTimestamp() };
  if (displayName !== undefined) {
    if (!displayName) throw new Error("Enter a display name.");
    data.displayName = displayName;
    data.displayNameLower = displayName.toLowerCase();
  }
  if (bio !== undefined) data.bio = bio;
  if (patch.avatarColor !== undefined) {
    if (!AVATAR_COLORS.includes(patch.avatarColor)) throw new Error("Pick one of the available colors.");
    data.avatarColor = patch.avatarColor;
  }
  if (patch.discoverable !== undefined) data.discoverable = patch.discoverable;
  if (patch.allowFriendRequests !== undefined) data.allowFriendRequests = patch.allowFriendRequests;
  if (username !== undefined && username !== current.username) {
    const error = validateUsername(username);
    if (error) throw new Error(error);
    const lower = username.toLowerCase();
    if (lower !== current.usernameLower) {
      if (!(await isUsernameAvailable(db, username, current.uid))) throw new UsernameTakenError(username);
      batch.set(refs.username(db, lower), { uid: current.uid, createdAt: serverTimestamp() });
      batch.delete(refs.username(db, current.usernameLower));
    }
    data.username = username;
    data.usernameLower = lower;
  }
  batch.update(refs.profile(db, current.uid), data);
  await batch.commit();
  profileCache.delete(current.uid);
}

/**
 * What friends can see. "Let friends find me" is left as it is: it changes
 * together with its lookup entries, in setFindable (src/data/findFriends.ts).
 */
export async function updatePrivacy(db: Firestore, uid: string, privacy: PrivacySettings) {
  const batch = writeBatch(db);
  batch.update(refs.user(db, uid), {
    "privacy.shareWatched": privacy.shareWatched,
    "privacy.shareRatings": privacy.shareRatings,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function updatePreferences(db: Firestore, uid: string, preferences: Preferences) {
  const favoriteGenres = Array.from(new Set(preferences.favoriteGenres.filter(Number.isInteger))).slice(0, LIMITS.favoriteGenres);
  const preferredLanguage = preferences.preferredLanguage && /^[a-z]{2}$/.test(preferences.preferredLanguage) ? preferences.preferredLanguage : null;
  const batch = writeBatch(db);
  batch.update(refs.user(db, uid), { preferences: { favoriteGenres, preferredLanguage }, updatedAt: serverTimestamp() });
  await batch.commit();
}

/** Save the streaming services someone has (de-duplicated, at most LIMITS.streamingServices). */
export async function updateStreaming(db: Firestore, uid: string, streaming: StreamingSettings) {
  if (!/^[A-Z]{2}$/.test(streaming.region)) throw new Error("Choose a country.");
  const services = Array.from(new Set(streaming.services.filter((id) => Number.isInteger(id) && id > 0))).slice(0, LIMITS.streamingServices);
  const batch = writeBatch(db);
  batch.update(refs.user(db, uid), { streaming: { region: streaming.region, services }, updatedAt: serverTimestamp() });
  await batch.commit();
}

/** Prefix search over discoverable profiles by username and display name. */
export async function searchProfiles(db: Firestore, term: string, excludeUid?: string): Promise<Profile[]> {
  const q = term.trim().replace(/^@/, "").toLowerCase();
  if (q.length < 2) return [];
  const end = `${q}`;
  const byUsername = query(
    refs.profiles(db),
    where("discoverable", "==", true),
    where("usernameLower", ">=", q),
    where("usernameLower", "<=", end),
    orderBy("usernameLower"),
    limit(10),
  );
  const byName = query(
    refs.profiles(db),
    where("discoverable", "==", true),
    where("displayNameLower", ">=", q),
    where("displayNameLower", "<=", end),
    orderBy("displayNameLower"),
    limit(10),
  );
  const [a, b] = await Promise.all([getDocs(byUsername), getDocs(byName)]);
  const seen = new Set<string>();
  const results: Profile[] = [];
  for (const snap of [...a.docs, ...b.docs]) {
    const profile = toProfile(snap);
    if (!profile || profile.uid === excludeUid || seen.has(profile.uid)) continue;
    seen.add(profile.uid);
    primeProfileCache(profile);
    results.push(profile);
  }
  return results.sort((x, y) => {
    const xs = x.usernameLower.startsWith(q) ? 0 : 1;
    const ys = y.usernameLower.startsWith(q) ? 0 : 1;
    return xs - ys || x.displayName.localeCompare(y.displayName);
  });
}
