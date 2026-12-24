/**
 * Raw allow/deny tests for firestore.rules (schema v2).
 *
 * Needs the Firestore emulator: run with `npm run test:rules`.
 * Fixtures are written with security rules disabled; every assertion runs
 * through the rules as a specific (or no) signed-in user.
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestContext,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  arrayUnion,
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  setLogLevel,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
} from "firebase/firestore";

jest.setTimeout(30_000);
// Denied writes are expected here; keep the SDK from logging each one.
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
});

// ---------------------------------------------------------------- helpers

const modular = (ctx: RulesTestContext) => ctx.firestore() as unknown as Firestore;

/** Firestore client signed in as `uid` (one client per uid per test). */
function userDb(uid: string): Firestore {
  let db = clients.get(uid);
  if (!db) {
    db = modular(testEnv.authenticatedContext(uid));
    clients.set(uid, db);
  }
  return db;
}

const guestDb = () => modular(testEnv.unauthenticatedContext());

async function seed(write: (db: Firestore) => Promise<unknown>) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await write(modular(ctx));
  });
}

const seedDoc = (path: string, data: DocumentData) => seed((db) => setDoc(doc(db, path), data));

async function readAsAdmin(path: string): Promise<DocumentData | undefined> {
  let data: DocumentData | undefined;
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    data = (await getDoc(doc(modular(ctx), path))).data();
  });
  return data;
}

function without(data: DocumentData, key: string): DocumentData {
  const copy = { ...data };
  delete copy[key];
  return copy;
}

const PAST = Timestamp.fromMillis(Date.UTC(2024, 0, 1));
/** A time from the phone's clock, a minute behind, so never the request's time (Timestamp.now() can be, when the emulator handles the write within the same millisecond). */
const phoneTime = () => Timestamp.fromMillis(Date.now() - 60_000);

/** A valid profile (as setupAccount writes it); the username defaults to the uid. */
function profileData(uid: string, overrides: DocumentData = {}): DocumentData {
  return {
    uid,
    displayName: uid.charAt(0).toUpperCase() + uid.slice(1),
    displayNameLower: uid.toLowerCase(),
    username: uid,
    usernameLower: uid.toLowerCase(),
    bio: "",
    avatarColor: "#5C6BC0",
    discoverable: true,
    allowFriendRequests: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

/** profiles/{uid} + usernames/{usernameLower}: a completed account. */
async function seedAccount(uid: string, overrides: DocumentData = {}) {
  const profile = profileData(uid, overrides);
  await seed(async (db) => {
    const batch = writeBatch(db);
    batch.set(doc(db, "profiles", uid), profile);
    batch.set(doc(db, "usernames", String(profile.usernameLower)), { uid, createdAt: PAST });
    await batch.commit();
  });
}

async function seedFriendship(a: string, b: string) {
  const members = [a, b].sort();
  await seedDoc(`friendships/${members[0]}_${members[1]}`, { members, requestedBy: b, createdAt: PAST });
}

const seedRequest = (from: string, to: string) => seedDoc(`friendRequests/${from}_${to}`, { from, to, createdAt: PAST });

/** Username claim + profile in one batch, like setupAccount. */
function claimAndCreateProfile(db: Firestore, uid: string, profile: DocumentData, claimId = String(profile.usernameLower)) {
  const batch = writeBatch(db);
  batch.set(doc(db, "usernames", claimId), { uid, createdAt: serverTimestamp() });
  batch.set(doc(db, "profiles", uid), profile);
  return batch.commit();
}

const userData = (overrides: DocumentData = {}): DocumentData => ({
  email: "alice@example.com",
  privacy: { shareWatched: true, shareRatings: true },
  preferences: { favoriteGenres: [], preferredLanguage: null },
  schemaVersion: 2,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...overrides,
});

const listData = (overrides: DocumentData = {}): DocumentData => ({
  name: "Watchlist",
  description: "",
  visibility: "friends",
  createdAt: PAST,
  updatedAt: PAST,
  ...overrides,
});

const entryData = (movieId: number, overrides: DocumentData = {}): DocumentData => ({
  movieId,
  title: "The Matrix",
  posterPath: "/x.jpg",
  releaseDate: "1999-03-30",
  year: 1999,
  genreIds: [28, 878],
  voteAverage: 8.2,
  originalLanguage: "en",
  listIds: ["list1"],
  watched: false,
  watchedAt: null,
  rating: null,
  ratedAt: null,
  addedAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...overrides,
});

const activityData = (overrides: DocumentData = {}): DocumentData => ({
  type: "added",
  movieId: 603,
  title: "The Matrix",
  listId: "list1",
  listName: "Watchlist",
  rating: null,
  createdAt: serverTimestamp(),
  ...overrides,
});

const feedData = (overrides: DocumentData = {}): DocumentData => ({
  version: 1,
  events: [{ id: "watched:603", type: "watched", at: 1, movieId: 603, title: "The Matrix" }],
  updatedAt: serverTimestamp(),
  ...overrides,
});

/** A diary entry as logFilm writes it. */
const diaryData = (overrides: DocumentData = {}): DocumentData => ({
  movieId: 603,
  title: "The Matrix",
  posterPath: "/x.jpg",
  year: 1999,
  watchedOn: "2026-12-01",
  rating: 4.5,
  liked: true,
  rewatch: false,
  review: "Still holds up.",
  spoilers: false,
  tags: ["cinema"],
  visibility: "friends",
  source: "eyelevel",
  likes: {},
  lastLikedAt: null,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...overrides,
});

const commentData = (author: string, entryOwner: string, overrides: DocumentData = {}): DocumentData => ({
  author,
  entryOwner,
  text: "Great pick.",
  createdAt: serverTimestamp(),
  ...overrides,
});

const sharedIndexData = (overrides: DocumentData = {}): DocumentData => ({
  version: 1,
  movies: { "603": { t: "The Matrix", p: "/x.jpg", y: 1999, g: [28], l: ["list1"] } },
  lists: { list1: { n: "Watchlist", d: "", c: 1, u: 0 } },
  updatedAt: serverTimestamp(),
  ...overrides,
});

// ------------------------------------------------------------------ tests

describe("unauthenticated users", () => {
  beforeEach(async () => {
    await seedAccount("alice");
    await seedAccount("bob");
    await seed(async (db) => {
      const batch = writeBatch(db);
      batch.set(doc(db, "users/alice"), userData());
      batch.set(doc(db, "users/alice/watchlists/list1"), listData());
      batch.set(doc(db, "users/alice/library/603"), entryData(603));
      batch.set(doc(db, "users/alice/activity/act1"), activityData());
      batch.set(doc(db, "users/alice/shared/index"), sharedIndexData());
      batch.set(doc(db, "friendRequests/alice_bob"), { from: "alice", to: "bob", createdAt: PAST });
      batch.set(doc(db, "friendships/alice_carol"), { members: ["alice", "carol"], requestedBy: "carol", createdAt: PAST });
      await batch.commit();
    });
  });

  test("can check username availability with a get on usernames/{name}", async () => {
    const taken = await assertSucceeds(getDoc(doc(guestDb(), "usernames/alice")));
    expect(taken.data()?.uid).toBe("alice");
    const free = await assertSucceeds(getDoc(doc(guestDb(), "usernames/nobody")));
    expect(free.exists()).toBe(false);
  });

  test("cannot list usernames", async () => {
    await assertFails(getDocs(collection(guestDb(), "usernames")));
  });

  test("cannot get or list profiles", async () => {
    await assertFails(getDoc(doc(guestDb(), "profiles/alice")));
    await assertFails(getDocs(collection(guestDb(), "profiles")));
    await assertFails(getDocs(query(collection(guestDb(), "profiles"), where("discoverable", "==", true))));
  });

  test.each([
    "users/alice",
    "users/alice/watchlists/list1",
    "users/alice/library/603",
    "users/alice/activity/act1",
    "users/alice/shared/index",
    "friendRequests/alice_bob",
    "friendships/alice_carol",
  ])("cannot get %s", async (path) => {
    await assertFails(getDoc(doc(guestDb(), path)));
  });

  test("cannot run list queries on private data, requests or friendships", async () => {
    const db = guestDb();
    await assertFails(getDocs(collection(db, "users/alice/watchlists")));
    await assertFails(getDocs(collection(db, "users/alice/library")));
    await assertFails(getDocs(collection(db, "users/alice/activity")));
    await assertFails(getDocs(query(collection(db, "friendRequests"), where("to", "==", "bob"))));
    await assertFails(getDocs(query(collection(db, "friendships"), where("members", "array-contains", "alice"))));
  });

  test("cannot write anything", async () => {
    const db = guestDb();
    await assertFails(claimAndCreateProfile(db, "guest", profileData("guest")));
    await assertFails(setDoc(doc(db, "usernames/guest"), { uid: "guest", createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(db, "users/guest"), userData()));
    await assertFails(setDoc(doc(db, "friendRequests/guest_alice"), { from: "guest", to: "alice", createdAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(db, "usernames/alice")));
    await assertFails(deleteDoc(doc(db, "friendRequests/alice_bob")));
    // Not even no-op deletes of missing docs.
    await assertFails(deleteDoc(doc(db, "friendRequests/bob_alice")));
    await assertFails(deleteDoc(doc(db, "friendships/alice_bob")));
  });
});

describe("users/{uid} and its private subcollections", () => {
  beforeEach(async () => {
    await seedAccount("alice");
    await seedAccount("bob");
    await seedFriendship("alice", "bob");
  });

  test("owner can create, read, update and delete their user doc", async () => {
    const ref = doc(userDb("alice"), "users/alice");
    await assertSucceeds(setDoc(ref, userData({ email: null })));
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(updateDoc(ref, { privacy: { shareWatched: false, shareRatings: true }, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { privacy: { shareWatched: false }, updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(ref));
  });

  test.each<[string, DocumentData]>([
    ["an unknown key", { isAdmin: true }],
    ["a legacy key", { watchlist: [] }],
    ["an extra privacy key", { privacy: { shareWatched: true, shareRatings: true, shareEmail: true } }],
    ["a non-bool privacy flag", { privacy: { shareWatched: "yes", shareRatings: true } }],
    ["11 favorite genres", { preferences: { favoriteGenres: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], preferredLanguage: null } }],
    ["an invalid preferred language", { preferences: { favoriteGenres: [], preferredLanguage: "english" } }],
    ["a non-int schemaVersion", { schemaVersion: "2" }],
    ["an email over 254 chars", { email: `${"a".repeat(250)}@x.io` }],
    ["a lowercase streaming country", { streaming: { region: "us", services: [8] } }],
    ["streaming settings without services", { streaming: { region: "US" } }],
    ["an extra streaming key", { streaming: { region: "US", services: [8], shared: true } }],
    ["21 streaming services", { streaming: { region: "US", services: Array.from({ length: 21 }, (_, i) => i + 1) } }],
    ["non-list streaming services", { streaming: { region: "US", services: "8,9" } }],
  ])("owner cannot create a user doc with %s", async (_label, overrides) => {
    await assertFails(setDoc(doc(userDb("alice"), "users/alice"), userData(overrides)));
  });

  test("owner can save and change streaming settings; nobody else can read them", async () => {
    await seedDoc("users/alice", userData());
    const ref = doc(userDb("alice"), "users/alice");
    await assertSucceeds(updateDoc(ref, { streaming: { region: "US", services: [8, 258] }, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ref, { streaming: { region: "GB", services: [] }, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { streaming: { region: "GBR", services: [] }, updatedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(userDb("bob"), "users/bob"), userData({ streaming: { region: "FR", services: [11] } })));
    await assertFails(getDoc(doc(userDb("bob"), "users/alice")));
    await assertFails(updateDoc(doc(userDb("bob"), "users/alice"), { streaming: { region: "US", services: [] } }));
  });

  test("owner records the version of the community rules they agreed to (rulesAccepted, 1 to 100)", async () => {
    // At sign-up, in a new user doc, or later, in an existing one.
    await assertSucceeds(setDoc(doc(userDb("bob"), "users/bob"), userData({ rulesAccepted: 1 })));
    await seedDoc("users/alice", userData());
    const ref = doc(userDb("alice"), "users/alice");
    await assertSucceeds(updateDoc(ref, { rulesAccepted: 1 }));
    await assertFails(updateDoc(ref, { rulesAccepted: "yes" }));
    await assertFails(updateDoc(ref, { rulesAccepted: 1.5 }));
    await assertFails(updateDoc(ref, { rulesAccepted: 0 }));
    await assertFails(updateDoc(ref, { rulesAccepted: 101 }));
  });

  test("another signed-in user, even a friend, cannot read or write the user doc", async () => {
    await seedDoc("users/alice", userData());
    const bob = userDb("bob");
    await assertFails(getDoc(doc(bob, "users/alice")));
    await assertFails(setDoc(doc(bob, "users/alice"), userData()));
    await assertFails(updateDoc(doc(bob, "users/alice"), { updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(bob, "users/alice")));
    await assertFails(setDoc(doc(bob, "users/carol"), userData()));
  });

  test.each<[string, string, string, (id: string) => DocumentData]>([
    ["watchlists", "list1", "list2", () => listData()],
    ["library", "603", "604", (id) => entryData(Number(id))],
    ["activity", "act1", "act2", () => activityData()],
  ])("users/{uid}/%s is owner-only for reads and writes", async (sub, id, otherId, data) => {
    const alice = userDb("alice");
    const bob = userDb("bob"); // a friend of alice
    await assertSucceeds(setDoc(doc(alice, `users/alice/${sub}/${id}`), data(id)));
    await assertSucceeds(getDoc(doc(alice, `users/alice/${sub}/${id}`)));
    const listed = await assertSucceeds(getDocs(collection(alice, `users/alice/${sub}`)));
    expect(listed.docs.map((d) => d.id)).toEqual([id]);

    await assertFails(getDoc(doc(bob, `users/alice/${sub}/${id}`)));
    await assertFails(getDocs(collection(bob, `users/alice/${sub}`)));
    await assertFails(setDoc(doc(bob, `users/alice/${sub}/${otherId}`), data(otherId)));
    await assertFails(setDoc(doc(bob, `users/alice/${sub}/${id}`), data(id)));
    await assertFails(deleteDoc(doc(bob, `users/alice/${sub}/${id}`)));

    await assertSucceeds(deleteDoc(doc(alice, `users/alice/${sub}/${id}`)));
  });
});

describe("users/{uid}/shared/index", () => {
  const INDEX = "users/alice/shared/index";

  beforeEach(async () => {
    await seedAccount("alice");
    await seedAccount("bob");
    await seedAccount("carol");
    await seedFriendship("alice", "bob");
  });

  test("owner can create, update, read and delete it", async () => {
    const alice = userDb("alice");
    await assertSucceeds(setDoc(doc(alice, INDEX), sharedIndexData()));
    await assertSucceeds(setDoc(doc(alice, INDEX), sharedIndexData({ movies: {}, lists: {} })));
    const snap = await assertSucceeds(getDoc(doc(alice, INDEX)));
    expect(snap.data()?.movies).toEqual({});
    await assertSucceeds(deleteDoc(doc(alice, INDEX)));
  });

  test("a friend can read it; a non-friend cannot", async () => {
    await seedDoc(INDEX, sharedIndexData());
    const snap = await assertSucceeds(getDoc(doc(userDb("bob"), INDEX)));
    expect(snap.data()?.version).toBe(1);
    await assertFails(getDoc(doc(userDb("carol"), INDEX)));
  });

  test("a pending friend request does not grant access", async () => {
    await seedDoc(INDEX, sharedIndexData());
    await seedRequest("carol", "alice");
    await assertFails(getDoc(doc(userDb("carol"), INDEX)));
  });

  test("access ends when the friendship is deleted", async () => {
    await seedDoc(INDEX, sharedIndexData());
    await assertSucceeds(getDoc(doc(userDb("bob"), INDEX)));
    await seed((db) => deleteDoc(doc(db, "friendships/alice_bob")));
    await assertFails(getDoc(doc(userDb("bob"), INDEX)));
  });

  test("a friend cannot write it", async () => {
    const bob = userDb("bob");
    await assertFails(setDoc(doc(bob, INDEX), sharedIndexData()));
    await seedDoc(INDEX, sharedIndexData());
    await assertFails(setDoc(doc(bob, INDEX), sharedIndexData({ movies: {} })));
    await assertFails(updateDoc(doc(bob, INDEX), { movies: {}, updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(bob, INDEX)));
  });

  test("only the doc id `index` is allowed", async () => {
    const alice = userDb("alice");
    await assertFails(setDoc(doc(alice, "users/alice/shared/other"), sharedIndexData()));
    await seedDoc("users/alice/shared/other", sharedIndexData());
    await assertFails(getDoc(doc(alice, "users/alice/shared/other")));
    await assertFails(getDoc(doc(userDb("bob"), "users/alice/shared/other")));
    await assertFails(getDocs(collection(userDb("bob"), "users/alice/shared")));
  });

  test.each<[string, () => DocumentData]>([
    ["version 2", () => sharedIndexData({ version: 2 })],
    ["no version", () => without(sharedIndexData(), "version")],
    ["movies as a list", () => sharedIndexData({ movies: ["603"] })],
    ["lists as a string", () => sharedIndexData({ lists: "list1" })],
    ["a client-side updatedAt", () => sharedIndexData({ updatedAt: phoneTime() })],
    ["no updatedAt", () => without(sharedIndexData(), "updatedAt")],
    ["an extra key", () => sharedIndexData({ owner: "alice" })],
  ])("rejects an index with %s", async (_label, data) => {
    await assertFails(setDoc(doc(userDb("alice"), INDEX), data()));
  });

  // Up to 50 lists and 100 collections, every one of them visible to friends.
  test("a shared index with 150 friends-visible lists is accepted; 151 is refused", async () => {
    const lists = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`l${i}`, { n: `List ${i}`, d: "", c: 0, u: 0 }]));
    const ref = doc(userDb("alice"), INDEX);
    await assertFails(setDoc(ref, sharedIndexData({ lists: lists(151) })));
    await assertSucceeds(setDoc(ref, sharedIndexData({ lists: lists(150) })));
    await assertFails(setDoc(ref, sharedIndexData({ lists: lists(151) })));
  });
});

describe("profiles", () => {
  test("any signed-in user can get any profile", async () => {
    await seedAccount("alice", { discoverable: false });
    const snap = await assertSucceeds(getDoc(doc(userDb("bob"), "profiles/alice")));
    expect(snap.data()?.username).toBe("alice");
    await assertSucceeds(getDoc(doc(userDb("bob"), "profiles/nobody")));
  });

  test("list queries must be constrained to discoverable profiles", async () => {
    await seedAccount("alice");
    await seedAccount("bob");
    await seedAccount("dave", { discoverable: false });
    const profiles = collection(userDb("carol"), "profiles");

    await assertFails(getDocs(profiles));
    await assertFails(getDocs(query(profiles, where("usernameLower", "==", "dave"))));
    await assertFails(getDocs(query(profiles, where("discoverable", "==", false))));

    const all = await assertSucceeds(getDocs(query(profiles, where("discoverable", "==", true))));
    expect(all.docs.map((d) => d.id).sort()).toEqual(["alice", "bob"]);

    // The exact shape of searchProfiles' prefix query.
    const search = await assertSucceeds(
      getDocs(
        query(
          profiles,
          where("discoverable", "==", true),
          where("usernameLower", ">=", "da"),
          where("usernameLower", "<=", "da"),
          orderBy("usernameLower"),
          limit(10),
        ),
      ),
    );
    expect(search.empty).toBe(true);
  });

  describe("create", () => {
    test("succeeds together with the matching username claim in the same batch", async () => {
      await assertSucceeds(claimAndCreateProfile(userDb("alice"), "alice", profileData("alice", { username: "Alice_1", usernameLower: "alice_1" })));
    });

    test("is denied without a username claim", async () => {
      await assertFails(setDoc(doc(userDb("alice"), "profiles/alice"), profileData("alice")));
    });

    test("is denied when the username is claimed by someone else", async () => {
      await seedDoc("usernames/alice", { uid: "bob", createdAt: PAST });
      await assertFails(setDoc(doc(userDb("alice"), "profiles/alice"), profileData("alice")));
    });

    test("cannot create someone else's profile", async () => {
      await seedDoc("usernames/alice", { uid: "alice", createdAt: PAST });
      await assertFails(setDoc(doc(userDb("bob"), "profiles/alice"), profileData("alice")));
      await assertFails(claimAndCreateProfile(userDb("bob"), "alice", profileData("alice", { username: "alice2", usernameLower: "alice2" })));
    });

    describe("field validation", () => {
      // The claim is seeded with rules disabled so only the profile rule is exercised.
      async function createProfileOnly(profile: DocumentData) {
        await seedDoc(`usernames/${profile.usernameLower}`, { uid: "alice", createdAt: PAST });
        return setDoc(doc(userDb("alice"), "profiles/alice"), profile);
      }

      test("control: a valid profile passes when the claim is already held", async () => {
        await assertSucceeds(createProfileOnly(profileData("alice")));
      });

      test("accepts a bio of exactly 160 chars", async () => {
        await assertSucceeds(createProfileOnly(profileData("alice", { bio: "x".repeat(160) })));
      });

      test.each<[string, () => DocumentData]>([
        ["a username with invalid characters", () => profileData("alice", { username: "al-ice", usernameLower: "al-ice" })],
        ["a 2-char username", () => profileData("alice", { username: "al", usernameLower: "al" })],
        ["a 21-char username", () => profileData("alice", { username: "a".repeat(21), usernameLower: "a".repeat(21) })],
        ["usernameLower not matching username", () => profileData("alice", { username: "Alice", usernameLower: "alicia" })],
        ["an extra key", () => profileData("alice", { email: "alice@example.com" })],
        ["a missing key", () => without(profileData("alice"), "bio")],
        ["a 161-char bio", () => profileData("alice", { bio: "x".repeat(161) })],
        ["avatarColor 'red'", () => profileData("alice", { avatarColor: "red" })],
        ["avatarColor with 5 hex digits", () => profileData("alice", { avatarColor: "#12345" })],
        ["avatarColor with non-hex digits", () => profileData("alice", { avatarColor: "#GGGGGG" })],
        ["an empty displayName", () => profileData("alice", { displayName: "" })],
        ["a 41-char displayName", () => profileData("alice", { displayName: "x".repeat(41) })],
        ["a non-bool discoverable", () => profileData("alice", { discoverable: "yes" })],
        ["a non-bool allowFriendRequests", () => profileData("alice", { allowFriendRequests: 1 })],
        ["the uid of another user", () => profileData("alice", { uid: "bob" })],
        ["a client-side createdAt", () => profileData("alice", { createdAt: PAST })],
        ["a client-side updatedAt", () => profileData("alice", { updatedAt: PAST })],
      ])("rejects %s", async (_label, make) => {
        await assertFails(createProfileOnly(make()));
      });
    });
  });

  describe("update", () => {
    const ref = () => doc(userDb("alice"), "profiles/alice");

    beforeEach(async () => {
      await seedAccount("alice");
    });

    test("owner can edit fields when updatedAt is the request time", async () => {
      await assertSucceeds(
        updateDoc(ref(), {
          displayName: "Alice L",
          displayNameLower: "alice l",
          bio: "Hi",
          avatarColor: "#1E88E5",
          discoverable: false,
          allowFriendRequests: false,
          updatedAt: serverTimestamp(),
        }),
      );
    });

    test("updatedAt must be bumped to the request time", async () => {
      await assertFails(updateDoc(ref(), { bio: "Hi" }));
      await assertFails(updateDoc(ref(), { bio: "Hi", updatedAt: phoneTime() }));
    });

    test("createdAt is immutable", async () => {
      await assertFails(updateDoc(ref(), { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(ref(), { createdAt: Timestamp.fromMillis(0), updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(ref(), { createdAt: deleteField(), updatedAt: serverTimestamp() }));
    });

    test("field validation still applies", async () => {
      await assertFails(updateDoc(ref(), { bio: "x".repeat(161), updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(ref(), { isAdmin: true, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(ref(), { uid: "bob", updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(ref(), { avatarColor: "#fff", updatedAt: serverTimestamp() }));
    });

    test("cannot update or delete someone else's profile", async () => {
      await seedAccount("bob");
      await assertFails(updateDoc(doc(userDb("bob"), "profiles/alice"), { bio: "pwned", updatedAt: serverTimestamp() }));
      await assertFails(deleteDoc(doc(userDb("bob"), "profiles/alice")));
    });

    test("a new username must be claimed in the same batch", async () => {
      await assertFails(updateDoc(ref(), { username: "alice2", usernameLower: "alice2", updatedAt: serverTimestamp() }));
      await seedDoc("usernames/alice3", { uid: "bob", createdAt: PAST });
      await assertFails(updateDoc(ref(), { username: "alice3", usernameLower: "alice3", updatedAt: serverTimestamp() }));
    });

    test("changing only the case of the username needs no new claim", async () => {
      await assertSucceeds(updateDoc(ref(), { username: "ALICE", usernameLower: "alice", updatedAt: serverTimestamp() }));
    });

    test("owner can delete their profile, releasing its username in the same write", async () => {
      // On its own it would keep the name: names could be hoarded by deleting and re-creating profiles.
      await assertFails(deleteDoc(ref()));
      const db = userDb("alice");
      const batch = writeBatch(db);
      batch.delete(doc(db, "profiles/alice"));
      batch.delete(doc(db, "usernames/alice"));
      await assertSucceeds(batch.commit());
    });
  });
});

describe("usernames", () => {
  const claim = (uid: string) => ({ uid, createdAt: serverTimestamp() });

  test("signed-in users can get a claim but not list them", async () => {
    await seedAccount("alice");
    await assertSucceeds(getDoc(doc(userDb("bob"), "usernames/alice")));
    await assertFails(getDocs(collection(userDb("bob"), "usernames")));
  });

  test("a claim without a matching profile in the same batch is denied", async () => {
    await assertFails(setDoc(doc(userDb("alice"), "usernames/alice"), claim("alice")));
  });

  test("cannot claim a name the creator's profile does not use", async () => {
    await seedAccount("alice");
    await assertFails(setDoc(doc(userDb("alice"), "usernames/alice_alt"), claim("alice")));
  });

  test("cannot claim on behalf of another user", async () => {
    // bob's profile already uses "bob", so only the claim's uid is under test.
    await seedDoc("profiles/bob", profileData("bob"));
    await assertFails(setDoc(doc(userDb("bob"), "usernames/bob"), claim("alice")));
    await assertSucceeds(setDoc(doc(userDb("bob"), "usernames/bob"), claim("bob")));
  });

  test.each<[string, DocumentData]>([
    ["an extra key", { uid: "alice", createdAt: serverTimestamp(), admin: true }],
    ["a client-side createdAt", { uid: "alice", createdAt: PAST }],
  ])("rejects a claim with %s", async (_label, data) => {
    const alice = userDb("alice");
    const batch = writeBatch(alice);
    batch.set(doc(alice, "usernames/alice"), data);
    batch.set(doc(alice, "profiles/alice"), profileData("alice"));
    await assertFails(batch.commit());
  });

  test("cannot overwrite an existing claim (username already taken)", async () => {
    await seedAccount("alice");
    await assertFails(claimAndCreateProfile(userDb("bob"), "bob", profileData("bob", { username: "Alice", usernameLower: "alice" })));
    await assertFails(setDoc(doc(userDb("alice"), "usernames/alice"), claim("alice")));
    expect((await readAsAdmin("usernames/alice"))?.uid).toBe("alice");
  });

  test.each(["Alice", "al", "a".repeat(21), "al-ice", "al ice", "alicé"])("cannot claim the invalid id %p", async (name) => {
    // The profile already uses `name`, so only the id pattern is under test.
    await seedDoc("profiles/alice", profileData("alice", { usernameLower: name }));
    await assertFails(setDoc(doc(userDb("alice"), `usernames/${name}`), claim("alice")));
  });

  test("control: a lowercase id used by the profile can be claimed", async () => {
    await seedDoc("profiles/alice", profileData("alice", { username: "Alice_9", usernameLower: "alice_9" }));
    await assertSucceeds(setDoc(doc(userDb("alice"), "usernames/alice_9"), claim("alice")));
  });

  describe("releasing a claim", () => {
    beforeEach(async () => {
      await seedAccount("alice");
    });

    test("is denied while the profile still uses it", async () => {
      await assertFails(deleteDoc(doc(userDb("alice"), "usernames/alice")));
    });

    test("is denied for someone else's claim, even an unused one", async () => {
      await seedDoc("usernames/old_alice", { uid: "alice", createdAt: PAST });
      await assertFails(deleteDoc(doc(userDb("bob"), "usernames/old_alice")));
      await assertSucceeds(deleteDoc(doc(userDb("alice"), "usernames/old_alice")));
    });

    test("username change batch (create new + delete old + update profile) succeeds", async () => {
      const alice = userDb("alice");
      const batch = writeBatch(alice);
      batch.set(doc(alice, "usernames/alice_new"), claim("alice"));
      batch.delete(doc(alice, "usernames/alice"));
      batch.update(doc(alice, "profiles/alice"), { username: "Alice_New", usernameLower: "alice_new", updatedAt: serverTimestamp() });
      await assertSucceeds(batch.commit());
      expect(await readAsAdmin("usernames/alice")).toBeUndefined();
      expect((await readAsAdmin("usernames/alice_new"))?.uid).toBe("alice");
      // The released name is free for someone else.
      await assertSucceeds(claimAndCreateProfile(userDb("bob"), "bob", profileData("bob", { username: "alice", usernameLower: "alice" })));
    });

    test("a username change that keeps the old claim is denied (no hoarding)", async () => {
      const alice = userDb("alice");
      const batch = writeBatch(alice);
      batch.set(doc(alice, "usernames/alice_new"), claim("alice"));
      batch.update(doc(alice, "profiles/alice"), { username: "Alice_New", usernameLower: "alice_new", updatedAt: serverTimestamp() });
      await assertFails(batch.commit());
      expect(await readAsAdmin("usernames/alice_new")).toBeUndefined();
      expect((await readAsAdmin("profiles/alice"))?.usernameLower).toBe("alice");
    });

    test("a username change is allowed when the old claim is already gone", async () => {
      await seed((db) => deleteDoc(doc(db, "usernames/alice")));
      const alice = userDb("alice");
      const batch = writeBatch(alice);
      batch.set(doc(alice, "usernames/alice_new"), claim("alice"));
      batch.update(doc(alice, "profiles/alice"), { username: "Alice_New", usernameLower: "alice_new", updatedAt: serverTimestamp() });
      await assertSucceeds(batch.commit());
    });

    test("deleting the old claim without moving the profile is denied", async () => {
      const alice = userDb("alice");
      const batch = writeBatch(alice);
      batch.set(doc(alice, "usernames/alice_new"), claim("alice"));
      batch.delete(doc(alice, "usernames/alice"));
      await assertFails(batch.commit());
    });

    test("can be released once the profile is gone (as older rules could leave it)", async () => {
      await testEnv.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), "profiles/alice")));
      await assertSucceeds(deleteDoc(doc(userDb("alice"), "usernames/alice")));
    });

    test("can be released in the same batch that deletes the profile", async () => {
      const alice = userDb("alice");
      const batch = writeBatch(alice);
      batch.delete(doc(alice, "profiles/alice"));
      batch.delete(doc(alice, "usernames/alice"));
      await assertSucceeds(batch.commit());
    });
  });
});

describe("watchlists", () => {
  const ref = () => doc(userDb("alice"), "users/alice/watchlists/list1");

  test("a valid list can be created and updated; createdAt is immutable", async () => {
    await assertSucceeds(setDoc(ref(), listData({ name: "x".repeat(60), description: "d".repeat(280), visibility: "private" })));
    await assertSucceeds(updateDoc(ref(), { name: "Renamed", visibility: "friends", updatedAt: Timestamp.now() }));
    await assertFails(updateDoc(ref(), { createdAt: Timestamp.now(), updatedAt: Timestamp.now() }));
  });

  test.each<[string, () => DocumentData]>([
    ["an empty name", () => listData({ name: "" })],
    ["a 61-char name", () => listData({ name: "x".repeat(61) })],
    ["a 281-char description", () => listData({ description: "d".repeat(281) })],
    ["visibility 'public'", () => listData({ visibility: "public" })],
    ["an extra key", () => listData({ movies: [603] })],
    ["a non-timestamp createdAt", () => listData({ createdAt: "2024-01-01" })],
    ["no updatedAt", () => without(listData(), "updatedAt")],
  ])("rejects a list with %s", async (_label, data) => {
    await assertFails(setDoc(ref(), data()));
  });

  test("a list with a valid collection marker can be created and updated; unknown keys in it, an empty `with` or a 61-character fromTitle are refused", async () => {
    // Its source is the pick's token: 20 letters and digits.
    const marker = { with: ["Sam"], fromTitle: "Watchlist", fromName: "Alex", source: "Tk7p4QxMn23aB9cD5eF1" };
    await assertSucceeds(setDoc(ref(), listData({ name: "Alex & Sam", visibility: "private", collection: marker })));
    await assertSucceeds(updateDoc(ref(), { name: "Alex & Sam: Friday", visibility: "friends", updatedAt: Timestamp.now() }));
    expect((await readAsAdmin("users/alice/watchlists/list1"))?.collection).toEqual(marker);
    await assertFails(updateDoc(ref(), { "collection.with": [], updatedAt: Timestamp.now() }));

    const other = (id: string) => doc(userDb("alice"), `users/alice/watchlists/${id}`);
    const longest = { with: Array.from({ length: 10 }, (_, i) => `Person ${i}`), fromTitle: "t".repeat(60), fromName: "n".repeat(60), source: "s".repeat(20) };
    await assertSucceeds(setDoc(other("list2"), listData({ collection: longest })));
    await assertFails(setDoc(other("list3"), listData({ collection: { ...marker, extra: true } })));
    await assertFails(setDoc(other("list3"), listData({ collection: { ...marker, with: [] } })));
    await assertFails(setDoc(other("list3"), listData({ collection: { ...marker, fromTitle: "t".repeat(61) } })));
    await assertFails(setDoc(other("list3"), listData({ collection: { ...marker, with: [...longest.with, "One more"] } })));
    await assertFails(setDoc(other("list3"), listData({ collection: { ...marker, fromName: "n".repeat(61) } })));
    // A source that isn't a pick's token: a send's code and a uid (C1), one too long or short, other characters, not a string.
    for (const source of ["K7P4QXMN23_sam", "s".repeat(21), "s".repeat(19), "s".repeat(80), "Tk7p4QxMn23aB9cD5eF-", 12345]) {
      await assertFails(setDoc(other("list3"), listData({ collection: { ...marker, source } })));
    }
    await assertFails(setDoc(other("list3"), listData({ collection: without(marker, "source") })));
    await assertFails(setDoc(other("list3"), listData({ collection: true })));
  });

  test("a collection's `with` holds only names of 1–60 characters, all ten checked (probe A6)", async () => {
    const at = (id: string) => doc(userDb("alice"), `users/alice/watchlists/${id}`);
    const withNames = (names: unknown[]) => listData({ collection: { with: names, fromTitle: "Watchlist", fromName: "Alex", source: "Tk7p4QxMn23aB9cD5eF1" } });
    await assertFails(setDoc(at("list2"), withNames([{ a: "x".repeat(5000) }, 5, null])));
    const ten = Array.from({ length: 10 }, (_, i) => `Person ${i} `.padEnd(60, "x"));
    await assertFails(setDoc(at("list2"), withNames([""])));
    await assertFails(setDoc(at("list2"), withNames(["n".repeat(61)])));
    await assertFails(setDoc(at("list2"), withNames(["Sam", null])));
    await assertFails(setDoc(at("list2"), withNames([...ten.slice(0, 9), 7])));
    await assertSucceeds(setDoc(at("list2"), withNames(ten)));
  });
});

describe("library entries", () => {
  const ref = (movieId = "603") => doc(userDb("alice"), `users/alice/library/${movieId}`);

  test("a valid entry can be created and updated", async () => {
    await assertSucceeds(setDoc(ref(), entryData(603)));
    await assertSucceeds(
      setDoc(ref(), entryData(603, { watched: true, watchedAt: Timestamp.now(), rating: 5, ratedAt: Timestamp.now(), addedAt: PAST })),
    );
    await assertSucceeds(updateDoc(ref(), { rating: 1, updatedAt: serverTimestamp() }));
  });

  test.each<[string, DocumentData]>([
    ["rating 1", { rating: 1 }],
    ["rating 5", { rating: 5 }],
    ["a half-star rating", { rating: 3.5 }],
    ["rating ½", { rating: 0.5 }],
    ["rating null", { rating: null }],
    ["a like", { liked: true, watched: true, watchedAt: Timestamp.now() }],
    ["50 listIds", { listIds: Array.from({ length: 50 }, (_, i) => `list${i}`) }],
    ["no listIds (watched only)", { listIds: [], watched: true, watchedAt: Timestamp.now() }],
    ["null optional fields", { posterPath: null, releaseDate: null, year: null, originalLanguage: null }],
  ])("accepts an entry with %s", async (_label, overrides) => {
    await assertSucceeds(setDoc(ref(), entryData(603, overrides)));
  });

  test.each<[string, () => DocumentData]>([
    ["a movieId different from the doc id", () => entryData(604)],
    ["a string movieId", () => entryData(603, { movieId: "603" })],
    ["a fractional movieId", () => entryData(603, { movieId: 603.5 })],
    ["rating 0", () => entryData(603, { rating: 0 })],
    ["rating 6", () => entryData(603, { rating: 6 })],
    ["rating 5.5", () => entryData(603, { rating: 5.5 })],
    ["a rating between half stars", () => entryData(603, { rating: 3.3 })],
    ["a non-bool liked", () => entryData(603, { liked: "yes" })],
    ["a string rating", () => entryData(603, { rating: "4" })],
    ["listIds as a string", () => entryData(603, { listIds: "list1" })],
    ["an extra key", () => entryData(603, { notes: "secret" })],
    ["a client-side updatedAt", () => entryData(603, { updatedAt: phoneTime() })],
    ["no updatedAt", () => without(entryData(603), "updatedAt")],
    ["an empty title", () => entryData(603, { title: "" })],
    ["21 genre ids", () => entryData(603, { genreIds: Array.from({ length: 21 }, (_, i) => i) })],
    ["a string voteAverage", () => entryData(603, { voteAverage: "8.2" })],
    ["a non-bool watched", () => entryData(603, { watched: "yes" })],
    ["a null addedAt", () => entryData(603, { addedAt: null })],
  ])("rejects an entry with %s", async (_label, data) => {
    await assertFails(setDoc(ref(), data()));
  });

  // In every one of 50 lists and 100 collections.
  test("a library entry in 150 lists is accepted; 151 is refused", async () => {
    const lists = (count: number) => Array.from({ length: count }, (_, i) => `list${i}`);
    await assertFails(setDoc(ref(), entryData(603, { listIds: lists(151) })));
    await assertSucceeds(setDoc(ref(), entryData(603, { listIds: lists(150) })));
    await assertFails(setDoc(ref(), entryData(603, { listIds: lists(151) })));
  });

  test("movieId must be a positive integer, even when it matches the doc id", async () => {
    await assertFails(setDoc(ref("0"), entryData(0)));
    await assertFails(setDoc(ref("-1"), entryData(-1)));
    await assertFails(setDoc(ref("603.5"), entryData(603.5)));
  });

  test("an update must set updatedAt to the request time", async () => {
    await seedDoc("users/alice/library/603", entryData(603));
    await assertFails(updateDoc(ref(), { watched: true }));
    await assertFails(updateDoc(ref(), { watched: true, updatedAt: phoneTime() }));
    await assertSucceeds(updateDoc(ref(), { watched: true, updatedAt: serverTimestamp() }));
  });
});

describe("activity", () => {
  const activity = () => collection(userDb("alice"), "users/alice/activity");

  test.each([
    "added",
    "removed",
    "rated",
    "unrated",
    "watched",
    "unwatched",
    "list_created",
    "list_updated",
    "list_deleted",
    "friend_added",
    "liked",
    "unliked",
    "logged",
    "imported",
  ])("a valid %s entry can be created", async (type) => {
    await assertSucceeds(setDoc(doc(activity()), activityData({ type })));
  });

  test("a half-star rating and an import count are fine", async () => {
    await assertSucceeds(setDoc(doc(activity()), activityData({ type: "rated", rating: 3.5 })));
    await assertSucceeds(setDoc(doc(activity()), activityData({ type: "imported", movieId: null, title: "Letterboxd", listId: null, listName: null, count: 120 })));
  });

  test("entries cannot be updated, not even by the owner", async () => {
    await seedDoc("users/alice/activity/act1", activityData({ createdAt: PAST }));
    await assertFails(updateDoc(doc(activity(), "act1"), { title: "Changed" }));
    await assertFails(setDoc(doc(activity(), "act1"), activityData()));
  });

  test("owner can read and delete entries", async () => {
    await seedDoc("users/alice/activity/act1", activityData({ createdAt: PAST }));
    await assertSucceeds(getDocs(activity()));
    await assertSucceeds(deleteDoc(doc(activity(), "act1")));
  });

  test.each<[string, DocumentData]>([
    ["an unknown type", { type: "hacked" }],
    ["a client-side createdAt", { createdAt: phoneTime() }],
    ["an extra key", { extra: 1 }],
    ["rating 6", { type: "rated", rating: 6 }],
    ["a rating between half stars", { type: "rated", rating: 2.2 }],
    ["a negative count", { type: "imported", count: -1 }],
    ["a fractional count", { type: "imported", count: 1.5 }],
    ["a string movieId", { movieId: "603" }],
    ["a 61-char listName", { listName: "x".repeat(61) }],
  ])("rejects an entry with %s", async (_label, overrides) => {
    await assertFails(setDoc(doc(activity()), activityData(overrides)));
  });
});

describe("friendRequests", () => {
  const request = (from: string, to: string) => ({ from, to, createdAt: serverTimestamp() });
  const send = (me: string, id: string, data: DocumentData) => setDoc(doc(userDb(me), "friendRequests", id), data);

  beforeEach(async () => {
    await seedAccount("alice");
    await seedAccount("bob");
    await seedAccount("carol");
  });

  test("a valid request can be created", async () => {
    await assertSucceeds(send("alice", "alice_bob", request("alice", "bob")));
  });

  test("self-requests are denied", async () => {
    await assertFails(send("alice", "alice_alice", request("alice", "alice")));
  });

  test("the id must be `${from}_${to}`", async () => {
    await assertFails(send("alice", "bob_alice", request("alice", "bob")));
    await assertFails(send("alice", "alice_carol", request("alice", "bob")));
  });

  test("from must be the signed-in user", async () => {
    await assertFails(send("alice", "alice_carol", request("bob", "carol")));
    await assertFails(send("alice", "bob_carol", request("bob", "carol")));
    await assertFails(send("alice", "bob_alice", request("bob", "alice")));
  });

  test("the recipient must have a profile", async () => {
    await assertFails(send("alice", "alice_dave", request("alice", "dave")));
  });

  test("the recipient must allow friend requests", async () => {
    await seedAccount("dave", { allowFriendRequests: false });
    await assertFails(send("alice", "alice_dave", request("alice", "dave")));
  });

  test("the sender must have a profile", async () => {
    await assertFails(send("eve", "eve_bob", request("eve", "bob")));
  });

  test("denied when already friends", async () => {
    await seedFriendship("alice", "bob");
    await assertFails(send("alice", "alice_bob", request("alice", "bob")));
  });

  test("denied when the other user's request is pending", async () => {
    await seedRequest("bob", "alice");
    await assertFails(send("alice", "alice_bob", request("alice", "bob")));
  });

  test("duplicates are denied (a second write to the same id is an update)", async () => {
    await assertSucceeds(send("alice", "alice_bob", request("alice", "bob")));
    await assertFails(send("alice", "alice_bob", request("alice", "bob")));
  });

  test.each<[string, string, DocumentData]>([
    ["an extra key", "alice_bob", { from: "alice", to: "bob", createdAt: serverTimestamp(), message: "hi" }],
    ["a client-side createdAt", "alice_bob", { from: "alice", to: "bob", createdAt: PAST }],
    ["a non-string recipient", "alice_42", { from: "alice", to: 42, createdAt: serverTimestamp() }],
  ])("rejects a request with %s", async (_label, id, data) => {
    await assertFails(send("alice", id, data));
  });

  describe("reading", () => {
    beforeEach(async () => {
      await seedRequest("alice", "bob");
    });

    test("only the two parties can get a request", async () => {
      await assertSucceeds(getDoc(doc(userDb("alice"), "friendRequests/alice_bob")));
      await assertSucceeds(getDoc(doc(userDb("bob"), "friendRequests/alice_bob")));
      await assertFails(getDoc(doc(userDb("carol"), "friendRequests/alice_bob")));
    });

    test("a third user is denied even for a non-existent id involving others", async () => {
      await assertFails(getDoc(doc(userDb("carol"), "friendRequests/bob_alice")));
      await assertFails(getDoc(doc(userDb("carol"), "friendRequests/alice_dave")));
      // A party may check for a (missing) request involving themselves.
      const own = await assertSucceeds(getDoc(doc(userDb("alice"), "friendRequests/bob_alice")));
      expect(own.exists()).toBe(false);
    });

    test("incoming and outgoing list queries succeed for the signed-in user", async () => {
      const incoming = await assertSucceeds(getDocs(query(collection(userDb("bob"), "friendRequests"), where("to", "==", "bob"))));
      expect(incoming.docs.map((d) => d.id)).toEqual(["alice_bob"]);
      const outgoing = await assertSucceeds(getDocs(query(collection(userDb("alice"), "friendRequests"), where("from", "==", "alice"))));
      expect(outgoing.docs.map((d) => d.id)).toEqual(["alice_bob"]);
    });

    test("list queries about other users, or unfiltered, are denied", async () => {
      const requests = collection(userDb("carol"), "friendRequests");
      await assertFails(getDocs(query(requests, where("to", "==", "bob"))));
      await assertFails(getDocs(query(requests, where("from", "==", "alice"))));
      await assertFails(getDocs(requests));
    });
  });

  describe("deleting", () => {
    beforeEach(async () => {
      await seedRequest("alice", "bob");
    });

    test("the sender can cancel", async () => {
      await assertSucceeds(deleteDoc(doc(userDb("alice"), "friendRequests/alice_bob")));
    });

    test("the recipient can decline", async () => {
      await assertSucceeds(deleteDoc(doc(userDb("bob"), "friendRequests/alice_bob")));
    });

    test("a third party cannot delete", async () => {
      await assertFails(deleteDoc(doc(userDb("carol"), "friendRequests/alice_bob")));
    });

    test("deleting an already-removed request is an allowed no-op for either party", async () => {
      // e.g. it was accepted or cancelled in the meantime
      await seed((db) => deleteDoc(doc(db, "friendRequests/alice_bob")));
      await assertSucceeds(deleteDoc(doc(userDb("alice"), "friendRequests/alice_bob")));
      await assertSucceeds(deleteDoc(doc(userDb("bob"), "friendRequests/alice_bob")));
    });

    test("deleting a missing request whose id does not include you is denied", async () => {
      await assertFails(deleteDoc(doc(userDb("carol"), "friendRequests/bob_alice")));
      await assertFails(deleteDoc(doc(userDb("carol"), "friendRequests/carolx_bob")));
    });

    test("an existing request is judged by its from/to, not by its id", async () => {
      await seedDoc("friendRequests/carol_dave", { from: "alice", to: "bob", createdAt: PAST });
      await assertFails(deleteDoc(doc(userDb("carol"), "friendRequests/carol_dave")));
      await assertSucceeds(deleteDoc(doc(userDb("bob"), "friendRequests/carol_dave")));
    });

    test("nobody can update a request", async () => {
      await assertFails(updateDoc(doc(userDb("alice"), "friendRequests/alice_bob"), { createdAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(userDb("bob"), "friendRequests/alice_bob"), { to: "carol" }));
    });
  });
});

describe("friendships", () => {
  const friendship = (members: string[], requestedBy: string) => ({ members, requestedBy, createdAt: serverTimestamp() });

  /** The accept batch: create the friendship and (optionally) delete a request. */
  function accept(me: string, id: string, data: DocumentData, deleteRequest: string | null) {
    const db = userDb(me);
    const batch = writeBatch(db);
    batch.set(doc(db, "friendships", id), data);
    if (deleteRequest) batch.delete(doc(db, "friendRequests", deleteRequest));
    return batch.commit();
  }

  beforeEach(async () => {
    await seedAccount("alice");
    await seedAccount("bob");
    await seedAccount("carol");
    await seedRequest("alice", "bob"); // alice asked bob
  });

  test("the recipient can accept: create the friendship and delete the request in one batch", async () => {
    await assertSucceeds(accept("bob", "alice_bob", friendship(["alice", "bob"], "alice"), "alice_bob"));
    expect(await readAsAdmin("friendRequests/alice_bob")).toBeUndefined();
    expect((await readAsAdmin("friendships/alice_bob"))?.members).toEqual(["alice", "bob"]);
  });

  test("denied without a pending request", async () => {
    await assertFails(accept("carol", "alice_carol", friendship(["alice", "carol"], "alice"), null));
    await assertFails(accept("carol", "alice_carol", friendship(["alice", "carol"], "alice"), "alice_carol"));
  });

  test("the sender cannot create the friendship from their own request", async () => {
    await assertFails(accept("alice", "alice_bob", friendship(["alice", "bob"], "bob"), "alice_bob"));
    await assertFails(accept("alice", "alice_bob", friendship(["alice", "bob"], "alice"), "alice_bob"));
  });

  test("denied when the request is not deleted in the same batch", async () => {
    await assertFails(accept("bob", "alice_bob", friendship(["alice", "bob"], "alice"), null));
  });

  test("members must be sorted and match the id", async () => {
    await assertFails(accept("bob", "alice_bob", friendship(["bob", "alice"], "alice"), "alice_bob"));
    await assertFails(accept("bob", "bob_alice", friendship(["alice", "bob"], "alice"), "alice_bob"));
    await assertFails(accept("bob", "bob_alice", friendship(["bob", "alice"], "alice"), "alice_bob"));
  });

  test("an outsider cannot create a friendship between others", async () => {
    await assertFails(accept("carol", "alice_bob", friendship(["alice", "bob"], "alice"), null));
    await assertFails(accept("carol", "alice_bob", friendship(["alice", "bob"], "alice"), "alice_bob"));
    // ...not even by consuming a request they received from one of them.
    await seedRequest("alice", "carol");
    await assertFails(accept("carol", "alice_bob", friendship(["alice", "bob"], "alice"), "alice_carol"));
  });

  test("requestedBy must be the other member", async () => {
    // bob holds a request from carol; it cannot be used to befriend alice.
    await seedRequest("carol", "bob");
    await assertFails(accept("bob", "alice_bob", friendship(["alice", "bob"], "carol"), "carol_bob"));
  });

  test.each<[string, DocumentData]>([
    ["an extra key", { ...friendship(["alice", "bob"], "alice"), note: "hi" }],
    ["a client-side createdAt", { members: ["alice", "bob"], requestedBy: "alice", createdAt: PAST }],
    ["three members", friendship(["alice", "bob", "carol"], "alice")],
  ])("rejects a friendship with %s", async (_label, data) => {
    await assertFails(accept("bob", "alice_bob", data, "alice_bob"));
  });

  describe("existing friendships", () => {
    beforeEach(async () => {
      await seedFriendship("alice", "bob");
    });

    test("only members can get it", async () => {
      await assertSucceeds(getDoc(doc(userDb("alice"), "friendships/alice_bob")));
      await assertSucceeds(getDoc(doc(userDb("bob"), "friendships/alice_bob")));
      await assertFails(getDoc(doc(userDb("carol"), "friendships/alice_bob")));
    });

    test("members can list their friendships with array-contains", async () => {
      const res = await assertSucceeds(getDocs(query(collection(userDb("alice"), "friendships"), where("members", "array-contains", "alice"))));
      expect(res.docs.map((d) => d.id)).toEqual(["alice_bob"]);
    });

    test("outsiders cannot list someone else's friendships; unfiltered lists are denied", async () => {
      await assertFails(getDocs(query(collection(userDb("carol"), "friendships"), where("members", "array-contains", "alice"))));
      await assertFails(getDocs(collection(userDb("alice"), "friendships")));
    });

    test("either member can delete it; an outsider cannot", async () => {
      await assertFails(deleteDoc(doc(userDb("carol"), "friendships/alice_bob")));
      await assertSucceeds(deleteDoc(doc(userDb("bob"), "friendships/alice_bob")));
      await seedFriendship("alice", "bob");
      await assertSucceeds(deleteDoc(doc(userDb("alice"), "friendships/alice_bob")));
    });

    test("updates are denied", async () => {
      await assertFails(updateDoc(doc(userDb("alice"), "friendships/alice_bob"), { requestedBy: "alice" }));
      await assertFails(accept("bob", "alice_bob", friendship(["alice", "bob"], "alice"), "alice_bob"));
    });

    test("an existing friendship is judged by its members, not by its id", async () => {
      await seedDoc("friendships/carol_dave", { members: ["alice", "bob"], requestedBy: "alice", createdAt: PAST });
      await assertFails(deleteDoc(doc(userDb("carol"), "friendships/carol_dave")));
      await assertSucceeds(deleteDoc(doc(userDb("alice"), "friendships/carol_dave")));
    });
  });

  test("deleting an already-removed friendship is an allowed no-op for its members only", async () => {
    // friendships/alice_bob does not exist (e.g. the other member just removed it)
    await assertSucceeds(deleteDoc(doc(userDb("alice"), "friendships/alice_bob")));
    await assertSucceeds(deleteDoc(doc(userDb("bob"), "friendships/alice_bob")));
    await assertFails(deleteDoc(doc(userDb("carol"), "friendships/alice_bob")));
    await assertFails(deleteDoc(doc(userDb("carol"), "friendships/carolx_dave")));
  });
});

describe("legacy v1 user docs", () => {
  const legacy = {
    name: "Alice",
    watchlist: [{ id: 603, title: "The Matrix", poster_path: "/x.jpg", release_date: "1999-03-30", genre_ids: [28, 878], vote_average: 8.2 }],
    friends: [{ id: "bob", name: "Bob" }],
  };
  const ref = () => doc(userDb("alice"), "users/alice");

  beforeEach(async () => {
    await seedDoc("users/alice", legacy);
  });

  test("owner can read it; others cannot", async () => {
    const snap = await assertSucceeds(getDoc(ref()));
    expect(snap.data()).toEqual(legacy);
    await assertFails(getDoc(doc(userDb("bob"), "users/alice")));
  });

  test("owner can update privacy and schemaVersion without touching legacy fields", async () => {
    await assertSucceeds(updateDoc(ref(), { privacy: { shareWatched: true, shareRatings: false }, schemaVersion: 2, updatedAt: serverTimestamp() }));
    const after = await readAsAdmin("users/alice");
    expect(after).toMatchObject(legacy);
    expect(after?.schemaVersion).toBe(2);
  });

  test("a merge-set of the v2 fields (as setupAccount writes) is allowed", async () => {
    await assertSucceeds(
      setDoc(
        ref(),
        {
          email: "alice@example.com",
          privacy: { shareWatched: true, shareRatings: true },
          preferences: { favoriteGenres: [], preferredLanguage: null },
          schemaVersion: 2,
          migratedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      ),
    );
    expect(await readAsAdmin("users/alice")).toMatchObject(legacy);
  });

  test.each<[string, DocumentData]>([
    ["replacing watchlist", { watchlist: [] }],
    ["appending to watchlist", { watchlist: arrayUnion({ id: 550, title: "Fight Club" }) }],
    ["deleting watchlist", { watchlist: deleteField() }],
    ["changing name", { name: "Mallory" }],
    ["changing friends", { friends: [] }],
  ])("modifying legacy fields is denied: %s", async (_label, patch) => {
    await assertFails(updateDoc(ref(), { ...patch, schemaVersion: 2, updatedAt: serverTimestamp() }));
  });

  test("overwriting the doc without merge (dropping legacy fields) is denied", async () => {
    await assertFails(setDoc(ref(), userData()));
  });
});

describe("users/{uid}/shared/feed", () => {
  const FEED = "users/alice/shared/feed";

  beforeEach(async () => {
    await seedAccount("alice");
    await seedAccount("bob");
    await seedAccount("carol");
    await seedFriendship("alice", "bob");
  });

  test("the owner writes and reads it; friends read it; others can't", async () => {
    const alice = userDb("alice");
    await assertSucceeds(setDoc(doc(alice, FEED), feedData()));
    await assertSucceeds(setDoc(doc(alice, FEED), feedData({ events: [] })));
    await assertSucceeds(getDoc(doc(alice, FEED)));
    await assertSucceeds(getDoc(doc(userDb("bob"), FEED)));
    await assertFails(getDoc(doc(userDb("carol"), FEED)));
    await assertFails(getDoc(doc(guestDb(), FEED)));
    await assertSucceeds(deleteDoc(doc(alice, FEED)));
  });

  test("a friend can't write it", async () => {
    const bob = userDb("bob");
    await assertFails(setDoc(doc(bob, FEED), feedData()));
    await seedDoc(FEED, feedData({ updatedAt: PAST }));
    await assertFails(updateDoc(doc(bob, FEED), { events: [], updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(bob, FEED)));
  });

  test.each<[string, () => DocumentData]>([
    ["version 2", () => feedData({ version: 2 })],
    ["events as a map", () => feedData({ events: { a: 1 } })],
    ["51 events", () => feedData({ events: Array.from({ length: 51 }, (_, i) => ({ id: `e${i}`, type: "watched", at: i, movieId: i + 1 })) })],
    ["a client-side updatedAt", () => feedData({ updatedAt: phoneTime() })],
    ["no updatedAt", () => without(feedData(), "updatedAt")],
    ["an extra key", () => feedData({ owner: "alice" })],
  ])("rejects a feed with %s", async (_label, data) => {
    await assertFails(setDoc(doc(userDb("alice"), FEED), data()));
  });
});

describe("diary entries", () => {
  const ENTRY = "users/alice/diary/e1";
  const seedEntry = (overrides: DocumentData = {}, path = ENTRY) => seedDoc(path, diaryData({ createdAt: PAST, updatedAt: PAST, ...overrides }));
  const like = (who: string, at: unknown = serverTimestamp()) => [new FieldPath("likes", who), at, "lastLikedAt", serverTimestamp()] as const;

  beforeEach(async () => {
    await seedAccount("alice");
    await seedAccount("bob");
    await seedAccount("carol");
    await seedFriendship("alice", "bob");
  });

  test("the owner logs a film, stamped now", async () => {
    await assertSucceeds(setDoc(doc(userDb("alice"), ENTRY), diaryData()));
  });

  test("a log made here can't be backdated; an imported one keeps when it was logged", async () => {
    const alice = userDb("alice");
    await assertFails(setDoc(doc(alice, ENTRY), diaryData({ createdAt: PAST })));
    await assertSucceeds(setDoc(doc(alice, ENTRY), diaryData({ source: "letterboxd", createdAt: PAST })));
    await assertSucceeds(setDoc(doc(alice, "users/alice/diary/e2"), diaryData({ source: "imdb", createdAt: PAST })));
    await assertFails(setDoc(doc(alice, "users/alice/diary/e3"), diaryData({ source: "letterboxd", createdAt: Timestamp.fromMillis(Date.now() + 3_600_000) })));
  });

  test.each<[string, DocumentData]>([
    ["rating ½", { rating: 0.5 }],
    ["no rating", { rating: null }],
    ["a private entry", { visibility: "private" }],
    ["a 6000-char review", { review: "x".repeat(6000), spoilers: true }],
    ["20 tags", { tags: Array.from({ length: 20 }, (_, i) => `t${i}`) }],
    ["no poster or year", { posterPath: null, year: null }],
  ])("accepts an entry with %s", async (_label, overrides) => {
    await assertSucceeds(setDoc(doc(userDb("alice"), ENTRY), diaryData(overrides)));
  });

  test.each<[string, () => DocumentData]>([
    ["a rating between half stars", () => diaryData({ rating: 3.3 })],
    ["rating 5.5", () => diaryData({ rating: 5.5 })],
    ["a string rating", () => diaryData({ rating: "4" })],
    ["a watched date that isn't YYYY-MM-DD", () => diaryData({ watchedOn: "1/12/2026" })],
    ["a 6001-char review", () => diaryData({ review: "x".repeat(6001) })],
    ["21 tags", () => diaryData({ tags: Array.from({ length: 21 }, (_, i) => `t${i}`) })],
    ["visibility 'public'", () => diaryData({ visibility: "public" })],
    ["an unknown source", () => diaryData({ source: "netflix" })],
    ["likes already on it", () => diaryData({ likes: { bob: PAST } })],
    ["a lastLikedAt", () => diaryData({ lastLikedAt: PAST })],
    ["a client-side updatedAt", () => diaryData({ updatedAt: phoneTime() })],
    ["an extra key", () => diaryData({ notes: "secret" })],
    ["a missing field", () => without(diaryData(), "spoilers")],
    ["an empty title", () => diaryData({ title: "" })],
    ["a non-bool liked", () => diaryData({ liked: "yes" })],
    ["movieId 0", () => diaryData({ movieId: 0 })],
  ])("rejects an entry with %s", async (_label, data) => {
    await assertFails(setDoc(doc(userDb("alice"), ENTRY), data()));
  });

  test("nobody else writes in someone's diary, friends included", async () => {
    await assertFails(setDoc(doc(userDb("bob"), ENTRY), diaryData()));
    await seedEntry();
    await assertFails(updateDoc(doc(userDb("bob"), ENTRY), { rating: 1, updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(userDb("bob"), ENTRY)));
  });

  test("the owner edits what they said about the viewing, and nothing else", async () => {
    await seedEntry({ likes: { bob: PAST }, lastLikedAt: PAST });
    const ref = doc(userDb("alice"), ENTRY);
    await assertSucceeds(updateDoc(ref, { rating: 3, review: "Changed my mind", tags: [], visibility: "private", watchedOn: "2026-11-30", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { rating: 2 }));
    await assertFails(updateDoc(ref, { movieId: 604, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { source: "letterboxd", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { createdAt: Timestamp.now(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { likes: {}, updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(ref));
  });

  test("friends read the entries shared with them; private ones and non-friends can't", async () => {
    await seedEntry();
    await seedEntry({ visibility: "private" }, "users/alice/diary/p1");
    const bob = userDb("bob");
    await assertSucceeds(getDoc(doc(bob, ENTRY)));
    await assertFails(getDoc(doc(bob, "users/alice/diary/p1")));
    await assertFails(getDoc(doc(userDb("carol"), ENTRY)));
    // A friend's query must ask for the shared entries only.
    await assertFails(getDocs(collection(bob, "users/alice/diary")));
    const shared = await assertSucceeds(getDocs(query(collection(bob, "users/alice/diary"), where("visibility", "==", "friends"), orderBy("watchedOn", "desc"))));
    expect(shared.docs.map((d) => d.id)).toEqual(["e1"]);
    const mine = await assertSucceeds(getDocs(collection(userDb("alice"), "users/alice/diary")));
    expect(mine.size).toBe(2);
  });

  test("a friend likes and unlikes an entry, touching only their own like", async () => {
    await seedEntry();
    const ref = doc(userDb("bob"), ENTRY);
    await assertSucceeds(updateDoc(ref, ...like("bob")));
    expect(Object.keys((await readAsAdmin(ENTRY))?.likes ?? {})).toEqual(["bob"]);
    await assertSucceeds(updateDoc(ref, new FieldPath("likes", "bob"), deleteField()));
    expect((await readAsAdmin(ENTRY))?.likes).toEqual({});
    // Someone else's like, a backdated one, one without lastLikedAt, or other changes: no.
    await assertFails(updateDoc(ref, ...like("carol")));
    await assertFails(updateDoc(ref, ...like("bob", PAST)));
    await assertFails(updateDoc(ref, new FieldPath("likes", "bob"), serverTimestamp()));
    await assertFails(updateDoc(ref, ...like("bob"), "rating", 1));
  });

  test("private entries can't be liked, and non-friends can't like", async () => {
    await seedEntry({ visibility: "private" });
    await assertFails(updateDoc(doc(userDb("bob"), ENTRY), ...like("bob")));
    await seedEntry();
    await assertFails(updateDoc(doc(userDb("carol"), ENTRY), ...like("carol")));
    // Nor can the owner like their own.
    await assertFails(updateDoc(doc(userDb("alice"), ENTRY), ...like("alice")));
  });
});

describe("diary comments", () => {
  const ENTRY = "users/alice/diary/e1";
  const PRIVATE = "users/alice/diary/p1";
  const comments = (db: Firestore, entry = ENTRY) => collection(db, `${entry}/comments`);

  beforeEach(async () => {
    for (const uid of ["alice", "bob", "carol", "dave"]) await seedAccount(uid);
    await seedFriendship("alice", "bob");
    await seedFriendship("alice", "dave");
    await seedDoc(ENTRY, diaryData({ createdAt: PAST, updatedAt: PAST }));
    await seedDoc(PRIVATE, diaryData({ visibility: "private", createdAt: PAST, updatedAt: PAST }));
  });

  test("friends and the owner comment on an entry friends can see", async () => {
    await assertSucceeds(setDoc(doc(comments(userDb("bob"))), commentData("bob", "alice")));
    await assertSucceeds(setDoc(doc(comments(userDb("alice"))), commentData("alice", "alice")));
  });

  test("only the owner comments on a private entry; nobody on a missing one; non-friends never", async () => {
    await assertSucceeds(setDoc(doc(comments(userDb("alice"), PRIVATE)), commentData("alice", "alice")));
    await assertFails(setDoc(doc(comments(userDb("bob"), PRIVATE)), commentData("bob", "alice")));
    await assertFails(setDoc(doc(comments(userDb("bob"), "users/alice/diary/gone")), commentData("bob", "alice")));
    await assertFails(setDoc(doc(comments(userDb("alice"), "users/alice/diary/gone")), commentData("alice", "alice")));
    await assertFails(setDoc(doc(comments(userDb("carol"))), commentData("carol", "alice")));
  });

  test.each<[string, () => DocumentData]>([
    ["someone else as the author", () => commentData("dave", "alice")],
    ["the wrong entry owner", () => commentData("bob", "bob")],
    ["no text", () => commentData("bob", "alice", { text: "" })],
    ["1001 characters", () => commentData("bob", "alice", { text: "x".repeat(1001) })],
    ["a client-side createdAt", () => commentData("bob", "alice", { createdAt: phoneTime() })],
    ["an extra key", () => commentData("bob", "alice", { likes: 0 })],
  ])("rejects a comment with %s", async (_label, data) => {
    await assertFails(setDoc(doc(comments(userDb("bob"))), data()));
  });

  test("friends read the comments on entries they can see", async () => {
    await seedDoc(`${ENTRY}/comments/c1`, { author: "bob", entryOwner: "alice", text: "Hi", createdAt: PAST });
    await seedDoc(`${PRIVATE}/comments/c2`, { author: "alice", entryOwner: "alice", text: "Note", createdAt: PAST });
    await assertSucceeds(getDocs(comments(userDb("dave"))));
    await assertFails(getDocs(comments(userDb("dave"), PRIVATE)));
    await assertFails(getDocs(comments(userDb("carol"))));
    await assertSucceeds(getDocs(comments(userDb("alice"), PRIVATE)));
  });

  test("comments can't be edited; their author or the entry's owner deletes them", async () => {
    await seedDoc(`${ENTRY}/comments/c1`, { author: "bob", entryOwner: "alice", text: "Hi", createdAt: PAST });
    await seedDoc(`${ENTRY}/comments/c2`, { author: "bob", entryOwner: "alice", text: "Hi again", createdAt: PAST });
    await assertFails(updateDoc(doc(comments(userDb("bob")), "c1"), { text: "Edited" }));
    await assertFails(deleteDoc(doc(comments(userDb("dave")), "c1")));
    await assertSucceeds(deleteDoc(doc(comments(userDb("bob")), "c1")));
    await assertSucceeds(deleteDoc(doc(comments(userDb("alice")), "c2")));
  });

  test("an editor deletes any comment, without being able to read it; a friend who didn't write it can't", async () => {
    await seedDoc("editors/eve", { name: "eve" });
    await seedFriendship("alice", "carol");
    await seedDoc(`${ENTRY}/comments/c1`, { author: "bob", entryOwner: "alice", text: "Hi", createdAt: PAST });
    await assertFails(deleteDoc(doc(comments(userDb("carol")), "c1")));
    await assertFails(getDoc(doc(comments(userDb("eve")), "c1")));
    await assertSucceeds(deleteDoc(doc(comments(userDb("eve")), "c1")));
    expect(await readAsAdmin(`${ENTRY}/comments/c1`)).toBeUndefined();
  });

  test("everyone finds the comments on their own entries and the ones they wrote, not others'", async () => {
    await seedDoc("users/bob/diary/b1", diaryData({ createdAt: PAST, updatedAt: PAST }));
    await seedDoc(`${ENTRY}/comments/c1`, { author: "bob", entryOwner: "alice", text: "Hi", createdAt: PAST });
    await seedDoc("users/bob/diary/b1/comments/c2", { author: "alice", entryOwner: "bob", text: "Yes", createdAt: PAST });
    const onMine = await assertSucceeds(getDocs(query(collectionGroup(userDb("alice"), "comments"), where("entryOwner", "==", "alice"), orderBy("createdAt", "desc"))));
    expect(onMine.docs.map((d) => d.id)).toEqual(["c1"]);
    const written = await assertSucceeds(getDocs(query(collectionGroup(userDb("bob"), "comments"), where("author", "==", "bob"))));
    expect(written.docs.map((d) => d.id)).toEqual(["c1"]);
    await assertFails(getDocs(query(collectionGroup(userDb("carol"), "comments"), where("entryOwner", "==", "alice"))));
    await assertFails(getDocs(query(collectionGroup(userDb("dave"), "comments"), where("entryOwner", "==", "alice"))));
  });
});

describe("blocking", () => {
  const BLOCK = "users/alice/blocked/bob"; // alice blocked bob
  const ENTRY = "users/alice/diary/e1";
  // With rules disabled, so tests can also put it beside a friendship or a request.
  const block = () => seedDoc(BLOCK, { createdAt: PAST });
  const unblock = () => seed((db) => deleteDoc(doc(db, BLOCK)));
  const blockAlone = () => setDoc(doc(userDb("alice"), BLOCK), { createdAt: serverTimestamp() });
  const sendRequest = (from: string, to: string) =>
    setDoc(doc(userDb(from), "friendRequests", `${from}_${to}`), { from, to, createdAt: serverTimestamp() });

  /** alice's block batch: the block, and the friendship and requests both ways deleted, existing or not. */
  function blockBatch() {
    const db = userDb("alice");
    const batch = writeBatch(db);
    batch.set(doc(db, BLOCK), { createdAt: serverTimestamp() });
    batch.delete(doc(db, "friendships/alice_bob"));
    batch.delete(doc(db, "friendRequests/alice_bob"));
    batch.delete(doc(db, "friendRequests/bob_alice"));
    return batch.commit();
  }

  /** The accept batch: `me` creates the friendship and deletes the request `from` sent them. */
  function accept(me: string, from: string) {
    const db = userDb(me);
    const batch = writeBatch(db);
    batch.set(doc(db, "friendships/alice_bob"), { members: ["alice", "bob"], requestedBy: from, createdAt: serverTimestamp() });
    batch.delete(doc(db, "friendRequests", `${from}_${me}`));
    return batch.commit();
  }

  beforeEach(async () => {
    await seedAccount("alice");
    await seedAccount("bob");
  });

  test("the owner blocks someone, sees it and unblocks; the blocked person can't read or write it", async () => {
    const alice = userDb("alice");
    const bob = userDb("bob");
    await assertFails(setDoc(doc(bob, BLOCK), { createdAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(alice, BLOCK), { createdAt: serverTimestamp() }));
    await assertSucceeds(getDoc(doc(alice, BLOCK)));
    const listed = await assertSucceeds(getDocs(collection(alice, "users/alice/blocked")));
    expect(listed.docs.map((d) => d.id)).toEqual(["bob"]);
    // A block is never changed, only removed.
    await assertFails(setDoc(doc(alice, BLOCK), { createdAt: serverTimestamp() }));
    await assertFails(getDoc(doc(bob, BLOCK)));
    await assertFails(getDocs(collection(bob, "users/alice/blocked")));
    await assertFails(deleteDoc(doc(bob, BLOCK)));
    await assertSucceeds(deleteDoc(doc(alice, BLOCK)));
  });

  test.each<[string, string, DocumentData]>([
    ["of yourself", "users/alice/blocked/alice", { createdAt: serverTimestamp() }],
    ["with an extra key", BLOCK, { createdAt: serverTimestamp(), reason: "spam" }],
    ["with a client-side createdAt", BLOCK, { createdAt: PAST }],
  ])("rejects a block %s", async (_label, path, data) => {
    await assertFails(setDoc(doc(userDb("alice"), path), data));
  });

  test("while they're friends, a block on its own fails; the block batch ends the friendship", async () => {
    await seedFriendship("alice", "bob");
    await assertFails(blockAlone());
    // Whichever of the two blocks (a friendship's id puts the uids in order).
    await assertFails(setDoc(doc(userDb("bob"), "users/bob/blocked/alice"), { createdAt: serverTimestamp() }));
    await assertSucceeds(blockBatch());
  });

  test.each([
    ["alice", "bob"],
    ["bob", "alice"],
  ])("a pending request from %s to %s stops a block on its own; the block batch deletes it", async (from, to) => {
    await seedRequest(from, to);
    await assertFails(blockAlone());
    await assertSucceeds(blockBatch());
  });

  test("blocking a stranger succeeds, in the block batch (nothing to delete) or on its own", async () => {
    await assertSucceeds(blockBatch());
    await unblock();
    await assertSucceeds(blockAlone());
  });

  test("neither can send the other a friend request until it's lifted", async () => {
    await block();
    await assertFails(sendRequest("bob", "alice"));
    await assertFails(sendRequest("alice", "bob"));
    await unblock();
    await assertSucceeds(sendRequest("bob", "alice"));
  });

  test("neither can accept a pending friend request", async () => {
    // A block's own write deletes pending requests, so only the console can
    // leave one beside a block now; this check stays as a second line.
    await block();
    await seedRequest("bob", "alice");
    await assertFails(accept("alice", "bob"));
    await seed((db) => deleteDoc(doc(db, "friendRequests/bob_alice")));
    await seedRequest("alice", "bob");
    await assertFails(accept("bob", "alice"));
    await unblock();
    await assertSucceeds(accept("bob", "alice"));
  });

  describe("on the blocker's entries, even while still friends", () => {
    // A block's own write ends the friendship, so only the console can make
    // this state now; these checks stay as a second line.
    beforeEach(async () => {
      await seedFriendship("alice", "bob");
      await seedDoc(ENTRY, diaryData({ createdAt: PAST, updatedAt: PAST }));
      await block();
    });

    test("the blocked person can't comment", async () => {
      const comment = () => setDoc(doc(collection(userDb("bob"), `${ENTRY}/comments`)), commentData("bob", "alice"));
      await assertFails(comment());
      await unblock();
      await assertSucceeds(comment());
    });

    test("the blocked person can't like", async () => {
      const like = () => updateDoc(doc(userDb("bob"), ENTRY), new FieldPath("likes", "bob"), serverTimestamp(), "lastLikedAt", serverTimestamp());
      await assertFails(like());
      await unblock();
      await assertSucceeds(like());
    });
  });
});

describe("reports", () => {
  const ENTRY = "users/alice/diary/e1";
  const COMMENT = `${ENTRY}/comments/c1`;
  const COMMENT_TEXT = "Nobody asked you.";
  const REVIEW = "Still holds up."; // diaryData's review

  /** A report as reportContent writes it: bob reports carol's comment on alice's entry. */
  const report = (overrides: DocumentData = {}): DocumentData => ({
    reporter: "bob",
    kind: "comment",
    subject: "carol",
    path: COMMENT,
    text: COMMENT_TEXT,
    reason: "harassment",
    createdAt: serverTimestamp(),
    status: "open",
    ...overrides,
  });
  /** bob reports alice's review on that entry. */
  const reviewReport = (overrides: DocumentData = {}) => report({ kind: "review", subject: "alice", path: ENTRY, text: REVIEW, ...overrides });
  /** bob reports carol herself. */
  const personReport = (overrides: DocumentData = {}) => report({ kind: "person", path: null, text: "", ...overrides });

  const send = (who: string, data: DocumentData) => setDoc(doc(collection(userDb(who), "reports")), data);
  const seedEntry = (overrides: DocumentData = {}) => seedDoc(ENTRY, diaryData({ createdAt: PAST, updatedAt: PAST, ...overrides }));

  beforeEach(async () => {
    for (const uid of ["alice", "bob", "carol", "dave"]) await seedAccount(uid);
    // alice, bob and carol are friends of each other; dave knows only carol.
    await seedFriendship("alice", "bob");
    await seedFriendship("alice", "carol");
    await seedFriendship("bob", "carol");
    await seedFriendship("carol", "dave");
    await seedEntry();
    await seedDoc(COMMENT, commentData("carol", "alice", { text: COMMENT_TEXT, createdAt: PAST }));
  });

  describe("of a comment", () => {
    test("a friend of the entry's owner reports someone's comment, copying its text", async () => {
      await assertSucceeds(send("bob", report()));
    });

    test.each<[string, string, () => DocumentData]>([
      ["text that differs by one character", "bob", () => report({ text: "Nobody asked you!" })],
      ["a subject who isn't its author", "bob", () => report({ subject: "alice" })],
      ["a reporter who isn't a friend of the entry's owner", "dave", () => report({ reporter: "dave" })],
      ["its own author as the reporter", "carol", () => report({ reporter: "carol" })],
    ])("rejects %s", async (_label, who, data) => {
      await assertFails(send(who, data()));
    });

    test("a deleted comment can't be reported", async () => {
      await seed((db) => deleteDoc(doc(db, COMMENT)));
      await assertFails(send("bob", report()));
    });

    test("once the entry is private, only its owner can report the comments on it", async () => {
      await seedEntry({ visibility: "private" });
      await assertFails(send("bob", report()));
      await assertSucceeds(send("alice", report({ reporter: "alice" })));
    });
  });

  describe("of a review", () => {
    test("a friend reports a review shared with friends, copying its text", async () => {
      await assertSucceeds(send("bob", reviewReport()));
    });

    test.each<[string, string, () => DocumentData]>([
      ["text that differs by one character", "bob", () => reviewReport({ text: "Still holds up!" })],
      ["a subject who didn't write it", "bob", () => reviewReport({ subject: "carol" })],
      ["a reporter who isn't the writer's friend", "dave", () => reviewReport({ reporter: "dave" })],
      ["its own writer as the reporter", "alice", () => reviewReport({ reporter: "alice" })],
    ])("rejects %s", async (_label, who, data) => {
      await assertFails(send(who, data()));
    });

    test("a review on a private entry can't be reported", async () => {
      await seedEntry({ visibility: "private" });
      await assertFails(send("bob", reviewReport()));
    });

    test("an empty review can't be reported", async () => {
      await seedEntry({ review: "" });
      await assertFails(send("bob", reviewReport({ text: "" })));
    });
  });

  describe("of a person", () => {
    test("any member reports anyone with a profile, friend or not", async () => {
      await assertSucceeds(send("bob", personReport()));
      await assertSucceeds(send("dave", personReport({ reporter: "dave", subject: "alice" })));
    });

    test.each<[string, () => DocumentData]>([
      ["about themselves", () => personReport({ subject: "bob" })],
      ["about someone with no profile", () => personReport({ subject: "nobody" })],
      ["with a path", () => personReport({ path: "profiles/carol" })],
      ["with text", () => personReport({ text: "Rude." })],
    ])("rejects one %s", async (_label, data) => {
      await assertFails(send("bob", data()));
    });

    test("a swipe-round guest, with no account, can't report anyone", async () => {
      const guest = modular(testEnv.authenticatedContext("ana", { firebase: { sign_in_provider: "anonymous" } }));
      await assertFails(setDoc(doc(collection(guest, "reports")), personReport({ reporter: "ana" })));
    });
  });

  test.each<[string, () => DocumentData]>([
    ["a status other than open", () => report({ status: "handled" })],
    ["a reason not in the list", () => report({ reason: "boring" })],
    ["a note over 500 characters", () => report({ note: "x".repeat(501) })],
    ["an extra key", () => report({ handledBy: "eve" })],
    ["someone else as the reporter", () => report({ reporter: "alice" })],
    ["a client-side createdAt", () => report({ createdAt: phoneTime() })],
    ["an unknown kind, on a comment's fields", () => report({ kind: "post" })],
    ["an unknown kind, on a review's fields", () => reviewReport({ kind: "post" })],
    ["an unknown kind, on a person's fields", () => personReport({ kind: "post" })],
  ])("rejects a report with %s", async (_label, data) => {
    await assertFails(send("bob", data()));
  });

  test.each(["spam", "harassment", "hate", "sexual", "other"])("accepts the reason %s", async (reason) => {
    await assertSucceeds(send("bob", report({ reason })));
  });

  test("accepts a note of up to 500 characters", async () => {
    await assertSucceeds(send("bob", report({ note: "x".repeat(500) })));
  });

  describe("reading and handling", () => {
    const handled = (by: string): DocumentData => ({ status: "handled", handledBy: by, handledAt: serverTimestamp() });

    /** deleteReportedComment: the editor deletes the comment and marks the report handled, in one write. */
    function deleteReportedComment() {
      const eve = userDb("eve");
      const batch = writeBatch(eve);
      batch.delete(doc(eve, COMMENT));
      batch.update(doc(eve, "reports/r1"), handled("eve"));
      return batch.commit();
    }

    beforeEach(async () => {
      await seedDoc("editors/eve", { name: "eve" });
      await seedDoc("reports/r1", report({ createdAt: PAST }));
    });

    test("an editor lists the open reports, newest first, marks one handled and deletes it", async () => {
      await seedDoc("reports/r2", report({ createdAt: Timestamp.fromMillis(PAST.toMillis() + 60_000) }));
      await seedDoc("reports/r0", report({ status: "handled", handledBy: "eve", handledAt: PAST, createdAt: PAST }));
      const eve = userDb("eve");
      const open = await assertSucceeds(getDocs(query(collection(eve, "reports"), where("status", "==", "open"), orderBy("createdAt", "desc"), limit(50))));
      expect(open.docs.map((d) => d.id)).toEqual(["r2", "r1"]);
      await assertSucceeds(updateDoc(doc(eve, "reports/r1"), handled("eve")));
      expect(await readAsAdmin("reports/r1")).toMatchObject({ status: "handled", handledBy: "eve", text: COMMENT_TEXT });
      await assertSucceeds(deleteDoc(doc(eve, "reports/r1")));
      expect(await readAsAdmin("reports/r1")).toBeUndefined();
    });

    test.each<[string, () => DocumentData]>([
      ["someone else as the editor", () => handled("alice")],
      ["a client-side handledAt", () => ({ ...handled("eve"), handledAt: PAST })],
      ["the report left open", () => ({ ...handled("eve"), status: "open" })],
      ["another field changed", () => ({ ...handled("eve"), text: "Edited" })],
    ])("an editor can't mark a report handled with %s", async (_label, data) => {
      await assertFails(updateDoc(doc(userDb("eve"), "reports/r1"), data()));
    });

    test("an editor deletes a reported comment and marks the report handled in one write", async () => {
      await assertSucceeds(deleteReportedComment());
      expect(await readAsAdmin(COMMENT)).toBeUndefined();
      expect(await readAsAdmin("reports/r1")).toMatchObject({ status: "handled", handledBy: "eve" });
    });

    test("that write still works when the comment's author deleted it first", async () => {
      await assertSucceeds(deleteDoc(doc(userDb("carol"), COMMENT)));
      await assertSucceeds(deleteReportedComment());
      expect(await readAsAdmin("reports/r1")).toMatchObject({ status: "handled", handledBy: "eve" });
    });

    test("the reporter reads, lists and deletes their own reports, but can't handle them", async () => {
      const bob = userDb("bob");
      await assertSucceeds(getDoc(doc(bob, "reports/r1")));
      const mine = await assertSucceeds(getDocs(query(collection(bob, "reports"), where("reporter", "==", "bob"))));
      expect(mine.docs.map((d) => d.id)).toEqual(["r1"]);
      // Not everyone's.
      await assertFails(getDocs(query(collection(bob, "reports"), where("status", "==", "open"))));
      await assertFails(updateDoc(doc(bob, "reports/r1"), handled("bob")));
      await assertSucceeds(deleteDoc(doc(bob, "reports/r1")));
    });

    test("deleting a report that's already gone passes (the nightly clean-up may get there first)", async () => {
      await seed((db) => deleteDoc(doc(db, "reports/r1")));
      await assertSucceeds(deleteDoc(doc(userDb("bob"), "reports/r1")));
    });

    test("nobody else reads or deletes a report, its subject included", async () => {
      const carol = userDb("carol");
      await assertFails(getDoc(doc(carol, "reports/r1")));
      await assertFails(getDocs(query(collection(carol, "reports"), where("subject", "==", "carol"))));
      await assertFails(getDocs(query(collection(carol, "reports"), where("reporter", "==", "bob"))));
      await assertFails(deleteDoc(doc(carol, "reports/r1")));
    });
  });
});
