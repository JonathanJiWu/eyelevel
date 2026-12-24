/**
 * Integration tests: the app's real data-layer functions (src/data/*) run
 * against the Firestore emulator with security rules enforced. They prove the
 * write shapes the app produces pass the rules end to end, and that friends
 * can read exactly the shared index (computeSharedIndex), nothing else.
 *
 * Needs the Firestore emulator: run with `npm run test:rules`.
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  setLogLevel,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type Firestore,
} from "firebase/firestore";
import { deleteUserData } from "@/src/data/account";
import { addComment, countDiary, deleteComment, deleteLog, fetchDiaryPage, fetchLogsForMovie, getEntry, logFilm, setEntryLike, updateLog } from "@/src/data/diary";
import { blockPerson, deleteReportedComment, reportContent, subscribeOpenReports, unblockPerson } from "@/src/data/safety";
import { writeFeed } from "@/src/data/feed";
import { placeBeacons } from "@/src/data/nearby";
import { fetchImportedLogIds, importedListId, planImport, saveImport, type ImportOptions, type Matches } from "@/src/data/imports";
import { acceptFriendRequest, cancelFriendRequest, declineFriendRequest, FriendError, removeFriend, sendFriendRequest } from "@/src/data/friends";
import {
  clearActivity,
  createCollection,
  createList,
  deleteList,
  LibraryError,
  setMovieLists,
  setRating,
  setWatched,
  snapshotFromMovie,
  syncSharedIndex,
  updateList,
  type LibraryState,
} from "@/src/data/library";
import {
  acceptCommunityRules,
  clearProfileCache,
  readRulesAccepted,
  searchProfiles,
  setupAccount,
  setupAccountWithGeneratedUsername,
  updatePreferences,
  updatePrivacy,
  updateProfile,
  updateStreaming,
  UsernameTakenError,
} from "@/src/data/profile";
import { refs, toActivity, toFriendRequest, toFriendship, toLibraryEntry, toProfile, toSharedIndex, toUserDoc, toWatchlist } from "@/src/data/refs";
import {
  AVATAR_COLORS,
  DEFAULT_PREFERENCES,
  DEFAULT_PRIVACY,
  LIMITS,
  SCHEMA_VERSION,
  type ActivityType,
  type MovieSnapshot,
  type Profile,
  type Send,
  type SendPick,
  type Report,
  type SharedIndex,
  type SharedMovie,
} from "@/src/data/types";
import {
  createSend,
  finishPick,
  getSend,
  removePick,
  savePick,
  SendsOffError,
  startPick,
  stopSend,
  subscribeDismissed,
  subscribeFinishedPicksForMe,
  subscribeMySends,
  subscribePick,
  subscribeSend,
  subscribeSendPicks,
} from "@/src/data/sends";
import { joinRound } from "@/src/data/swipes";
import { errorCode, friendlyError } from "@/src/lib/errors";
import { watchedEvent } from "@/src/lib/feed";
import { firebaseSdk, registerFirebaseSdk } from "@/src/lib/firebaseSdk";
import { geohashNeighborhood } from "@/src/lib/geohash";
import { filmsToMatch, parseLetterboxd, type ParsedImport } from "@/src/lib/imports";
import { COMMUNITY_RULES_VERSION } from "@/src/lib/links";
import { computeSharedIndex } from "@/src/lib/sharedIndex";
import type { MatchedFilm } from "@/src/types/movies";

jest.setTimeout(60_000);
// The writes these tests expect the rules to refuse would each log a warning.
setLogLevel("error");

let testEnv: RulesTestEnvironment;
let clients = new Map<string, Firestore>();

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "demo-eyelevel",
    firestore: {
      rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  clients = new Map();
  clearProfileCache();
});

// ---------------------------------------------------------------- helpers

/** The `db` the app would pass for a signed-in user (same settings as src/lib/firebase.ts). */
function dbFor(uid: string): Firestore {
  let db = clients.get(uid);
  if (!db) {
    db = testEnv
      .authenticatedContext(uid, { email: `${uid}@example.com` })
      .firestore({ ignoreUndefinedProperties: true, merge: true }) as unknown as Firestore;
    clients.set(uid, db);
  }
  return db;
}

async function asAdmin<T>(fn: (db: Firestore) => Promise<T>): Promise<T> {
  let result: T | undefined;
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    result = await fn(ctx.firestore() as unknown as Firestore);
  });
  return result as T;
}

const adminGet = (path: string) => asAdmin(async (db) => (await getDoc(doc(db, path))).data());
const adminIds = (path: string) => asAdmin(async (db) => (await getDocs(collection(db, path))).docs.map((d) => d.id).sort());
const adminSet = (path: string, data: DocumentData) => asAdmin((db) => setDoc(doc(db, path), data));

const present = <T>(value: T | null): value is T => value !== null;

interface Account {
  uid: string;
  db: Firestore;
  profile: Profile;
}

async function signUp(uid: string, opts: { username?: string; displayName?: string } = {}): Promise<Account> {
  const db = dbFor(uid);
  const profile = await setupAccount(db, {
    uid,
    email: `${uid}@example.com`,
    displayName: opts.displayName ?? uid,
    username: opts.username ?? uid,
    existing: null,
    hasLists: false,
  });
  return { uid, db, profile };
}

/** Build the LibraryState the app keeps, from the user's current docs (through the rules). */
async function loadState(db: Firestore, uid: string): Promise<LibraryState> {
  const [user, lists, library] = await Promise.all([
    getDoc(refs.user(db, uid)),
    getDocs(refs.watchlists(db, uid)),
    getDocs(refs.library(db, uid)),
  ]);
  return {
    lists: lists.docs.map(toWatchlist).filter(present),
    library: library.docs.map(toLibraryEntry).filter(present),
    privacy: toUserDoc(user)?.privacy ?? DEFAULT_PRIVACY,
  };
}

/** Run a data-layer mutation with freshly loaded state, like the UI does. */
const withState = async <T>(account: Account, fn: (state: LibraryState) => Promise<T>) => fn(await loadState(account.db, account.uid));

const entryOf = (state: LibraryState, movie: MovieSnapshot) => state.library.find((e) => e.movieId === movie.movieId);

/** The stored shared index must equal computeSharedIndex() over the stored private docs. */
async function expectSharedIndexInSync(account: Account): Promise<SharedIndex> {
  const state = await loadState(account.db, account.uid);
  const shared = toSharedIndex(await getDoc(refs.sharedIndex(account.db, account.uid)));
  expect(shared).not.toBeNull();
  const { version, movies, lists } = shared!;
  expect({ version, movies, lists }).toEqual(computeSharedIndex(state.lists, state.library, state.privacy));
  expect(shared!.updatedAt).toBeInstanceOf(Timestamp);
  return shared!;
}

async function activityTypes(account: Account): Promise<ActivityType[]> {
  const snap = await getDocs(refs.activity(account.db, account.uid));
  return snap.docs.map(toActivity).filter(present).map((a) => a.type).sort();
}

const movie = (id: number, title: string, year: number): MovieSnapshot =>
  snapshotFromMovie({
    id,
    title,
    posterPath: `/${id}.jpg`,
    releaseDate: `${year}-06-01`,
    year,
    genreIds: [28, 878, 12, 14],
    voteAverage: 7.25,
    originalLanguage: "en",
  });

const matrix = movie(603, "The Matrix", 1999);
const alien = movie(348, "Alien", 1979);
const heat = movie(949, "Heat", 1995);
const up = movie(14160, "Up", 2009);
const jaws = movie(578, "Jaws", 1975);

/** Expected SharedMovie for a movie (list ids are stored sorted). */
const sharedMovie = (m: MovieSnapshot, listIds: string[], extra: Partial<SharedMovie> = {}): SharedMovie => ({
  t: m.title,
  p: m.posterPath,
  y: m.year,
  g: m.genreIds.slice(0, 3),
  l: [...listIds].sort(),
  ...extra,
});

async function caught(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error("Expected the promise to reject");
}

// ------------------------------------------------------------------ tests

describe("account setup", () => {
  test("setupAccount creates profile, username claim, private user doc, default Watchlist and shared index", async () => {
    const db = dbFor("alice");
    const profile = await setupAccount(db, {
      uid: "alice",
      email: "alice@example.com",
      displayName: "  Alice   Liddell ",
      username: "Alice_L",
      existing: null,
      hasLists: false,
    });
    const expected = {
      uid: "alice",
      username: "Alice_L",
      usernameLower: "alice_l",
      displayName: "Alice Liddell",
      displayNameLower: "alice liddell",
      bio: "",
      discoverable: true,
      allowFriendRequests: true,
    };
    expect(profile).toMatchObject(expected);

    const stored = toProfile(await getDoc(refs.profile(db, "alice")));
    expect(stored).toMatchObject(expected);
    expect(AVATAR_COLORS).toContain(stored!.avatarColor);
    expect(stored!.createdAt).toBeInstanceOf(Timestamp);

    expect((await getDoc(refs.username(db, "alice_l"))).data()).toMatchObject({ uid: "alice" });

    const user = toUserDoc(await getDoc(refs.user(db, "alice")));
    expect(user).toMatchObject({
      email: "alice@example.com",
      privacy: DEFAULT_PRIVACY,
      preferences: DEFAULT_PREFERENCES,
      schemaVersion: SCHEMA_VERSION,
      migratedAt: null,
    });
    expect(user!.createdAt).toBeInstanceOf(Timestamp);

    const account = { uid: "alice", db, profile };
    const state = await loadState(db, "alice");
    expect(state.lists).toHaveLength(1);
    expect(state.lists[0]).toMatchObject({ name: "Watchlist", description: "", visibility: "friends" });
    expect(state.library).toEqual([]);

    const shared = await expectSharedIndexInSync(account);
    expect(shared.movies).toEqual({});
    expect(Object.keys(shared.lists)).toEqual([state.lists[0].id]);
    expect(shared.lists[state.lists[0].id]).toMatchObject({ n: "Watchlist", d: "", c: 0 });
  });

  test("a second user cannot take the same username (case-insensitive)", async () => {
    await signUp("alice");
    const bobDb = dbFor("bob");
    const error = await caught(
      setupAccount(bobDb, { uid: "bob", email: "bob@example.com", displayName: "Bob", username: "ALICE", existing: null, hasLists: false }),
    );
    expect(error).toBeInstanceOf(UsernameTakenError);
    expect((await getDoc(refs.profile(bobDb, "bob"))).exists()).toBe(false);
    expect((await getDoc(refs.user(bobDb, "bob"))).exists()).toBe(false);
    expect(await adminGet("usernames/alice")).toMatchObject({ uid: "alice" });
  });

  test("setupAccountWithGeneratedUsername falls back to another username when taken", async () => {
    await signUp("alice");
    const bobDb = dbFor("bob");
    const profile = await setupAccountWithGeneratedUsername(bobDb, {
      uid: "bob",
      email: "bob@example.com",
      displayName: "Alice",
      existing: null,
      hasLists: false,
      preferredUsername: "alice",
    });
    expect(profile.username).toMatch(/^alice\d{4}$/);
    expect(await adminGet(`usernames/${profile.usernameLower}`)).toMatchObject({ uid: "bob" });
    expect(await adminGet("usernames/alice")).toMatchObject({ uid: "alice" });
    expect(toProfile(await getDoc(refs.profile(bobDb, "bob")))?.username).toBe(profile.username);

    // Without a collision the derived name is used as is.
    const carol = await setupAccountWithGeneratedUsername(dbFor("carol"), {
      uid: "carol",
      email: "carol@example.com",
      displayName: "Carol Danvers",
      existing: null,
      hasLists: false,
    });
    expect(carol.username).toBe("Carol_Danvers");
  });

  test("a new account records that it agreed to the community rules (the sign-up pages say so), however its username was chosen", async () => {
    await signUp("alice");
    expect((await adminGet("users/alice"))?.rulesAccepted).toBe(1);
    await setupAccountWithGeneratedUsername(dbFor("bob"), { uid: "bob", email: "bob@example.com", displayName: "Bob", existing: null, hasLists: false });
    expect((await adminGet("users/bob"))?.rulesAccepted).toBe(1);
    expect(toUserDoc(await getDoc(refs.user(dbFor("bob"), "bob")))?.rulesAccepted).toBe(COMMUNITY_RULES_VERSION);
  });

  test("acceptCommunityRules records the agreement on an account without it", async () => {
    const alice = await signUp("alice");
    // An account from before the community rules.
    await asAdmin((db) => updateDoc(doc(db, "users/alice"), { rulesAccepted: deleteField() }));
    expect(toUserDoc(await getDoc(refs.user(alice.db, "alice")))?.rulesAccepted).toBeNull();
    await acceptCommunityRules(alice.db, "alice");
    expect((await adminGet("users/alice"))?.rulesAccepted).toBe(1);
  });

  test("readRulesAccepted reads the version an account agreed to, null for an account without it", async () => {
    const alice = await signUp("alice");
    expect(await readRulesAccepted(alice.db, "alice")).toBe(COMMUNITY_RULES_VERSION);
    await asAdmin((db) => updateDoc(doc(db, "users/alice"), { rulesAccepted: deleteField() }));
    expect(await readRulesAccepted(alice.db, "alice")).toBeNull();
  });

  test("where the published database rules don't accept rulesAccepted yet, sign-up still sets the account up, without it", async () => {
    // The website deploys before the owner publishes the rules: until then,
    // production has these rules without rulesAccepted among the user doc's keys.
    const rules = readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8");
    expect(rules.match(/'rulesAccepted',\s*/g)).toHaveLength(2);
    const published = await initializeTestEnvironment({
      projectId: "demo-eyelevel-published",
      firestore: { rules: rules.replace(/'rulesAccepted',\s*/g, ""), host: "127.0.0.1", port: 8080 },
    });
    try {
      const db = published.authenticatedContext("alice", { email: "alice@example.com" }).firestore({ ignoreUndefinedProperties: true, merge: true }) as unknown as Firestore;
      const profile = await setupAccount(db, { uid: "alice", email: "alice@example.com", displayName: "Alice", username: "alice", existing: null, hasLists: false });
      expect(profile.username).toBe("alice");
      expect((await getDoc(refs.profile(db, "alice"))).exists()).toBe(true);
      const user = (await getDoc(refs.user(db, "alice"))).data();
      expect(user).toMatchObject({ email: "alice@example.com", schemaVersion: SCHEMA_VERSION });
      expect(user).not.toHaveProperty("rulesAccepted");
      // Agreeing later, before a first post, is refused there too (the app lets the post go ahead: src/lib/rulesGate.ts).
      expect(errorCode(await caught(acceptCommunityRules(db, "alice")))).toBe("permission-denied");
    } finally {
      await published.clearFirestore();
      await published.cleanup();
    }
  });

  test("legacy v1 migration imports the watchlist privately and leaves legacy fields untouched", async () => {
    const legacyWatchlist = [
      { id: 603, title: "The Matrix", poster_path: "/x.jpg", release_date: "1999-03-30", genre_ids: [28, 878], vote_average: 8.2 },
      { id: 603, title: "The Matrix", poster_path: "/x.jpg", release_date: "1999-03-30", genre_ids: [28, 878], vote_average: 8.2 },
      { garbage: true },
      { id: 550 },
      null,
      "not a movie",
    ];
    const legacy = { name: "Alice", watchlist: legacyWatchlist, friends: [{ id: "bob", name: "Bob" }] };
    await adminSet("users/alice", legacy);

    const db = dbFor("alice");
    const existing = toUserDoc(await getDoc(refs.user(db, "alice")));
    expect(existing?.schemaVersion).toBe(1);
    const profile = await setupAccount(db, {
      uid: "alice",
      email: "alice@example.com",
      displayName: "Alice",
      username: "alice",
      existing,
      hasLists: false,
    });

    const raw = (await getDoc(refs.user(db, "alice"))).data()!;
    expect(raw.name).toBe(legacy.name);
    expect(raw.watchlist).toEqual(legacy.watchlist);
    expect(raw.friends).toEqual(legacy.friends);
    expect(raw.schemaVersion).toBe(2);
    expect(raw.migratedAt).toBeInstanceOf(Timestamp);
    expect(raw.privacy).toEqual(DEFAULT_PRIVACY);
    // An account from before the community rules: it hasn't seen them, so it's asked before its first post.
    expect(raw).not.toHaveProperty("rulesAccepted");

    const state = await loadState(db, "alice");
    expect(state.lists).toHaveLength(1);
    const [list] = state.lists;
    expect(list).toMatchObject({ name: "Watchlist", visibility: "private", description: "Imported from your previous watchlist." });
    expect(await adminIds("users/alice/library")).toEqual(["603"]);
    expect(state.library).toHaveLength(1);
    expect(state.library[0]).toMatchObject({
      movieId: 603,
      title: "The Matrix",
      posterPath: "/x.jpg",
      releaseDate: "1999-03-30",
      year: 1999,
      genreIds: [28, 878],
      voteAverage: 8.2,
      listIds: [list.id],
      watched: false,
      rating: null,
    });

    // Imported data stays private until the user shares it.
    const shared = await expectSharedIndexInSync({ uid: "alice", db, profile });
    expect(shared.movies).toEqual({});
    expect(shared.lists).toEqual({});
  });

  test("a large legacy watchlist (> 400 movies) is imported across several batches", async () => {
    const watchlist = Array.from({ length: 905 }, (_, i) => ({
      id: i + 1,
      title: `Movie ${i + 1}`,
      poster_path: `/${i + 1}.jpg`,
      release_date: "2001-01-01",
      genre_ids: [18],
      vote_average: 6.5,
    }));
    await adminSet("users/alice", { name: "Alice", watchlist });
    const db = dbFor("alice");
    const existing = toUserDoc(await getDoc(refs.user(db, "alice")));
    const profile = await setupAccount(db, { uid: "alice", email: null, displayName: "Alice", username: "alice", existing, hasLists: false });
    expect((await getDocs(refs.library(db, "alice"))).size).toBe(905);
    expect(toUserDoc(await getDoc(refs.user(db, "alice")))).toMatchObject({ email: null, schemaVersion: SCHEMA_VERSION });
    const shared = await expectSharedIndexInSync({ uid: "alice", db, profile });
    expect(shared.movies).toEqual({});
  });

  test("non-ASCII text up to the app's length limits passes the rules (CJK, emoji)", async () => {
    const displayName = "山田".repeat(20); // 40 chars, 120 UTF-8 bytes
    const yamada = await signUp("yamada", { displayName });
    expect(toProfile(await getDoc(refs.profile(yamada.db, "yamada")))?.displayName).toBe(displayName);

    const emojiName = "😀".repeat(20); // 40 UTF-16 code units, 80 UTF-8 bytes
    const bio = `${"日本語".repeat(53)}あ`; // 160 chars
    await updateProfile(yamada.db, yamada.profile, { displayName: emojiName, bio });
    expect(toProfile(await getDoc(refs.profile(yamada.db, "yamada")))).toMatchObject({ displayName: emojiName, bio });

    const listName = "映画".repeat(30); // 60 chars
    const listId = await withState(yamada, (s) =>
      createList(yamada.db, "yamada", s, { name: listName, description: "説明".repeat(140), visibility: "friends" }),
    );
    await withState(yamada, (s) => setMovieLists(yamada.db, "yamada", s, movie(129, "千と千尋の神隠し".repeat(37), 2001), [listId]));
    const shared = await expectSharedIndexInSync(yamada);
    expect(shared.lists[listId]).toMatchObject({ n: listName, c: 1 });
  });
});

describe("lists", () => {
  test("createList / updateList / deleteList keep the shared index in sync with list visibility", async () => {
    const alice = await signUp("alice");
    const { db, uid } = alice;
    const watchlistId = (await loadState(db, uid)).lists[0].id;

    // A private list never shows up in the shared index.
    const secretId = await withState(alice, (s) => createList(db, uid, s, { name: "Secret", visibility: "private" }));
    let shared = await expectSharedIndexInSync(alice);
    expect(Object.keys(shared.lists)).toEqual([watchlistId]);

    // A friends list does.
    const favesId = await withState(alice, (s) =>
      createList(db, uid, s, { name: "Faves", description: "All-time favourites", visibility: "friends" }),
    );
    shared = await expectSharedIndexInSync(alice);
    expect(Object.keys(shared.lists).sort()).toEqual([watchlistId, favesId].sort());
    expect(shared.lists[favesId]).toMatchObject({ n: "Faves", d: "All-time favourites", c: 0 });

    await withState(alice, (s) => setMovieLists(db, uid, s, matrix, [watchlistId, secretId]));
    await withState(alice, (s) => setMovieLists(db, uid, s, alien, [secretId]));
    await withState(alice, (s) => setMovieLists(db, uid, s, heat, [secretId]));
    await withState(alice, (s) => setWatched(db, uid, s, heat, true));
    await withState(alice, (s) => setMovieLists(db, uid, s, up, [secretId]));
    await withState(alice, (s) => setRating(db, uid, s, up, 4));
    await withState(alice, (s) => setMovieLists(db, uid, s, jaws, [favesId]));

    shared = await expectSharedIndexInSync(alice);
    expect(shared.movies).toEqual({
      [matrix.movieId]: sharedMovie(matrix, [watchlistId]),
      [heat.movieId]: sharedMovie(heat, [], { w: true }),
      [up.movieId]: sharedMovie(up, [], { r: 4 }),
      [jaws.movieId]: sharedMovie(jaws, [favesId]),
    });
    expect(shared.lists[watchlistId].c).toBe(1);
    expect(shared.lists[favesId].c).toBe(1);
    expect(JSON.stringify(shared)).not.toContain(secretId);
    expect(JSON.stringify(shared)).not.toContain("Secret");
    expect(JSON.stringify(shared)).not.toContain("Alien");

    // Rename + make it friends-visible: it and its movies appear.
    await withState(alice, (s) => updateList(db, uid, s, secretId, { name: "Top Secret", visibility: "friends" }));
    let state = await loadState(db, uid);
    expect(state.lists.find((l) => l.id === secretId)).toMatchObject({ name: "Top Secret", visibility: "friends" });
    shared = await expectSharedIndexInSync(alice);
    expect(shared.lists[secretId]).toMatchObject({ n: "Top Secret", d: "", c: 4 });
    expect(shared.movies[alien.movieId]).toEqual(sharedMovie(alien, [secretId]));
    expect(shared.movies[matrix.movieId].l).toEqual([watchlistId, secretId].sort());

    // Make another list private: it and its movies disappear.
    await withState(alice, (s) => updateList(db, uid, s, favesId, { name: "Faves", description: "All-time favourites", visibility: "private" }));
    shared = await expectSharedIndexInSync(alice);
    expect(shared.lists[favesId]).toBeUndefined();
    expect(shared.movies[jaws.movieId]).toBeUndefined();

    // Delete the (friends-visible) Top Secret list.
    await withState(alice, (s) => deleteList(db, uid, s, secretId));
    state = await loadState(db, uid);
    expect(state.lists.map((l) => l.id).sort()).toEqual([watchlistId, favesId].sort());
    expect(entryOf(state, alien)).toBeUndefined(); // only in the deleted list
    expect(entryOf(state, matrix)?.listIds).toEqual([watchlistId]); // keeps its other list
    expect(entryOf(state, heat)).toMatchObject({ listIds: [], watched: true }); // watched: kept
    expect(entryOf(state, up)).toMatchObject({ listIds: [], rating: 4 }); // rated: kept
    expect(entryOf(state, jaws)?.listIds).toEqual([favesId]);

    shared = await expectSharedIndexInSync(alice);
    expect(shared.lists).toEqual({ [watchlistId]: expect.objectContaining({ n: "Watchlist", c: 1 }) });
    expect(shared.movies).toEqual({
      [matrix.movieId]: sharedMovie(matrix, [watchlistId]),
      [heat.movieId]: sharedMovie(heat, [], { w: true }),
      [up.movieId]: sharedMovie(up, [], { r: 4 }),
    });
    expect(JSON.stringify(shared)).not.toContain(secretId);

    const types = await activityTypes(alice);
    expect(types.filter((t) => t === "list_created")).toHaveLength(2);
    expect(types.filter((t) => t === "list_updated")).toHaveLength(2);
    expect(types.filter((t) => t === "list_deleted")).toHaveLength(1);
  });

  test("deleteList processes a list with more than 450 movies in chunks", async () => {
    const alice = await signUp("alice");
    const { db, uid } = alice;
    const watchlistId = (await loadState(db, uid)).lists[0].id;
    const bigId = await withState(alice, (s) => createList(db, uid, s, { name: "Big", visibility: "friends" }));
    // Seed 460 entries directly: odd ids only in Big, even ids also in Watchlist.
    await asAdmin(async (adminDb) => {
      const batch = writeBatch(adminDb);
      for (let id = 1; id <= 460; id++) {
        batch.set(doc(adminDb, `users/alice/library/${id}`), {
          movieId: id,
          title: `Movie ${id}`,
          posterPath: null,
          releaseDate: null,
          year: null,
          genreIds: [],
          voteAverage: 0,
          originalLanguage: null,
          listIds: id % 2 ? [bigId] : [bigId, watchlistId],
          watched: false,
          watchedAt: null,
          rating: null,
          ratedAt: null,
          addedAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });
      }
      await batch.commit();
    });
    await withState(alice, (s) => syncSharedIndex(db, uid, s));

    await withState(alice, (s) => deleteList(db, uid, s, bigId));

    const state = await loadState(db, uid);
    expect(state.lists.map((l) => l.id)).toEqual([watchlistId]);
    expect(state.library).toHaveLength(230);
    expect(state.library.every((e) => e.movieId % 2 === 0 && e.listIds.join() === watchlistId)).toBe(true);
    const shared = await expectSharedIndexInSync(alice);
    expect(shared.lists).toEqual({ [watchlistId]: expect.objectContaining({ c: 230 }) });
    expect(Object.keys(shared.movies)).toHaveLength(230);
  });

  test("createList with a movie bumps and logs the other lists the movie joins or leaves", async () => {
    const alice = await signUp("alice");
    const { db, uid } = alice;
    const watchlistId = (await loadState(db, uid)).lists[0].id;
    const privateId = await withState(alice, (s) => createList(db, uid, s, { name: "Private", visibility: "private" }));
    const favesId = await withState(alice, (s) => createList(db, uid, s, { name: "Faves", visibility: "friends" }));
    await withState(alice, (s) => setMovieLists(db, uid, s, matrix, [watchlistId, privateId]));
    await clearActivity(db, uid);
    const before = await loadState(db, uid);

    // Keep Watchlist, join Faves, leave Private, and add to the new list.
    const scifiId = await createList(db, uid, before, { name: "Sci-fi", visibility: "friends" }, { movie: matrix, listIds: [watchlistId, favesId] });

    const after = await loadState(db, uid);
    const listOf = (state: LibraryState, id: string) => state.lists.find((l) => l.id === id)!;
    const now = listOf(after, scifiId).createdAt!;
    expect(entryOf(after, matrix)?.listIds).toEqual([watchlistId, favesId, scifiId]);
    // Lists the movie joined or left get the batch's timestamp; Watchlist is untouched.
    expect(listOf(after, favesId).updatedAt!.isEqual(now)).toBe(true);
    expect(listOf(after, privateId).updatedAt!.isEqual(now)).toBe(true);
    expect(listOf(after, watchlistId).updatedAt!.isEqual(listOf(before, watchlistId).updatedAt!)).toBe(true);

    const activity = (await getDocs(refs.activity(db, uid))).docs.map(toActivity).filter(present);
    expect(activity.map((a) => `${a.type} ${a.listName}`).sort()).toEqual(["added Faves", "added Sci-fi", "list_created Sci-fi", "removed Private"]);
    expect(activity.filter((a) => a.type !== "list_created").every((a) => a.movieId === matrix.movieId && a.title === matrix.title)).toBe(true);

    const shared = await expectSharedIndexInSync(alice);
    expect(shared.movies[matrix.movieId]).toEqual(sharedMovie(matrix, [watchlistId, favesId, scifiId]));
    expect(shared.lists[favesId]).toMatchObject({ c: 1, u: now.toMillis() });
    expect(JSON.stringify(shared)).not.toContain(privateId);
  });

  test("createList with a movie (5-arg form) creates the list and adds the movie in one batch", async () => {
    const alice = await signUp("alice");
    const { db, uid } = alice;
    const watchlistId = (await loadState(db, uid)).lists[0].id;
    const privateId = await withState(alice, (s) => createList(db, uid, s, { name: "Private", visibility: "private" }));
    await withState(alice, (s) => setMovieLists(db, uid, s, matrix, [watchlistId, privateId]));
    await withState(alice, (s) => setRating(db, uid, s, matrix, 5));

    const scifiId = await withState(alice, (s) =>
      createList(db, uid, s, { name: "Sci-fi", visibility: "friends" }, { movie: matrix, listIds: [watchlistId, privateId, "no-such-list"] }),
    );

    let state = await loadState(db, uid);
    expect(state.lists.find((l) => l.id === scifiId)).toMatchObject({ name: "Sci-fi", visibility: "friends" });
    // The given (known) list ids are kept, the new list is added, the rating survives.
    expect(entryOf(state, matrix)).toMatchObject({ listIds: [watchlistId, privateId, scifiId], rating: 5 });

    let shared = await expectSharedIndexInSync(alice);
    expect(shared.lists[scifiId]).toMatchObject({ n: "Sci-fi", d: "", c: 1 });
    expect(shared.lists[watchlistId]).toMatchObject({ c: 1 });
    expect(shared.movies[matrix.movieId]).toEqual(sharedMovie(matrix, [watchlistId, scifiId], { r: 5 }));
    expect(JSON.stringify(shared)).not.toContain(privateId);

    // A movie that is not in the library yet.
    const docsId = await withState(alice, (s) =>
      createList(db, uid, s, { name: "Classics", visibility: "friends" }, { movie: alien, listIds: [] }),
    );
    state = await loadState(db, uid);
    expect(entryOf(state, alien)).toMatchObject({ listIds: [docsId], watched: false, rating: null });
    shared = await expectSharedIndexInSync(alice);
    expect(shared.movies[alien.movieId]).toEqual(sharedMovie(alien, [docsId]));
    expect(shared.lists[docsId]).toMatchObject({ n: "Classics", c: 1 });

    const activity = (await getDocs(refs.activity(db, uid))).docs.map(toActivity).filter(present);
    expect(activity).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "list_created", listId: scifiId, listName: "Sci-fi" }),
        expect.objectContaining({ type: "added", listId: scifiId, listName: "Sci-fi", movieId: matrix.movieId, title: matrix.title }),
        expect.objectContaining({ type: "added", listId: docsId, movieId: alien.movieId }),
      ]),
    );
  });
});

describe("movies", () => {
  test("setMovieLists adds and removes; an entry with no lists, watched or rating is deleted", async () => {
    const alice = await signUp("alice");
    const { db, uid } = alice;
    const watchlistId = (await loadState(db, uid)).lists[0].id;
    const favesId = await withState(alice, (s) => createList(db, uid, s, { name: "Faves", visibility: "friends" }));

    await withState(alice, (s) => setMovieLists(db, uid, s, matrix, [watchlistId]));
    let state = await loadState(db, uid);
    expect(entryOf(state, matrix)).toMatchObject({ ...matrix, listIds: [watchlistId], watched: false, rating: null });
    expect(entryOf(state, matrix)?.addedAt).toBeInstanceOf(Timestamp);
    let shared = await expectSharedIndexInSync(alice);
    expect(shared.movies[matrix.movieId]).toEqual(sharedMovie(matrix, [watchlistId]));

    await withState(alice, (s) => setMovieLists(db, uid, s, matrix, [watchlistId, favesId]));
    state = await loadState(db, uid);
    expect(entryOf(state, matrix)?.listIds).toEqual([watchlistId, favesId]);
    shared = await expectSharedIndexInSync(alice);
    expect(shared.movies[matrix.movieId].l).toEqual([watchlistId, favesId].sort());
    expect(shared.lists[favesId].c).toBe(1);

    await withState(alice, (s) => setMovieLists(db, uid, s, matrix, [favesId]));
    state = await loadState(db, uid);
    expect(entryOf(state, matrix)?.listIds).toEqual([favesId]);
    shared = await expectSharedIndexInSync(alice);
    expect(shared.lists[watchlistId].c).toBe(0);

    await withState(alice, (s) => setMovieLists(db, uid, s, matrix, []));
    expect((await getDoc(refs.libraryEntry(db, uid, matrix.movieId))).exists()).toBe(false);
    shared = await expectSharedIndexInSync(alice);
    expect(shared.movies).toEqual({});

    // Unknown list ids are ignored (no-op, nothing written).
    await withState(alice, (s) => setMovieLists(db, uid, s, matrix, ["no-such-list"]));
    expect((await getDoc(refs.libraryEntry(db, uid, matrix.movieId))).exists()).toBe(false);

    const types = await activityTypes(alice);
    expect(types.filter((t) => t === "added")).toHaveLength(2);
    expect(types.filter((t) => t === "removed")).toHaveLength(2);
  });

  test("setWatched and setRating (including rating = null) write valid entries", async () => {
    const alice = await signUp("alice");
    const { db, uid } = alice;
    const watchlistId = (await loadState(db, uid)).lists[0].id;

    await withState(alice, (s) => setWatched(db, uid, s, alien, true));
    let state = await loadState(db, uid);
    expect(entryOf(state, alien)).toMatchObject({ listIds: [], watched: true });
    expect(entryOf(state, alien)?.watchedAt).toBeInstanceOf(Timestamp);
    let shared = await expectSharedIndexInSync(alice);
    expect(shared.movies[alien.movieId]).toEqual(sharedMovie(alien, [], { w: true }));

    await withState(alice, (s) => setWatched(db, uid, s, alien, false));
    expect((await getDoc(refs.libraryEntry(db, uid, alien.movieId))).exists()).toBe(false);
    await expectSharedIndexInSync(alice);

    await withState(alice, (s) => setMovieLists(db, uid, s, heat, [watchlistId]));
    await withState(alice, (s) => setRating(db, uid, s, heat, 4));
    state = await loadState(db, uid);
    expect(entryOf(state, heat)).toMatchObject({ listIds: [watchlistId], rating: 4 });
    expect(entryOf(state, heat)?.ratedAt).toBeInstanceOf(Timestamp);
    shared = await expectSharedIndexInSync(alice);
    expect(shared.movies[heat.movieId]).toEqual(sharedMovie(heat, [watchlistId], { r: 4 }));

    await withState(alice, (s) => setRating(db, uid, s, heat, null));
    state = await loadState(db, uid);
    expect(entryOf(state, heat)).toMatchObject({ listIds: [watchlistId], rating: null, ratedAt: null });
    shared = await expectSharedIndexInSync(alice);
    expect(shared.movies[heat.movieId]).toEqual(sharedMovie(heat, [watchlistId]));

    await withState(alice, (s) => setRating(db, uid, s, up, 5));
    shared = await expectSharedIndexInSync(alice);
    expect(shared.movies[up.movieId]).toEqual(sharedMovie(up, [], { r: 5 }));
    await withState(alice, (s) => setRating(db, uid, s, up, null));
    expect((await getDoc(refs.libraryEntry(db, uid, up.movieId))).exists()).toBe(false);
    await expectSharedIndexInSync(alice);

    expect(await caught(withState(alice, (s) => setRating(db, uid, s, up, 6)))).toBeInstanceOf(LibraryError);

    const activity = (await getDocs(refs.activity(db, uid))).docs.map(toActivity).filter(present);
    expect(activity).toEqual(expect.arrayContaining([expect.objectContaining({ type: "rated", movieId: heat.movieId, rating: 4 })]));
    expect(await activityTypes(alice)).toEqual(
      expect.arrayContaining<ActivityType>(["watched", "unwatched", "rated", "unrated", "added"]),
    );

    await clearActivity(db, uid);
    expect(await activityTypes(alice)).toEqual([]);
  });

  test("with privacy.shareRatings = false the shared index has no ratings (shareWatched = false hides watched)", async () => {
    const alice = await signUp("alice");
    const { db, uid } = alice;
    const watchlistId = (await loadState(db, uid)).lists[0].id;
    await withState(alice, (s) => setMovieLists(db, uid, s, heat, [watchlistId]));
    await withState(alice, (s) => setRating(db, uid, s, heat, 3));
    await withState(alice, (s) => setWatched(db, uid, s, heat, true));
    await withState(alice, (s) => setRating(db, uid, s, up, 5)); // rated only
    await withState(alice, (s) => setWatched(db, uid, s, alien, true)); // watched only

    let shared = await expectSharedIndexInSync(alice);
    expect(shared.movies).toEqual({
      [heat.movieId]: sharedMovie(heat, [watchlistId], { w: true, r: 3 }),
      [up.movieId]: sharedMovie(up, [], { r: 5 }),
      [alien.movieId]: sharedMovie(alien, [], { w: true }),
    });

    await updatePrivacy(db, uid, { shareWatched: true, shareRatings: false });
    let state = await loadState(db, uid);
    expect(state.privacy).toEqual({ shareWatched: true, shareRatings: false });
    await syncSharedIndex(db, uid, state);
    shared = await expectSharedIndexInSync(alice);
    expect(Object.values(shared.movies).filter((m) => "r" in m)).toEqual([]);
    expect(shared.movies).toEqual({
      [heat.movieId]: sharedMovie(heat, [watchlistId], { w: true }),
      [alien.movieId]: sharedMovie(alien, [], { w: true }),
    });

    // Later mutations respect the setting too.
    await withState(alice, (s) => setRating(db, uid, s, heat, 5));
    shared = await expectSharedIndexInSync(alice);
    expect(Object.values(shared.movies).filter((m) => "r" in m)).toEqual([]);

    await updatePrivacy(db, uid, { shareWatched: false, shareRatings: false });
    state = await loadState(db, uid);
    await syncSharedIndex(db, uid, state);
    shared = await expectSharedIndexInSync(alice);
    expect(shared.movies).toEqual({ [heat.movieId]: sharedMovie(heat, [watchlistId]) });
  });
});

describe("profile edits", () => {
  test("updateProfile edits fields and moves the username claim", async () => {
    const alice = await signUp("alice", { displayName: "Alice" });
    const { db } = alice;
    await updateProfile(db, alice.profile, {
      displayName: "  Alice  Liddell ",
      bio: "Film nerd.\n\n\n\nHi",
      avatarColor: AVATAR_COLORS[2],
      discoverable: false,
      allowFriendRequests: false,
    });
    let profile = toProfile(await getDoc(refs.profile(db, "alice")))!;
    expect(profile).toMatchObject({
      displayName: "Alice Liddell",
      displayNameLower: "alice liddell",
      bio: "Film nerd.\n\nHi",
      avatarColor: AVATAR_COLORS[2],
      discoverable: false,
      allowFriendRequests: false,
      username: "alice",
    });

    await updateProfile(db, profile, { username: "Alice_W" });
    profile = toProfile(await getDoc(refs.profile(db, "alice")))!;
    expect(profile).toMatchObject({ username: "Alice_W", usernameLower: "alice_w" });
    expect(await adminGet("usernames/alice_w")).toMatchObject({ uid: "alice" });
    expect(await adminGet("usernames/alice")).toBeUndefined();

    // The released name can be taken by someone else, and is then unavailable to alice.
    await signUp("bob", { username: "alice" });
    expect(await caught(updateProfile(db, profile, { username: "ALICE" }))).toBeInstanceOf(UsernameTakenError);

    // A case-only change keeps the same claim.
    await updateProfile(db, profile, { username: "alice_W" });
    expect(toProfile(await getDoc(refs.profile(db, "alice")))).toMatchObject({ username: "alice_W", usernameLower: "alice_w" });
    expect(await adminGet("usernames/alice_w")).toMatchObject({ uid: "alice" });
  });

  test("updateStreaming stores de-duplicated services and keeps them private to the account", async () => {
    const alice = await signUp("alice");
    expect(toUserDoc(await getDoc(refs.user(alice.db, "alice")))?.streaming).toBeNull();
    await updateStreaming(alice.db, "alice", { region: "US", services: [8, 8, 258, 0, 1.5, ...Array.from({ length: 30 }, (_, i) => 1000 + i)] });
    const saved = toUserDoc(await getDoc(refs.user(alice.db, "alice")))?.streaming;
    expect(saved?.region).toBe("US");
    expect(saved?.services.slice(0, 3)).toEqual([8, 258, 1000]);
    expect(saved?.services).toHaveLength(LIMITS.streamingServices);
    await updateStreaming(alice.db, "alice", { region: "GB", services: [] });
    expect(toUserDoc(await getDoc(refs.user(alice.db, "alice")))?.streaming).toEqual({ region: "GB", services: [] });
    await expect(updateStreaming(alice.db, "alice", { region: "gb", services: [] })).rejects.toThrow("Choose a country.");
  });

  test("updatePreferences stores sanitized preferences", async () => {
    const alice = await signUp("alice");
    await updatePreferences(alice.db, "alice", {
      favoriteGenres: [28, 28, 12, 1.5, 16, 35, 80, 99, 18, 10751, 14, 36, 27],
      preferredLanguage: "en",
    });
    expect(toUserDoc(await getDoc(refs.user(alice.db, "alice")))?.preferences).toEqual({
      favoriteGenres: [28, 12, 16, 35, 80, 99, 18, 10751, 14, 36],
      preferredLanguage: "en",
    });
    await updatePreferences(alice.db, "alice", { favoriteGenres: [], preferredLanguage: "English" });
    expect(toUserDoc(await getDoc(refs.user(alice.db, "alice")))?.preferences).toEqual({ favoriteGenres: [], preferredLanguage: null });
  });
});

describe("friends", () => {
  test("send, duplicate send, and auto-accept when the other user sends back", async () => {
    const alice = await signUp("alice");
    const bob = await signUp("bob");

    await expect(sendFriendRequest(alice.db, "alice", "bob")).resolves.toBe("sent");
    const request = toFriendRequest(await getDoc(refs.friendRequest(bob.db, "alice_bob")));
    expect(request).toMatchObject({ from: "alice", to: "bob" });
    expect(request!.createdAt).toBeInstanceOf(Timestamp);
    const incoming = await getDocs(query(refs.friendRequests(bob.db), where("to", "==", "bob")));
    expect(incoming.docs.map((d) => d.id)).toEqual(["alice_bob"]);
    const outgoing = await getDocs(query(refs.friendRequests(alice.db), where("from", "==", "alice")));
    expect(outgoing.docs.map((d) => d.id)).toEqual(["alice_bob"]);

    const duplicate = await caught(sendFriendRequest(alice.db, "alice", "bob"));
    expect(duplicate).toBeInstanceOf(FriendError);
    expect(duplicate.message).toMatch(/already sent/);
    expect(await caught(sendFriendRequest(alice.db, "alice", "alice"))).toBeInstanceOf(FriendError);

    await expect(sendFriendRequest(bob.db, "bob", "alice")).resolves.toBe("accepted");
    expect(toFriendship(await getDoc(refs.friendship(alice.db, "alice_bob")))).toMatchObject({
      members: ["alice", "bob"],
      requestedBy: "alice",
    });
    expect(await adminIds("friendRequests")).toEqual([]);
    expect(await activityTypes(bob)).toContain("friend_added");
    for (const account of [alice, bob]) {
      const mine = await getDocs(query(refs.friendships(account.db), where("members", "array-contains", account.uid)));
      expect(mine.docs.map((d) => d.id)).toEqual(["alice_bob"]);
    }

    const again = await caught(sendFriendRequest(alice.db, "alice", "bob"));
    expect(again).toBeInstanceOf(FriendError);
    expect(again.message).toMatch(/already friends/);
  });

  test("after acceptFriendRequest a friend reads only the shared index; removeFriend revokes it", async () => {
    const alice = await signUp("alice");
    const bob = await signUp("bob");
    const watchlistId = (await loadState(alice.db, "alice")).lists[0].id;
    const privateId = await withState(alice, (s) => createList(alice.db, "alice", s, { name: "Guilty pleasures", visibility: "private" }));
    await withState(alice, (s) => setMovieLists(alice.db, "alice", s, matrix, [watchlistId]));
    await withState(alice, (s) => setMovieLists(alice.db, "alice", s, alien, [privateId]));

    await sendFriendRequest(alice.db, "alice", "bob");
    await assertFails(getDoc(refs.sharedIndex(bob.db, "alice"))); // a pending request is not a friendship
    await acceptFriendRequest(bob.db, "bob", "alice");
    expect(await adminIds("friendRequests")).toEqual([]);

    const shared = toSharedIndex(await assertSucceeds(getDoc(refs.sharedIndex(bob.db, "alice"))));
    expect(Object.keys(shared!.lists)).toEqual([watchlistId]);
    expect(shared!.movies).toEqual({ [matrix.movieId]: sharedMovie(matrix, [watchlistId]) });
    expect(JSON.stringify(shared)).not.toContain("Guilty pleasures");
    expect(JSON.stringify(shared)).not.toContain(privateId);
    await assertSucceeds(getDoc(refs.sharedIndex(alice.db, "bob"))); // works both ways

    // Everything else stays private, even to a friend.
    await assertFails(getDocs(refs.library(bob.db, "alice")));
    await assertFails(getDoc(refs.libraryEntry(bob.db, "alice", matrix.movieId)));
    await assertFails(getDocs(refs.watchlists(bob.db, "alice")));
    await assertFails(getDoc(refs.watchlist(bob.db, "alice", watchlistId)));
    await assertFails(getDocs(refs.activity(bob.db, "alice")));
    await assertFails(getDoc(refs.user(bob.db, "alice")));

    await removeFriend(alice.db, "alice", "bob");
    expect(await adminIds("friendships")).toEqual([]);
    await assertFails(getDoc(refs.sharedIndex(bob.db, "alice")));
    await assertFails(getDoc(refs.sharedIndex(alice.db, "bob")));
  });

  test("acceptFriendRequest also removes the accepter's own crossing request", async () => {
    const alice = await signUp("alice");
    const bob = await signUp("bob");
    await sendFriendRequest(alice.db, "alice", "bob");
    // Requests that crossed in flight (the rules reject the second one, so seed it).
    await adminSet("friendRequests/bob_alice", { from: "bob", to: "alice", createdAt: Timestamp.now() });
    await acceptFriendRequest(bob.db, "bob", "alice");
    expect(await adminIds("friendRequests")).toEqual([]);
    expect(await adminIds("friendships")).toEqual(["alice_bob"]);
  });

  test("declineFriendRequest and cancelFriendRequest delete the pending request", async () => {
    const alice = await signUp("alice");
    const bob = await signUp("bob");
    await sendFriendRequest(alice.db, "alice", "bob");
    await declineFriendRequest(bob.db, "bob", "alice");
    expect(await adminIds("friendRequests")).toEqual([]);

    await expect(sendFriendRequest(alice.db, "alice", "bob")).resolves.toBe("sent");
    await cancelFriendRequest(alice.db, "alice", "bob");
    expect(await adminIds("friendRequests")).toEqual([]);
    expect(await adminIds("friendships")).toEqual([]);
  });

  test("cancel, decline and removeFriend resolve when the doc is already gone", async () => {
    const alice = await signUp("alice");
    const bob = await signUp("bob");

    // alice cancels after bob already accepted: a no-op, the friendship stays.
    await sendFriendRequest(alice.db, "alice", "bob");
    await acceptFriendRequest(bob.db, "bob", "alice");
    await expect(cancelFriendRequest(alice.db, "alice", "bob")).resolves.toBeUndefined();
    expect(await adminIds("friendships")).toEqual(["alice_bob"]);

    // Both remove the friendship (or a double tap).
    await removeFriend(alice.db, "alice", "bob");
    await expect(removeFriend(bob.db, "bob", "alice")).resolves.toBeUndefined();
    await expect(removeFriend(alice.db, "alice", "bob")).resolves.toBeUndefined();
    expect(await adminIds("friendships")).toEqual([]);

    // bob declines after alice already cancelled.
    await sendFriendRequest(alice.db, "alice", "bob");
    await cancelFriendRequest(alice.db, "alice", "bob");
    await expect(declineFriendRequest(bob.db, "bob", "alice")).resolves.toBeUndefined();
    expect(await adminIds("friendRequests")).toEqual([]);
  });

  test("a user who turned off friend requests cannot be sent one", async () => {
    const alice = await signUp("alice");
    const bob = await signUp("bob");
    await updateProfile(bob.db, bob.profile, { allowFriendRequests: false });
    expect(await caught(sendFriendRequest(alice.db, "alice", "bob"))).toBeInstanceOf(FriendError);
    expect(await adminIds("friendRequests")).toEqual([]);
  });
});

describe("searchProfiles", () => {
  test("finds discoverable profiles by username or display-name prefix, excluding the caller", async () => {
    const alice = await signUp("alice", { username: "alice", displayName: "Alice Liddell" });
    await signUp("frank", { username: "AliBaba", displayName: "Frank" });
    await signUp("carol", { username: "carol", displayName: "Alicia Keys" });
    const dave = await signUp("dave", { username: "alistair", displayName: "Dave" });
    await updateProfile(dave.db, dave.profile, { discoverable: false });
    const bob = await signUp("bob", { username: "bob", displayName: "Bob" });

    // Username matches first, then display-name matches; case-insensitive; "@" ignored.
    expect((await searchProfiles(alice.db, "@ALI", "alice")).map((p) => p.uid)).toEqual(["frank", "carol"]);
    expect((await searchProfiles(bob.db, "ali", "bob")).map((p) => p.uid)).toEqual(["alice", "frank", "carol"]);
    expect((await searchProfiles(bob.db, "ALICIA", "bob")).map((p) => p.uid)).toEqual(["carol"]);
    // dave is not discoverable.
    expect(await searchProfiles(bob.db, "alis", "bob")).toEqual([]);
    expect(await searchProfiles(bob.db, "dave", "bob")).toEqual([]);
    expect(await searchProfiles(bob.db, "a", "bob")).toEqual([]);
    expect(await searchProfiles(bob.db, "zz", "bob")).toEqual([]);
  });
});

describe("blocking and reporting", () => {
  /** alice and bob are friends; alice has asked carol; bob and carol are friends and bob has commented on alice's and carol's entries. */
  async function setUp() {
    const [alice, bob, carol, eve] = await Promise.all(["alice", "bob", "carol", "eve"].map((u) => signUp(u)));
    await adminSet("editors/eve", { name: "eve" });
    await sendFriendRequest(alice.db, "alice", "bob");
    await acceptFriendRequest(bob.db, "bob", "alice");
    await sendFriendRequest(carol.db, "carol", "bob");
    await acceptFriendRequest(bob.db, "bob", "carol");
    await sendFriendRequest(alice.db, "alice", "carol");
    const log1 = await withState(alice, (st) => logFilm(alice.db, "alice", st, matrix, { review: "Whoa." }));
    const log2 = await withState(alice, (st) => logFilm(alice.db, "alice", st, heat, { review: "Cool." }));
    const carolLog = await withState(carol, (st) => logFilm(carol.db, "carol", st, up, { review: "Lovely." }));
    await addComment(bob.db, "alice", log1, "bob", "one");
    await addComment(bob.db, "alice", log2, "bob", "two");
    await addComment(bob.db, "carol", carolLog, "bob", "three");
    return { alice, bob, carol, eve, log1, log2, carolLog };
  }

  const commentTexts = (path: string) => asAdmin(async (db) => (await getDocs(collection(db, path))).docs.map((d) => d.data().text).sort());

  test("blocking ends the friendship and deletes their comments on your entries only", async () => {
    const { alice, bob, log1, log2, carolLog } = await setUp();
    await blockPerson(alice.db, "alice", "bob");
    expect(await adminIds("friendships")).toEqual(["bob_carol"]);
    expect(await adminGet("users/alice/blocked/bob")).toEqual({ createdAt: expect.any(Timestamp) });
    expect(await commentTexts(`users/alice/diary/${log1}/comments`)).toEqual([]);
    expect(await commentTexts(`users/alice/diary/${log2}/comments`)).toEqual([]);
    expect(await commentTexts(`users/carol/diary/${carolLog}/comments`)).toEqual(["three"]);
    // Refused as if alice didn't take requests, so it doesn't give the block away...
    await expect(sendFriendRequest(bob.db, "bob", "alice")).rejects.toMatchObject({ name: "FriendError", message: "alice isn't accepting friend requests." });
    // ...while other refusals read as before.
    expect(friendlyError(await caught(addComment(bob.db, "alice", log1, "bob", "hello?")))).toBe("You don't have permission to do that.");
  });

  test("if deleting their comments fails, nothing is blocked, and blocking again works once it can", async () => {
    const { alice, carolLog, log1 } = await setUp();
    // A comment alice's app finds among bob's but can't delete (it isn't on her entry): the
    // clean-up fails, as it would while the database's index for it is still being built.
    const stray = `users/carol/diary/${carolLog}/comments/stray`;
    await adminSet(stray, { author: "bob", entryOwner: "alice", text: "stray", createdAt: Timestamp.now() });
    expect(errorCode(await caught(blockPerson(alice.db, "alice", "bob")))).toBe("permission-denied");
    expect(await adminIds("users/alice/blocked")).toEqual([]);
    expect(await adminIds("friendships")).toEqual(["alice_bob", "bob_carol"]);
    expect(await commentTexts(`users/alice/diary/${log1}/comments`)).toEqual(["one"]);

    await asAdmin((db) => deleteDoc(doc(db, stray)));
    await blockPerson(alice.db, "alice", "bob");
    expect(await adminIds("users/alice/blocked")).toEqual(["bob"]);
    expect(await adminIds("friendships")).toEqual(["bob_carol"]);
    expect(await commentTexts(`users/alice/diary/${log1}/comments`)).toEqual([]);
  });

  test("a comment they post while the block is being written goes too", async () => {
    const { alice, bob, log1 } = await setUp();
    // The data layer reaches Firestore through the SDK registered in src/lib/firebaseSdk.ts.
    // Bob's comment lands after alice's app has deleted his comments, before the block is written.
    const sdk = firebaseSdk();
    const realGetDoc = sdk.firestore.getDoc;
    const getDocJustInTime = (async (ref: DocumentReference) => {
      if (ref.path === "users/alice/blocked/bob") await addComment(bob.db, "alice", log1, "bob", "just in time");
      return realGetDoc(ref);
    }) as typeof realGetDoc;
    registerFirebaseSdk({ ...sdk, firestore: { ...sdk.firestore, getDoc: getDocJustInTime } });
    try {
      await blockPerson(alice.db, "alice", "bob");
    } finally {
      registerFirebaseSdk(sdk);
    }
    expect(await adminIds("users/alice/blocked")).toEqual(["bob"]);
    expect(await commentTexts(`users/alice/diary/${log1}/comments`)).toEqual([]);
  });

  test("blocking someone who has a pending request with you deletes it", async () => {
    const { alice } = await setUp();
    await blockPerson(alice.db, "alice", "carol");
    expect(await adminIds("friendRequests")).toEqual([]);
    expect(await adminIds("users/alice/blocked")).toEqual(["carol"]);
  });

  test("blocking a stranger (no friendship, no requests) succeeds", async () => {
    const { alice } = await setUp();
    await signUp("dan");
    await expect(blockPerson(alice.db, "alice", "dan")).resolves.toBeUndefined();
    expect(await adminIds("users/alice/blocked")).toEqual(["dan"]);
  });

  test("blocking someone already blocked succeeds, leaves one block and still deletes their comments", async () => {
    const { alice, log1 } = await setUp();
    await blockPerson(alice.db, "alice", "bob");
    const first = await adminGet("users/alice/blocked/bob");
    // One of theirs that's still there.
    await adminSet(`users/alice/diary/${log1}/comments/late`, { author: "bob", entryOwner: "alice", text: "late", createdAt: Timestamp.now() });
    await expect(blockPerson(alice.db, "alice", "bob")).resolves.toBeUndefined();
    expect(await adminIds("users/alice/blocked")).toEqual(["bob"]);
    expect(await adminGet("users/alice/blocked/bob")).toEqual(first);
    expect(await commentTexts(`users/alice/diary/${log1}/comments`)).toEqual([]);
  });

  test("unblocking removes the block and doesn't restore the friendship", async () => {
    const { alice } = await setUp();
    await blockPerson(alice.db, "alice", "bob");
    await unblockPerson(alice.db, "alice", "bob");
    expect(await adminIds("users/alice/blocked")).toEqual([]);
    expect(await adminIds("friendships")).toEqual(["bob_carol"]);
  });

  test("a report of a comment is stored open with its text, and editors see it", async () => {
    const { bob, eve, carolLog } = await setUp();
    await reportContent(bob.db, { reporter: "bob", kind: "review", subject: "carol", path: `users/carol/diary/${carolLog}`, text: "Lovely.", reason: "harassment", note: "  rude  " });
    await reportContent(bob.db, { reporter: "bob", kind: "person", subject: "carol", path: null, text: "", reason: "other" });
    const stored = await asAdmin(async (db) => (await getDocs(collection(db, "reports"))).docs.map((d) => d.data()));
    expect(stored).toHaveLength(2);
    const review = stored.find((r) => r.kind === "review")!;
    expect(review).toMatchObject({ reporter: "bob", subject: "carol", text: "Lovely.", reason: "harassment", note: "rude", status: "open" });
    expect(review.createdAt).toBeInstanceOf(Timestamp);
    expect(stored.find((r) => r.kind === "person")).not.toHaveProperty("note");
    const seen = await new Promise<Report[]>((resolve, reject) => {
      const stop = subscribeOpenReports(eve.db, (r) => (r.length === 2 ? (stop(), resolve(r)) : undefined), reject);
    });
    expect(seen.map((r) => r.kind).sort()).toEqual(["person", "review"]);
    expect(seen.every((r) => r.note === null || r.note === "rude")).toBe(true);
  });

  /** alice reports bob's comment on her entry; eve is the editor. */
  async function reportBobsComment() {
    const ctx = await setUp();
    const [comment] = await asAdmin(async (db) => (await getDocs(collection(db, `users/alice/diary/${ctx.log1}/comments`))).docs);
    await reportContent(ctx.alice.db, { reporter: "alice", kind: "comment", subject: "bob", path: comment.ref.path, text: "one", reason: "hate" });
    const report = await new Promise<Report>((resolve, reject) => {
      const stop = subscribeOpenReports(ctx.eve.db, (r) => (r.length ? (stop(), resolve(r[0])) : undefined), reject);
    });
    return { ...ctx, comment, report };
  }

  test("an editor deleting a reported comment marks the report handled", async () => {
    const { eve, comment, report, log1 } = await reportBobsComment();
    expect(report).toMatchObject({ kind: "comment", path: comment.ref.path, text: "one", status: "open" });
    await deleteReportedComment(eve.db, report, "eve");
    expect(await commentTexts(`users/alice/diary/${log1}/comments`)).toEqual([]);
    expect(await adminGet(`reports/${report.id}`)).toMatchObject({ status: "handled", handledBy: "eve", handledAt: expect.any(Timestamp) });
  });

  test("when the author already deleted the comment, the report is still marked handled", async () => {
    const { bob, eve, comment, report } = await reportBobsComment();
    await deleteDoc(doc(bob.db, comment.ref.path));
    await expect(deleteReportedComment(eve.db, report, "eve")).resolves.toBeUndefined();
    expect(await adminGet(`reports/${report.id}`)).toMatchObject({ status: "handled", handledBy: "eve" });
  });

  test("deleteReportedComment refuses a report that isn't about a comment, without writing", async () => {
    const { eve, report } = await reportBobsComment();
    await expect(deleteReportedComment(eve.db, { ...report, kind: "person", path: null }, "eve")).rejects.toThrow();
    expect(await adminGet(`reports/${report.id}`)).toMatchObject({ status: "open" });
  });
});

describe("deleteUserData", () => {
  /** alice with lists, library, activity, a friendship and pending requests, plus other users' data that must survive. */
  async function setUpAlice(): Promise<Account> {
    const alice = await signUp("alice");
    const bob = await signUp("bob");
    const carol = await signUp("carol");
    const dave = await signUp("dave");
    const watchlistId = (await loadState(alice.db, "alice")).lists[0].id;
    await withState(alice, (s) => createList(alice.db, "alice", s, { name: "Secret", visibility: "private" }));
    await withState(alice, (s) => setMovieLists(alice.db, "alice", s, matrix, [watchlistId]));
    await withState(alice, (s) => setRating(alice.db, "alice", s, heat, 4));
    await sendFriendRequest(alice.db, "alice", "bob");
    await acceptFriendRequest(bob.db, "bob", "alice"); // friendship alice_bob
    // The diary: alice's log with bob's comment; alice's comment on bob's log
    // (bob's log and his own comment on it must survive); alice's feed.
    const aliceLog = await withState(alice, (s) => logFilm(alice.db, "alice", s, jaws, { rating: 4, review: "Still scary." }));
    await addComment(bob.db, "alice", aliceLog, "bob", "Classic.");
    const bobLog = await withState(bob, (s) => logFilm(bob.db, "bob", s, up, { rating: 5 }));
    await addComment(alice.db, "bob", bobLog, "alice", "Agreed.");
    await addComment(bob.db, "bob", bobLog, "bob", "Thanks!");
    await setEntryLike(alice.db, "bob", bobLog, "alice", true);
    await writeFeed(alice.db, "alice", [watchedEvent(jaws, Date.now())]);
    await sendFriendRequest(alice.db, "alice", "carol"); // outgoing, pending
    await sendFriendRequest(dave.db, "dave", "alice"); // incoming, pending
    await sendFriendRequest(carol.db, "carol", "bob");
    await acceptFriendRequest(bob.db, "bob", "carol"); // not alice's: must survive
    await sendFriendRequest(dave.db, "dave", "carol"); // not alice's: must survive
    // A block and a report of alice's (both go); a report of bob's (stays).
    await blockPerson(alice.db, "alice", "zed");
    const [bobComment] = await asAdmin(async (db) => (await getDocs(collection(db, `users/alice/diary/${aliceLog}/comments`))).docs);
    await reportContent(alice.db, { reporter: "alice", kind: "comment", subject: "bob", path: bobComment.ref.path, text: "Classic.", reason: "spam" });
    const [aliceComment] = await asAdmin(async (db) => (await getDocs(query(collection(db, `users/bob/diary/${bobLog}/comments`), where("author", "==", "alice")))).docs);
    await reportContent(bob.db, { reporter: "bob", kind: "comment", subject: "alice", path: aliceComment.ref.path, text: "Agreed.", reason: "other" });
    return alice;
  }

  async function expectNothingLeftOfAlice() {
    expect(await adminGet("profiles/alice")).toBeUndefined();
    expect(await adminGet("users/alice")).toBeUndefined();
    for (const sub of ["watchlists", "library", "activity", "shared", "diary"]) {
      expect(await adminIds(`users/alice/${sub}`)).toEqual([]);
    }
    const comments = await asAdmin(async (db) => (await getDocs(collectionGroup(db, "comments"))).docs.map((d) => d.data()));
    expect(comments.filter((c) => c.author === "alice" || c.entryOwner === "alice")).toEqual([]);
    const claims = await asAdmin(async (db) => (await getDocs(query(collection(db, "usernames"), where("uid", "==", "alice")))).size);
    expect(claims).toBe(0);
    expect(await adminIds("users/alice/blocked")).toEqual([]);
    const reporters = await asAdmin(async (db) => (await getDocs(collection(db, "reports"))).docs.map((d) => d.data().reporter));
    expect(reporters).not.toContain("alice");
    const involvesAlice = (id: string) => id.split("_").includes("alice");
    expect((await adminIds("friendships")).filter(involvesAlice)).toEqual([]);
    expect((await adminIds("friendRequests")).filter(involvesAlice)).toEqual([]);
    // Her like on bob's log went too (once they weren't friends, it couldn't have).
    for (const log of await adminIds("users/bob/diary")) expect(Object.keys((await adminGet(`users/bob/diary/${log}`))?.likes ?? {})).not.toContain("alice");
  }

  async function expectOthersIntact() {
    expect(await adminIds("friendships")).toEqual(["bob_carol"]);
    expect(await adminIds("friendRequests")).toEqual(["dave_carol"]);
    expect(await adminIds("profiles")).toEqual(["bob", "carol", "dave"]);
    expect(await adminIds("users/bob/watchlists")).toHaveLength(1);
    const [bobLog] = await adminIds("users/bob/diary");
    expect(bobLog).toBeDefined();
    const left = await asAdmin(async (db) => (await getDocs(collection(db, `users/bob/diary/${bobLog}/comments`))).docs.map((d) => d.data().text));
    expect(left).toEqual(["Thanks!"]);
    const reporters = await asAdmin(async (db) => (await getDocs(collection(db, "reports"))).docs.map((d) => d.data().reporter));
    expect(reporters).toEqual(["bob"]);
  }

  test("removes all of a user's docs, including username claim, profile, friendships and requests", async () => {
    const alice = await setUpAlice();
    await deleteUserData(alice.db, "alice", alice.profile.usernameLower);
    await expectNothingLeftOfAlice();
    await expectOthersIntact();
    // The username is free again.
    await expect(signUp("erin", { username: "alice" })).resolves.toMatchObject({ profile: expect.objectContaining({ usernameLower: "alice" }) });
  });

  // Partial states through alice's own client (states the rules allow), and
  // one that older rules allowed (a profile deleted, its username kept).
  test.each<[string, (alice: Account) => Promise<unknown>]>([
    ["the profile is already gone, its claim kept (older rules)", () => asAdmin((db) => deleteDoc(doc(db, "profiles/alice")))],
    [
      "the profile and its username claim are already gone",
      async ({ db }) => {
        const batch = writeBatch(db);
        batch.delete(refs.profile(db, "alice"));
        batch.delete(refs.username(db, "alice"));
        await batch.commit();
      },
    ],
    ["a run that wasn't told the username", ({ db }) => deleteUserData(db, "alice", null)],
  ])("a retry after a partial run (%s) succeeds and leaves nothing behind", async (_label, partialRun) => {
    const alice = await setUpAlice();
    await partialRun(alice);
    await expect(deleteUserData(alice.db, "alice", "alice")).resolves.toBeUndefined();
    await expectNothingLeftOfAlice();
    await expectOthersIntact();
    expect(await adminGet("usernames/alice")).toBeUndefined();
  });

  test("a profile can't be deleted on its own, keeping its username (no hoarding names)", async () => {
    const alice = await setUpAlice();
    await assertFails(deleteDoc(refs.profile(alice.db, "alice")));
    const batch = writeBatch(alice.db);
    batch.delete(refs.profile(alice.db, "alice"));
    batch.delete(refs.username(alice.db, "alice"));
    await assertSucceeds(batch.commit());
  });

  test("takes away her swipes in rounds this device joined, and her People nearby beacons", async () => {
    const alice = await setUpAlice();
    await adminSet("swipes/K7P4QX", { createdBy: "bob", hostName: "Bob", films: [], filmIds: [], expiresAt: Timestamp.fromMillis(Date.now() + 3600_000) });
    await adminSet("swipes/K7P4QX/swipers/alice", { name: "Alice", likes: [1], passes: [] });
    await adminSet("swipes/K7P4QX/swipers/bob", { name: "Bob", likes: [], passes: [1] });
    const cells = geohashNeighborhood(42.33985, -71.08925);
    await placeBeacons(alice.db, "alice", cells);
    await deleteUserData(alice.db, "alice", "alice", { rounds: ["K7P4QX", "not-a-code"], nearbyCells: [...cells, "bad"] });
    expect(await adminIds("swipes/K7P4QX/swipers")).toEqual(["bob"]);
    expect(await adminGet("swipes/K7P4QX")).toBeDefined();
    for (const cell of cells) expect(await adminGet(`nearby/${cell}/beacons/alice`)).toBeUndefined();
    await expectNothingLeftOfAlice();
  });

  test("removes her sends with their pickers and removed people, her picks on others' sends, and her dismissed collections", async () => {
    const alice = await signUp("alice");
    await signUp("bob");
    const at = (days: number) => Timestamp.fromMillis(Date.now() + days * 24 * 3600_000);
    const send = (owner: string) => ({ createdBy: owner, senderName: owner, title: "T", note: "", films: [], filmIds: [], filmCount: 0, expiresAt: at(20), stoppedAt: null, pickerCount: 2 });
    const pick = (uid: string, owner: string, code: string) => ({ uid, sendOwner: owner, sendCode: code, name: uid, kept: [], skipped: [], done: true, expiresAt: at(80) });
    // Two of alice's sends (one stopped), with people in them and a removed person; bob's send, with alice's pick and carol's.
    await adminSet("sends/ALICESENDA", send("alice"));
    await adminSet("sends/ALICESENDA/pickers/bob", pick("bob", "alice", "ALICESENDA"));
    await adminSet("sends/ALICESENDA/pickers/carol", pick("carol", "alice", "ALICESENDA"));
    await adminSet("sends/ALICESENDA/removed/dave", { sendOwner: "alice", removedAt: at(-1) });
    await adminSet("sends/ALICESENDB", { ...send("alice"), stoppedAt: at(-1) });
    await adminSet("sends/BOBSENDAAA", send("bob"));
    await adminSet("sends/BOBSENDAAA/pickers/alice", pick("alice", "bob", "BOBSENDAAA"));
    await adminSet("sends/BOBSENDAAA/pickers/carol", pick("carol", "bob", "BOBSENDAAA"));
    await adminSet("sends/BOBSENDAAA/removed/dave", { sendOwner: "bob", removedAt: at(-1) });
    await adminSet("users/alice/dismissed/BobPickToken00000000", { dismissedAt: at(-1) });
    await adminSet("users/alice/dismissed/AlicePickToken000000", { dismissedAt: at(-1) });
    await deleteUserData(alice.db, "alice", "alice");
    for (const path of ["sends/ALICESENDA", "sends/ALICESENDB"]) expect(await adminGet(path)).toBeUndefined();
    expect(await adminIds("sends/ALICESENDA/pickers")).toEqual([]);
    expect(await adminIds("sends/ALICESENDA/removed")).toEqual([]);
    expect(await adminIds("sends/BOBSENDAAA/pickers")).toEqual(["carol"]);
    expect(await adminGet("sends/BOBSENDAAA")).toBeDefined();
    expect(await adminIds("sends/BOBSENDAAA/removed")).toEqual(["dave"]);
    expect(await adminIds("users/alice/dismissed")).toEqual([]);
    // A retry after it's all gone is a no-op.
    await expect(deleteUserData(alice.db, "alice", "alice")).resolves.toBeUndefined();
  });

  test("a retry after a complete run is a no-op and never touches a claim someone else took since", async () => {
    const alice = await setUpAlice();
    await deleteUserData(alice.db, "alice", "alice");
    await expect(deleteUserData(alice.db, "alice", "alice")).resolves.toBeUndefined();
    await signUp("erin", { username: "alice" });
    await expect(deleteUserData(alice.db, "alice", "alice")).resolves.toBeUndefined();
    expect(await adminGet("usernames/alice")).toMatchObject({ uid: "erin" });
    expect(await adminGet("profiles/erin")).toMatchObject({ usernameLower: "alice" });
    await expectNothingLeftOfAlice();
  });
});

describe("diary", () => {
  async function friends(a: Account, b: Account) {
    await sendFriendRequest(a.db, a.uid, b.uid);
    await acceptFriendRequest(b.db, b.uid, a.uid);
  }

  test("logging a film writes the entry, the film's library entry, activity and the shared index", async () => {
    const alice = await signUp("alice");
    const id = await withState(alice, (s) => logFilm(alice.db, "alice", s, matrix, { watchedOn: "2026-12-01", rating: 4.5, liked: true, review: "Whoa.", tags: ["cinema", "Rewatch"] }));
    expect(await getEntry(alice.db, "alice", id)).toMatchObject({
      movieId: 603,
      title: "The Matrix",
      watchedOn: "2026-12-01",
      rating: 4.5,
      liked: true,
      rewatch: false,
      review: "Whoa.",
      tags: ["cinema", "rewatch"],
      visibility: "friends",
      source: "eyelevel",
      likes: {},
    });
    expect(entryOf(await loadState(alice.db, "alice"), matrix)).toMatchObject({ watched: true, rating: 4.5, liked: true });
    expect(await activityTypes(alice)).toContain("logged");
    const shared = await expectSharedIndexInSync(alice);
    expect(shared.movies["603"]).toMatchObject({ w: true, r: 4.5 });
  });

  test("editing a log changes the film's rating and heart too; deleting it takes its comments along", async () => {
    const alice = await signUp("alice");
    const bob = await signUp("bob");
    await friends(alice, bob);
    const id = await withState(alice, (s) => logFilm(alice.db, "alice", s, heat, { rating: 3 }));
    const entry = (await getEntry(alice.db, "alice", id))!;
    await withState(alice, (s) => updateLog(alice.db, "alice", s, entry, { rating: 4, liked: true, visibility: "private" }));
    expect(await getEntry(alice.db, "alice", id)).toMatchObject({ rating: 4, liked: true, visibility: "private", watchedOn: entry.watchedOn });
    expect(entryOf(await loadState(alice.db, "alice"), heat)).toMatchObject({ rating: 4, liked: true });
    await expectSharedIndexInSync(alice);
    // Private now: bob can't read or comment on it.
    await assertFails(getDoc(refs.diaryEntry(bob.db, "alice", id)));
    await expect(addComment(bob.db, "alice", id, "bob", "Hi")).rejects.toMatchObject({ code: "permission-denied" });
    const now = (await getEntry(alice.db, "alice", id))!;
    await withState(alice, (s) => updateLog(alice.db, "alice", s, now, { visibility: "friends" }));
    await addComment(bob.db, "alice", id, "bob", "Great one.");
    await deleteLog(alice.db, "alice", id);
    expect(await adminIds("users/alice/diary")).toEqual([]);
    expect(await adminIds(`users/alice/diary/${id}/comments`)).toEqual([]);
    // The film stays watched.
    expect(entryOf(await loadState(alice.db, "alice"), heat)).toMatchObject({ watched: true });
  });

  test("friends page through the shared part of a diary and count it; others can't", async () => {
    const alice = await signUp("alice");
    const bob = await signUp("bob");
    const carol = await signUp("carol");
    await friends(alice, bob);
    for (const [film, day, visibility] of [
      [matrix, "2026-12-01", "friends"],
      [heat, "2026-12-03", "friends"],
      [matrix, "2026-12-02", "friends"],
      [alien, "2026-12-04", "private"],
    ] as const) {
      await withState(alice, (s) => logFilm(alice.db, "alice", s, film, { watchedOn: day, visibility }));
    }
    const first = await fetchDiaryPage(bob.db, "alice", { asFriend: true, pageSize: 2 });
    expect(first.entries.map((e) => e.watchedOn)).toEqual(["2026-12-03", "2026-12-02"]);
    expect(first.more).toBe(true);
    const second = await fetchDiaryPage(bob.db, "alice", { asFriend: true, pageSize: 2, after: first.last });
    expect(second.entries.map((e) => e.watchedOn)).toEqual(["2026-12-01"]);
    expect(second.more).toBe(false);
    expect(await countDiary(bob.db, "alice", { asFriend: true })).toBe(3);
    expect(await countDiary(alice.db, "alice", { asFriend: false })).toBe(4);
    expect(await countDiary(alice.db, "alice", { asFriend: false, from: "2026-12-03" })).toBe(2);
    expect(await fetchLogsForMovie(bob.db, "alice", matrix.movieId, true)).toHaveLength(2);
    expect(await fetchLogsForMovie(bob.db, "alice", alien.movieId, true)).toHaveLength(0);
    await expect(fetchDiaryPage(carol.db, "alice", { asFriend: true })).rejects.toMatchObject({ code: "permission-denied" });
    await expect(fetchDiaryPage(bob.db, "alice", { asFriend: false })).rejects.toMatchObject({ code: "permission-denied" });
  });

  test("a friend likes and comments; only the comment's author or the entry's owner removes it", async () => {
    const alice = await signUp("alice");
    const bob = await signUp("bob");
    const dave = await signUp("dave");
    await friends(alice, bob);
    await friends(alice, dave);
    const id = await withState(alice, (s) => logFilm(alice.db, "alice", s, up, { rating: 5, review: "Cried." }));
    await setEntryLike(bob.db, "alice", id, "bob", true);
    const liked = (await getEntry(alice.db, "alice", id))!;
    expect(Object.keys(liked.likes)).toEqual(["bob"]);
    expect(liked.lastLikedAt).not.toBeNull();
    await setEntryLike(bob.db, "alice", id, "bob", false);
    expect((await getEntry(alice.db, "alice", id))!.likes).toEqual({});
    await addComment(bob.db, "alice", id, "bob", "  Me too.  ");
    await expect(addComment(bob.db, "alice", id, "bob", "   ")).rejects.toBeInstanceOf(LibraryError);
    const [comment] = (await getDocs(refs.comments(alice.db, "alice", id))).docs;
    expect(comment.data()).toMatchObject({ author: "bob", entryOwner: "alice", text: "Me too." });
    await expect(deleteComment(dave.db, "alice", id, comment.id)).rejects.toMatchObject({ code: "permission-denied" });
    await deleteComment(alice.db, "alice", id, comment.id);
    expect(await adminIds(`users/alice/diary/${id}/comments`)).toEqual([]);
  });
});

describe("imports", () => {
  const files = [
    {
      name: "diary.csv",
      text: [
        "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date",
        "2024-01-02,The Matrix,1999,https://boxd.it/aaa1,4.5,,cinema,2024-01-01",
        "2024-02-02,Heat,1995,https://boxd.it/bbb2,3,Yes,,2024-02-01",
      ].join("\n"),
    },
    {
      name: "reviews.csv",
      text: ["Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date", "2024-02-02,Heat,1995,https://boxd.it/bbb2,3,Yes,Long but great.,,2024-02-01"].join("\n"),
    },
    {
      name: "ratings.csv",
      text: ["Date,Name,Year,Letterboxd URI,Rating", "2024-01-02,The Matrix,1999,https://boxd.it/f1,4.5", "2024-03-01,Up,2009,https://boxd.it/f2,5"].join("\n"),
    },
    {
      name: "watchlist.csv",
      text: ["Date,Name,Year,Letterboxd URI", "2024-04-01,Jaws,1975,https://boxd.it/f3", "2024-04-02,Alien,1979,https://boxd.it/f4", "2024-04-03,Nowhere Film,2099,https://boxd.it/f5"].join("\n"),
    },
    {
      name: "lists/favourites.csv",
      text: [
        "Letterboxd list export v7",
        "Date,Name,Tags,URL,Description",
        "2024-05-01,Favourites,,https://letterboxd.com/someone/list/favourites/,The best.",
        "",
        "Position,Name,Year,URL,Description",
        "1,Heat,1995,https://boxd.it/f6,",
        "2,The Matrix,1999,https://boxd.it/f7,",
      ].join("\n"),
    },
  ];
  const known: Record<string, MovieSnapshot> = { "the matrix": matrix, heat, up, jaws, alien };
  const matched = (m: MovieSnapshot): MatchedFilm => ({
    id: m.movieId,
    title: m.title,
    posterPath: m.posterPath,
    releaseDate: m.releaseDate,
    year: m.year,
    genreIds: m.genreIds,
    voteAverage: m.voteAverage,
    originalLanguage: m.originalLanguage,
  });
  const matchesFor = (parsed: ParsedImport): Matches =>
    Object.fromEntries(filmsToMatch(parsed).map((f) => [f.key, known[f.title.toLowerCase()] ? matched(known[f.title.toLowerCase()]) : null]));
  const everything: ImportOptions = { logs: true, films: true, watchlist: true, lists: true, visibility: "friends" };

  test("a Letterboxd import goes through the rules, keeps what's here, and adds nothing the second time", async () => {
    const alice = await signUp("alice");
    const bob = await signUp("bob");
    await sendFriendRequest(alice.db, "alice", "bob");
    await acceptFriendRequest(bob.db, "bob", "alice");
    // A rating given here stays.
    await withState(alice, (s) => setRating(alice.db, "alice", s, up, 2));
    const parsed = parseLetterboxd(files, "2026-12-13");
    const matches = matchesFor(parsed);
    const plan = planImport(await loadState(alice.db, "alice"), parsed, matches, everything, await fetchImportedLogIds(alice.db, "alice", "letterboxd"));
    const progress: number[] = [];
    await saveImport(alice.db, "alice", plan, (done) => progress.push(done));
    expect(progress[progress.length - 1]).toBe(plan.newLists.length + plan.entries.length + plan.logs.length + 1);

    const diary = await fetchDiaryPage(alice.db, "alice", { asFriend: false });
    expect(diary.entries.map((e) => [e.id, e.title, e.watchedOn, e.rating, e.rewatch, e.source, e.tags])).toEqual([
      ["lb-bbb2", "Heat", "2024-02-01", 3, true, "letterboxd", []],
      ["lb-aaa1", "The Matrix", "2024-01-01", 4.5, false, "letterboxd", ["cinema"]],
    ]);
    expect(diary.entries[0].review).toBe("Long but great.");
    expect(diary.entries[0].createdAt!.toMillis()).toBeLessThan(Date.now() - 86_400_000);

    const state = await loadState(alice.db, "alice");
    expect(entryOf(state, up)).toMatchObject({ rating: 2, watched: true });
    expect(entryOf(state, matrix)).toMatchObject({ rating: 4.5, watched: true });
    // The Watchlist made at sign-up takes the watchlist; Favourites is new.
    const watchlist = state.lists.find((l) => l.name === "Watchlist")!;
    const favourites = state.lists.find((l) => l.name === "Favourites")!;
    expect(favourites).toMatchObject({ id: importedListId("letterboxd", { kind: "list", file: "lists/favourites.csv" }), description: "The best.", visibility: "friends" });
    expect(entryOf(state, jaws)?.listIds).toEqual([watchlist.id]);
    expect(entryOf(state, heat)?.listIds).toEqual([favourites.id]);
    expect(plan.notFound.map((f) => f.title)).toEqual(["Nowhere Film"]);
    await expectSharedIndexInSync(alice);
    expect(await activityTypes(alice)).toContain("imported");
    // Friends see the imported diary.
    expect((await fetchDiaryPage(bob.db, "alice", { asFriend: true })).entries).toHaveLength(2);

    // The same export again: nothing new.
    const again = planImport(await loadState(alice.db, "alice"), parsed, matches, everything, await fetchImportedLogIds(alice.db, "alice", "letterboxd"));
    expect(again).toMatchObject({ logs: [], entries: [], newLists: [], alreadyLogged: 2, films: 0 });
    await saveImport(alice.db, "alice", again);
    expect(await adminIds("users/alice/diary")).toEqual(["lb-aaa1", "lb-bbb2"]);
    expect((await loadState(alice.db, "alice")).lists).toHaveLength(2);
    await expectSharedIndexInSync(alice);
  });

  test("an import kept to yourself: private entries and lists, nothing for friends", async () => {
    const alice = await signUp("alice");
    const bob = await signUp("bob");
    await sendFriendRequest(alice.db, "alice", "bob");
    await acceptFriendRequest(bob.db, "bob", "alice");
    const parsed = parseLetterboxd(files, "2026-12-13");
    const plan = planImport(await loadState(alice.db, "alice"), parsed, matchesFor(parsed), { ...everything, visibility: "private" }, new Set());
    await saveImport(alice.db, "alice", plan);
    expect((await fetchDiaryPage(bob.db, "alice", { asFriend: true })).entries).toEqual([]);
    const shared = await expectSharedIndexInSync(alice);
    expect(Object.values(shared.lists).map((l) => l.n)).toEqual(["Watchlist"]);
  });
});

describe("the word filter", () => {
  const refused = { name: "ModerationError" };

  test("a comment with a slur is refused and nothing is written", async () => {
    const alice = await signUp("alice");
    const id = await withState(alice, (s) => logFilm(alice.db, "alice", s, matrix, { review: "Whoa." }));
    await expect(addComment(alice.db, "alice", id, "alice", "you n1gger")).rejects.toMatchObject(refused);
    expect(await adminIds(`users/alice/diary/${id}/comments`)).toEqual([]);
  });

  test("logging a film checks the review: a plain one saves, a slur writes no entry", async () => {
    const alice = await signUp("alice");
    await withState(alice, (s) => logFilm(alice.db, "alice", s, matrix, { review: "Moby Dick is a slog" }));
    expect(await adminIds("users/alice/diary")).toHaveLength(1);
    await expect(withState(alice, (s) => logFilm(alice.db, "alice", s, heat, { review: "f4gg0t" }))).rejects.toMatchObject(refused);
    expect(await adminIds("users/alice/diary")).toHaveLength(1);
  });

  test("editing a review to add a slur is refused and leaves the entry as it was", async () => {
    const alice = await signUp("alice");
    const id = await withState(alice, (s) => logFilm(alice.db, "alice", s, matrix, { review: "Whoa." }));
    const entry = (await getEntry(alice.db, "alice", id))!;
    await expect(withState(alice, (s) => updateLog(alice.db, "alice", s, entry, { review: "you n1gger" }))).rejects.toMatchObject(refused);
    expect((await getEntry(alice.db, "alice", id))!.review).toBe("Whoa.");
  });

  test("a list named with a slur is refused; an ordinary name saves", async () => {
    const alice = await signUp("alice");
    await expect(withState(alice, (s) => createList(alice.db, "alice", s, { name: "k1ke films", visibility: "friends" }))).rejects.toMatchObject(refused);
    await withState(alice, (s) => createList(alice.db, "alice", s, { name: "Sex comedies", visibility: "friends" }));
    const names = (await withState(alice, async (s) => s.lists)).map((l) => l.name);
    expect(names).toContain("Sex comedies");
    expect(names).not.toContain("k1ke films");
  });

  test("profile edits: a refused username or bio is rejected; real names and mild language save", async () => {
    const alice = await signUp("alice");
    await expect(updateProfile(alice.db, alice.profile, { username: "dickhead" })).rejects.toMatchObject(refused);
    await expect(updateProfile(alice.db, alice.profile, { bio: "you n1gger" })).rejects.toMatchObject(refused);
    expect(toProfile(await getDoc(refs.profile(alice.db, "alice")))).toMatchObject({ username: "alice", bio: "" });
    await updateProfile(alice.db, alice.profile, { displayName: "Dick Smith", bio: "fuck yeah, films" });
    expect(toProfile(await getDoc(refs.profile(alice.db, "alice")))).toMatchObject({ displayName: "Dick Smith", bio: "fuck yeah, films" });
  });

  /**
   * An account from before the word filter, whose username and display name it
   * now refuses (social sign-up made usernames from real names). Written as an
   * admin, since the app refuses both now.
   */
  async function signUpBeforeTheFilter(uid: string, names: { username: string; displayName: string }): Promise<Account> {
    const { db } = await signUp(uid);
    const usernameLower = names.username.toLowerCase();
    await asAdmin(async (admin) => {
      const batch = writeBatch(admin);
      batch.delete(doc(admin, `usernames/${uid}`));
      batch.set(doc(admin, `usernames/${usernameLower}`), { uid, createdAt: Timestamp.now() });
      batch.update(doc(admin, `profiles/${uid}`), { ...names, usernameLower, displayNameLower: names.displayName.toLowerCase() });
      await batch.commit();
    });
    return { uid, db, profile: toProfile(await getDoc(refs.profile(db, uid)))! };
  }

  test("profile edits: a username or display name from before the filter, which it now refuses, doesn't stop the rest being edited", async () => {
    const enrique = await signUpBeforeTheFilter("enrique", { username: "dicksmith", displayName: "Kike Hernández" });
    // The Edit profile form sends every field, changed or not.
    const names = { username: "dicksmith", displayName: "Kike Hernández" };
    await updateProfile(enrique.db, enrique.profile, { ...names, bio: "Baseball films, mostly.", avatarColor: AVATAR_COLORS[3] });
    let profile = toProfile(await getDoc(refs.profile(enrique.db, "enrique")))!;
    expect(profile).toMatchObject({ ...names, bio: "Baseball films, mostly.", avatarColor: AVATAR_COLORS[3] });
    // A change of case is the same name.
    await updateProfile(enrique.db, profile, { ...names, username: "DickSmith" });
    profile = toProfile(await getDoc(refs.profile(enrique.db, "enrique")))!;
    expect(profile).toMatchObject({ username: "DickSmith", usernameLower: "dicksmith" });
    expect(await adminGet("usernames/dicksmith")).toMatchObject({ uid: "enrique" });
  });

  test("profile edits: changing to a name or bio the filter refuses is still refused, and says which fields", async () => {
    const enrique = await signUpBeforeTheFilter("enrique", { username: "dicksmith", displayName: "Kike Hernández" });
    const names = { username: "dicksmith", displayName: "Kike Hernández" };
    await expect(updateProfile(enrique.db, enrique.profile, { ...names, username: "cockpit" })).rejects.toMatchObject({ name: "ModerationError", fields: ["username"] });
    await expect(updateProfile(enrique.db, enrique.profile, { ...names, displayName: "you n1gger", bio: "a k1ke" })).rejects.toMatchObject({
      name: "ModerationError",
      fields: ["displayName", "bio"],
    });
    expect(toProfile(await getDoc(refs.profile(enrique.db, "enrique")))).toMatchObject({ ...names, bio: "" });
    expect(await adminGet("usernames/cockpit")).toBeUndefined();
  });

  test("joining a round: a slur as guest name is refused, an ordinary name like Dick saves", async () => {
    const alice = await signUp("alice");
    const expiresAt = Timestamp.fromMillis(Date.now() + 3600_000);
    await adminSet("swipes/K7P4QX", { createdBy: "bob", hostName: "Bob", films: [], filmIds: [], expiresAt });
    const round = { code: "K7P4QX", expiresAt: expiresAt.toDate() };
    await expect(joinRound(alice.db, round, "alice", { name: "n1gger", color: "#00897B", account: false })).rejects.toMatchObject(refused);
    expect(await adminIds("swipes/K7P4QX/swipers")).toEqual([]);
    await joinRound(alice.db, round, "alice", { name: "Dick", color: "#00897B", account: false });
    expect(await adminIds("swipes/K7P4QX/swipers")).toEqual(["alice"]);
  });

  test("social sign-up: a real name the filter dislikes still gets an account with a member username", async () => {
    const db = dbFor("dick");
    const profile = await setupAccountWithGeneratedUsername(db, { uid: "dick", email: "dick@example.com", displayName: "Dick Smith", existing: null, hasLists: false });
    expect(profile.displayName).toBe("Dick Smith");
    expect(profile.username).toMatch(/^member\d{4}$/);
  });

  test("social sign-up: a display name with a slur becomes Film fan", async () => {
    const db = dbFor("rude");
    const profile = await setupAccountWithGeneratedUsername(db, { uid: "rude", email: "rude@example.com", displayName: "you n1gger", existing: null, hasLists: false });
    expect(profile.displayName).toBe("Film fan");
  });
});

describe("sends", () => {
  const films = [matrix, alien, heat];
  const input = { senderName: "Alex", title: "Date night", note: "No horror", films, from: { kind: "list" as const, listId: "l1" } };
  const DAY = 24 * 3600 * 1000;
  const CODE = "K7P4QXMN23";
  /** A pick's token, as startPick makes them: a collection's source and id. */
  const TOKEN = "SamToken000000000001";

  /** The next value from `onSnapshot`-style subscribers that matches. */
  function waitFor<T>(subscribe: (cb: (value: T) => void, onError: (e: unknown) => void) => () => void, ok: (value: T) => boolean): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let stop = () => {};
      let done = false;
      const finish = (fn: () => void) => {
        done = true;
        stop();
        fn();
      };
      stop = subscribe(
        (value) => {
          if (!done && ok(value)) finish(() => resolve(value));
        },
        (e) => finish(() => reject(e)),
      );
      if (done) stop();
    });
  }

  test("createSend writes a valid send and retries a taken code", async () => {
    const alex = await signUp("alex");
    await adminSet(`sends/AAAAAAAAAA`, { createdBy: "someone", stoppedAt: Timestamp.now(), expiresAt: Timestamp.now() });
    const codes = ["AAAAAAAAAA", CODE];
    const code = await createSend(alex.db, "alex", input, () => codes.shift()!);
    expect(code).toBe(CODE);
    expect((await adminGet("sends/AAAAAAAAAA"))!.createdBy).toBe("someone");

    const stored = (await adminGet(`sends/${CODE}`))!;
    expect(Object.keys(stored).sort()).toEqual(
      ["createdAt", "createdBy", "expiresAt", "filmCount", "filmIds", "films", "from", "note", "pickerCount", "senderName", "stoppedAt", "title"].sort(),
    );
    expect(stored).toMatchObject({ createdBy: "alex", senderName: "Alex", title: "Date night", note: "No horror", filmIds: [603, 348, 949], filmCount: 3, pickerCount: 0, stoppedAt: null });
    expect(stored.films).toEqual(films);
    const days = (stored.expiresAt.toMillis() - stored.createdAt.toMillis()) / DAY;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);

    // Duplicate films are sent once; a slur in the note is refused.
    const twice = await createSend(alex.db, "alex", { ...input, films: [matrix, matrix, alien] }, () => "BBBBBBBBBB");
    expect((await adminGet(`sends/${twice}`))!.filmIds).toEqual([603, 348]);
    await expect(createSend(alex.db, "alex", { ...input, note: "n1gger" }, () => "CCCCCCCCCC")).rejects.toMatchObject({ name: "ModerationError" });
    expect(await adminGet("sends/CCCCCCCCCC")).toBeUndefined();
  });

  test("a permission-denied write becomes SendsOffError", async () => {
    // A guest (anonymous) can't send: the rules refuse, as old rules would.
    const guestDb = testEnv.authenticatedContext("guest", { firebase: { sign_in_provider: "anonymous" } }).firestore() as unknown as Firestore;
    await expect(createSend(guestDb, "guest", input, () => CODE)).rejects.toBeInstanceOf(SendsOffError);
    await expect(stopSend(guestDb, CODE)).rejects.toBeInstanceOf(SendsOffError);
    await expect(savePick(guestDb, CODE, "guest", [1], [])).rejects.toBeInstanceOf(SendsOffError);
  });

  test("startPick then finishPick marks done with a 90-day expiresAt", async () => {
    const alex = await signUp("alex");
    const sam = await signUp("sam");
    const code = await createSend(alex.db, "alex", input, () => CODE);
    const send = (await new Promise<Send | null>((resolve, reject) => {
      const stop = subscribeSend(sam.db, code, (s) => {
        stop();
        resolve(s);
      }, reject);
    }))!;
    expect(send.filmIds).toEqual([603, 348, 949]);

    await startPick(sam.db, send, "sam", "Sam");
    expect((await adminGet(`sends/${CODE}`))!.pickerCount).toBe(1);
    const started = (await adminGet(`sends/${CODE}/pickers/sam`))!;
    expect(started).toMatchObject({ uid: "sam", sendCode: CODE, sendOwner: "alex", name: "Sam", token: expect.stringMatching(/^[A-Za-z0-9]{20}$/), kept: [], skipped: [], done: false, finishedAt: null });
    expect((started.expiresAt.toMillis() - Date.now()) / DAY).toBeGreaterThan(29.9);

    await savePick(sam.db, CODE, "sam", [603, 603], [348]);
    expect(await adminGet(`sends/${CODE}/pickers/sam`)).toMatchObject({ kept: [603], skipped: [348], done: false });

    await finishPick(sam.db, CODE, "sam", [603, 949], [348, 348]);
    const done = (await adminGet(`sends/${CODE}/pickers/sam`))!;
    expect(done).toMatchObject({ kept: [603, 949], skipped: [348], done: true });
    expect(done.finishedAt).toBeInstanceOf(Timestamp);
    expect((done.expiresAt.toMillis() - done.finishedAt.toMillis()) / DAY).toBeGreaterThan(89.9);
    expect((done.expiresAt.toMillis() - done.finishedAt.toMillis()) / DAY).toBeLessThan(90.1);

    // The sender can't pick their own send.
    await expect(startPick(alex.db, send, "alex", "Alex")).rejects.toBeInstanceOf(SendsOffError);
  });

  // The final review's leak probe (C1): a collection's id was `<code>_<picker uid>`, so Sam sending
  // his copy of "Alex & Sam" on handed Jo Alex's code (from.listId), and Jo could open and start Alex's send.
  test("both copies of a collection are known by the pick's token, never the send's code, so Jo, sent Sam's copy, can't learn Alex's code", async () => {
    const alex = await signUp("alex");
    const sam = await signUp("sam");
    const jo = await signUp("jo", { username: "joanna" });
    const code = await createSend(alex.db, "alex", input, () => CODE);
    const send = (await getSend(sam.db, code))!;
    await startPick(sam.db, send, "sam", "Sam");
    await finishPick(sam.db, code, "sam", [603, 348], [949]);
    const pick = (await waitFor<SendPick | null>((cb, err) => subscribePick(sam.db, code, "sam", cb, err), (p) => p?.done === true))!;
    expect(pick.token).toMatch(/^[A-Za-z0-9]{20}$/);
    const [finished] = await waitFor<SendPick[]>((cb, err) => subscribeFinishedPicksForMe(alex.db, "alex", cb, err), (p) => p.length === 1);
    expect(finished.token).toBe(pick.token);

    // Sam's collection, and Alex's copy, made as the app makes them: from the pick's token.
    const info = (withName: string, token: string) => ({ with: [withName], fromTitle: send.title, fromName: send.senderName, source: token });
    const samCopy = (await withState(sam, (s) => createCollection(sam.db, "sam", s, { name: "Alex & Sam", info: info("Alex", pick.token), films: [matrix, alien] })))!;
    const alexCopy = (await withState(alex, (s) => createCollection(alex.db, "alex", s, { name: "Alex & Sam", info: info("Sam", finished.token), films: [matrix, alien] })))!;
    for (const [uid, id] of [
      ["sam", samCopy],
      ["alex", alexCopy],
    ] as const) {
      expect(id).toBe(pick.token);
      expect(JSON.stringify(await adminGet(`users/${uid}/watchlists/${id}`))).not.toContain(code);
    }

    // Sam sends his copy on to Jo, as the Send sheet does: from the collection, by its id.
    const onward = await createSend(sam.db, "sam", { senderName: "Sam", title: "Alex & Sam", note: "", films: [matrix, alien], from: { kind: "collection", listId: samCopy } }, () => "MN23XYPQ45");
    const fromSam = (await assertSucceeds(getDoc(doc(jo.db, `sends/${onward}`)))).data()!;
    expect(fromSam.from).toEqual({ kind: "collection", listId: samCopy });
    // Nothing Jo can read of Sam's link holds Alex's code, so what the probe did fails: reading Alex's send by it.
    expect(JSON.stringify(fromSam)).not.toContain(code);
    const guess = String(fromSam.from.listId).split("_")[0];
    expect(guess).not.toBe(code);
    await assertFails(getDoc(doc(jo.db, `sends/${guess}`)));
  });

  test("the sender sees picks and finished picks, stops sharing and removes people; a removed person is out", async () => {
    const alex = await signUp("alex");
    const sam = await signUp("sam");
    const kim = await signUp("kim");
    await createSend(alex.db, "alex", input, () => CODE);
    const mine = await waitFor<Send[]>((cb, err) => subscribeMySends(alex.db, "alex", cb, err), (sends) => sends.length === 1);
    expect(mine[0].code).toBe(CODE);
    await createSend(alex.db, "alex", { ...input, title: "Newer" }, () => "ZZZZZZZZZZ");
    const both = await waitFor<Send[]>((cb, err) => subscribeMySends(alex.db, "alex", cb, err), (sends) => sends.length === 2);
    expect(both.map((s) => s.title)).toEqual(["Newer", "Date night"]);

    const send = both[1];
    await startPick(sam.db, send, "sam", "Sam");
    await startPick(kim.db, send, "kim", "Kim");
    await finishPick(sam.db, CODE, "sam", [603], [348, 949]);

    const picks = await waitFor<SendPick[]>((cb, err) => subscribeSendPicks(alex.db, CODE, "alex", cb, err), (p) => p.length === 2);
    expect(picks.map((p) => p.uid).sort()).toEqual(["kim", "sam"]);
    const finished = await waitFor<SendPick[]>((cb, err) => subscribeFinishedPicksForMe(alex.db, "alex", cb, err), (p) => p.length === 1);
    expect(finished[0]).toMatchObject({ uid: "sam", done: true, kept: [603] });
    const mineAsPicker = await waitFor<SendPick | null>((cb, err) => subscribePick(sam.db, CODE, "sam", cb, err), (p) => p !== null);
    expect(mineAsPicker!.done).toBe(true);

    await stopSend(alex.db, CODE);
    expect((await adminGet(`sends/${CODE}`))!.stoppedAt).toBeInstanceOf(Timestamp);
    // Kim started before it stopped: she can still finish.
    await finishPick(kim.db, CODE, "kim", [], [603]);

    await removePick(alex.db, CODE, "alex", "kim");
    expect(await adminGet(`sends/${CODE}/pickers/kim`)).toBeUndefined();
    expect(await adminGet(`sends/${CODE}/removed/kim`)).toMatchObject({ sendOwner: "alex" });
    // Removing someone whose pick is already gone still records it.
    await removePick(alex.db, CODE, "alex", "kim");
    await removePick(alex.db, CODE, "alex", "nobody");
    expect(await adminGet(`sends/${CODE}/removed/nobody`)).toMatchObject({ sendOwner: "alex" });
    // Kim can't carry on after being removed.
    await expect(savePick(kim.db, CODE, "kim", [], [])).rejects.toBeDefined();
  });

  // I2: with the list gone, nothing would show its open links, to stop them or remove people.
  test("deleting a list stops its sends that are still open (full ones too); stopped and expired ones, and another list's, are left as they are; people already in can finish", async () => {
    const alice = await signUp("alice");
    const sam = await signUp("sam");
    const kim = await signUp("kim");
    const plans = await withState(alice, (s) => createList(alice.db, "alice", s, { name: "Plans", visibility: "private" }, { movie: heat, listIds: [] }));
    const from = { kind: "list" as const, listId: plans };
    const open = await createSend(alice.db, "alice", { ...input, from }, () => "AAAAAAAAAA");
    const full = await createSend(alice.db, "alice", { ...input, from }, () => "BBBBBBBBBB");
    await asAdmin((db) => updateDoc(doc(db, `sends/${full}`), { pickerCount: LIMITS.pickersPerSend }));
    const stopped = await createSend(alice.db, "alice", { ...input, from }, () => "CCCCCCCCCC");
    await stopSend(alice.db, stopped);
    const stoppedAt = (await adminGet(`sends/${stopped}`))!.stoppedAt;
    const expired = await createSend(alice.db, "alice", { ...input, from }, () => "DDDDDDDDDD");
    await asAdmin((db) => updateDoc(doc(db, `sends/${expired}`), { expiresAt: Timestamp.fromMillis(Date.now() - 60_000) }));
    const elsewhere = await createSend(alice.db, "alice", { ...input, from: { kind: "list", listId: "another" } }, () => "EEEEEEEEEE");
    // Sam started the open one before the list went.
    const send = (await getSend(sam.db, open))!;
    await startPick(sam.db, send, "sam", "Sam");

    await withState(alice, (s) => deleteList(alice.db, "alice", s, plans));
    expect(await adminGet(`users/alice/watchlists/${plans}`)).toBeUndefined();
    for (const code of [open, full]) expect((await adminGet(`sends/${code}`))!.stoppedAt).toBeInstanceOf(Timestamp);
    expect((await adminGet(`sends/${stopped}`))!.stoppedAt).toEqual(stoppedAt);
    for (const code of [expired, elsewhere]) expect((await adminGet(`sends/${code}`))!.stoppedAt).toBeNull();

    // Closed to new people; Sam, already in, finishes.
    await expect(startPick(kim.db, send, "kim", "Kim")).rejects.toBeInstanceOf(SendsOffError);
    await finishPick(sam.db, open, "sam", [603], [348, 949]);
    expect(await adminGet(`sends/${open}/pickers/sam`)).toMatchObject({ done: true, kept: [603] });
  });

  test("createCollection writes the list with its marker and the films' membership, returns null for the same source, and refuses the 101st collection while the 50-list limit ignores collections", async () => {
    const alice = await signUp("alice");
    // Alice already has Heat in a list of her own, rated.
    const planId = await withState(alice, (s) => createList(alice.db, "alice", s, { name: "Plans", visibility: "friends" }, { movie: heat, listIds: [] }));
    await withState(alice, (s) => setRating(alice.db, "alice", s, heat, 4));

    const info = { with: ["Sam"], fromTitle: "Date night", fromName: "Alex", source: TOKEN };
    const id = (await withState(alice, (s) => createCollection(alice.db, "alice", s, { name: "Alex & Sam", info, films: [matrix, alien, heat, matrix] })))!;
    expect(id).toBe(TOKEN);

    const state = await loadState(alice.db, "alice");
    const list = state.lists.find((l) => l.id === id)!;
    expect(list).toMatchObject({ name: "Alex & Sam", visibility: "private", collection: info });
    for (const m of [matrix, alien, heat]) expect(entryOf(state, m)!.listIds).toContain(id);
    expect(entryOf(state, heat)).toMatchObject({ listIds: [planId, id], rating: 4 });
    expect(entryOf(state, matrix)).toMatchObject({ listIds: [id], watched: false });
    expect(state.library.filter((e) => e.listIds.includes(id))).toHaveLength(3);
    await expectSharedIndexInSync(alice);

    // The same source again: nothing is written.
    const before = await adminGet(`users/alice/watchlists/${id}`);
    expect(await withState(alice, (s) => createCollection(alice.db, "alice", s, { name: "Alex & Sam 2", info, films: [up] }))).toBeNull();
    expect((await loadState(alice.db, "alice")).lists).toHaveLength(3); // Watchlist, Plans and the collection
    expect(await adminGet(`users/alice/watchlists/${id}`)).toEqual(before);

    // 99 more collections make 100; the 101st is refused. Plain lists are counted apart.
    for (let i = 0; i < 99; i++) {
      await adminSet(`users/alice/watchlists/c${i}`, {
        name: `Collection ${i}`,
        description: "",
        visibility: "private",
        collection: { with: ["X"], fromTitle: "T", fromName: "N", source: `Filler${String(i).padStart(14, "0")}` },
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
    }
    const full = await loadState(alice.db, "alice");
    expect(full.lists.filter((l) => l.collection)).toHaveLength(100);
    await expect(createCollection(alice.db, "alice", full, { name: "One too many", info: { ...info, source: "NewToken000000000000" }, films: [up] })).rejects.toBeInstanceOf(LibraryError);
    // 100 collections and 1 plain list: a plain list is still allowed (the 50 limit counts plain lists).
    await expect(createList(alice.db, "alice", full, { name: "Plain", visibility: "private" })).resolves.toEqual(expect.any(String));
    // A film already in 150 lists is skipped.
    const crowded = { ...full, lists: full.lists.slice(0, 1), library: [{ ...entryOf(full, heat)!, listIds: Array.from({ length: LIMITS.listIdsPerMovie }, (_, i) => `x${i}`) }] };
    const small = { ...crowded, lists: [] as typeof full.lists };
    const sid = await createCollection(alice.db, "alice", small, { name: "Crowded", info: { ...info, source: "CrowdedToken00000000" }, films: [heat, up] });
    expect(sid).toEqual(expect.any(String));
    expect(await adminGet("users/alice/library/949")).toMatchObject({ listIds: expect.not.arrayContaining([sid]) });
    expect((await adminGet("users/alice/library/14160"))!.listIds).toEqual([sid]);
  });

  test("deleting a collection remembers its source in dismissed; deleting a plain list doesn't", async () => {
    const alice = await signUp("alice");
    const planId = await withState(alice, (s) => createList(alice.db, "alice", s, { name: "Plans", visibility: "private" }, { movie: heat, listIds: [] }));
    const info = { with: ["Sam"], fromTitle: "Date night", fromName: "Alex", source: TOKEN };
    const id = (await withState(alice, (s) => createCollection(alice.db, "alice", s, { name: "Alex & Sam", info, films: [matrix, heat] })))!;

    await withState(alice, (s) => deleteList(alice.db, "alice", s, planId));
    expect(await adminGet(`users/alice/dismissed/${TOKEN}`)).toBeUndefined();

    await withState(alice, (s) => deleteList(alice.db, "alice", s, id));
    expect(await adminGet(`users/alice/watchlists/${id}`)).toBeUndefined();
    expect(await adminGet(`users/alice/dismissed/${TOKEN}`)).toEqual({ dismissedAt: expect.anything() });
    const sources = await waitFor<Set<string>>((cb, err) => subscribeDismissed(alice.db, "alice", cb, err), (set) => set.has(TOKEN));
    expect([...sources]).toEqual([TOKEN]);
  });

  // The final review's dismiss probe (I1): the second delete was refused, as its dismissed note already existed.
  test("a collection deleted, made again (the done page's Make your collection) and deleted again is gone, and stays dismissed", async () => {
    const alice = await signUp("alice");
    const info = { with: ["Alex"], fromTitle: "Date night", fromName: "Alex", source: TOKEN };
    const make = () => withState(alice, (s) => createCollection(alice.db, "alice", s, { name: "Alex & Alice", info, films: [matrix, heat] }));
    const remove = () => withState(alice, (s) => deleteList(alice.db, "alice", s, TOKEN));
    expect(await make()).toBe(TOKEN);
    await remove();
    const first = await adminGet(`users/alice/dismissed/${TOKEN}`);
    expect(first).toEqual({ dismissedAt: expect.any(Timestamp) });

    expect(await make()).toBe(TOKEN);
    await remove();
    expect(await adminGet(`users/alice/watchlists/${TOKEN}`)).toBeUndefined();
    expect(await adminIds("users/alice/library")).toEqual([]);
    const second = (await adminGet(`users/alice/dismissed/${TOKEN}`))!;
    expect(second).toEqual({ dismissedAt: expect.any(Timestamp) });
    expect(second.dismissedAt.toMillis()).toBeGreaterThanOrEqual(first!.dismissedAt.toMillis());
  });

  test("two createCollection calls with the same source at once (Promise.all) leave exactly one collection, and one call returns null", async () => {
    const alice = await signUp("alice");
    const state = await loadState(alice.db, "alice");
    const info = { with: ["Sam"], fromTitle: "Date night", fromName: "Alex", source: TOKEN };
    const make = () => createCollection(alice.db, "alice", state, { name: "Alex & Sam", info, films: [matrix, alien] });
    const results = await Promise.all([make(), make()]);
    expect(results.filter((r) => r === null)).toHaveLength(1);
    const after = await loadState(alice.db, "alice");
    expect(after.lists.filter((l) => l.collection)).toHaveLength(1);
    expect(after.lists.find((l) => l.collection)!.id).toBe(info.source);
  });
});
