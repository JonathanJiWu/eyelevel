/**
 * Finding friends (findBy/{key}) against the Firestore emulator with the real
 * rules: raw allow/deny checks, and the app's data-layer functions
 * (src/data/findFriends.ts) with keys made by src/lib/findKeys.ts, which
 * proves the app's email hash is the one the rules compute.
 *
 * Needs the Firestore emulator: run with `npm run test:rules`.
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  setLogLevel,
  updateDoc,
  where,
  type DocumentData,
  type Firestore,
} from "firebase/firestore";
import { deleteUserData } from "@/src/data/account";
import { findFriendsReady, lookUpFindKeys, setFindable, syncFindKeys } from "@/src/data/findFriends";
import { clearProfileCache, setupAccount, updatePrivacy } from "@/src/data/profile";
import { toUserDoc } from "@/src/data/refs";
import { emailFindKey, githubFindKey, ownFindKeys } from "@/src/lib/findKeys";

jest.setTimeout(60_000);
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
  clearProfileCache();
});

// ---------------------------------------------------------------- helpers

type Claims = Record<string, unknown>;

/** A verified email address, in the mixed case people type (keys use it lowercased). */
const verified = (uid: string): Claims => ({ email: `${uid}@Example.com`, email_verified: true });
const unverified = (uid: string): Claims => ({ email: `${uid}@example.com`, email_verified: false });
/** A GitHub account connected to the eyelevel account, as Firebase puts it in the token. */
const github = (id: string): Claims => ({ firebase: { sign_in_provider: "github.com", identities: { "github.com": [id] } } });

/** The `db` the app would have for someone signed in with these token claims. */
function dbAs(uid: string, claims: Claims = {}): Firestore {
  const id = `${uid}:${JSON.stringify(claims)}`;
  let db = clients.get(id);
  if (!db) {
    db = testEnv.authenticatedContext(uid, claims).firestore({ ignoreUndefinedProperties: true, merge: true }) as unknown as Firestore;
    clients.set(id, db);
  }
  return db;
}

const guestDb = () => testEnv.unauthenticatedContext().firestore() as unknown as Firestore;

async function asAdmin<T>(fn: (db: Firestore) => Promise<T>): Promise<T> {
  let result: T | undefined;
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    result = await fn(ctx.firestore() as unknown as Firestore);
  });
  return result as T;
}

const adminSet = (path: string, data: DocumentData) => asAdmin((db) => setDoc(doc(db, path), data));
const adminGet = (path: string) => asAdmin(async (db) => (await getDoc(doc(db, path))).data());
const adminIds = (path: string) => asAdmin(async (db) => (await getDocs(collection(db, path))).docs.map((d) => d.id).sort());

/** users/{uid} as the app writes it; `findable` undefined means never asked. */
function seedUser(uid: string, findable?: boolean) {
  return adminSet(`users/${uid}`, {
    email: `${uid}@example.com`,
    privacy: { shareWatched: true, shareRatings: true, ...(findable === undefined ? {} : { findable }) },
    preferences: { favoriteGenres: [], preferredLanguage: null },
    schemaVersion: 2,
  });
}

const entry = (db: Firestore, key: string) => doc(db, "findBy", key);
const ALICE = emailFindKey("alice@example.com");
const BOB = emailFindKey("bob@example.com");

// ------------------------------------------------------------------ rules

describe("adding lookup entries", () => {
  test("a member who opted in adds the keys their sign-in proves are theirs, and nothing else", async () => {
    await seedUser("alice", true);
    const alice = dbAs("alice", { ...verified("alice"), ...github("101") });
    await assertSucceeds(setDoc(entry(alice, ALICE), { uid: "alice" }));
    await assertSucceeds(setDoc(entry(alice, "github:101"), { uid: "alice" }));

    await assertFails(setDoc(entry(alice, BOB), { uid: "alice" }));
    await assertFails(setDoc(entry(alice, "github:202"), { uid: "alice" }));
    await assertFails(setDoc(entry(alice, emailFindKey("alice@example.org")), { uid: "alice" }));
    // Pointing at someone else, extra data, other kinds of key.
    await assertFails(setDoc(entry(alice, "github:101"), { uid: "bob" }));
    await assertFails(setDoc(entry(alice, "github:101"), { uid: "alice", name: "Alice" }));
    await assertFails(setDoc(entry(alice, "phone:5551234"), { uid: "alice" }));
    await assertFails(setDoc(entry(alice, `${ALICE}:x`), { uid: "alice" }));
    await assertFails(setDoc(entry(alice, ALICE.toUpperCase().replace("EMAIL", "email")), { uid: "alice" }));
  });

  test("an email address that isn't verified can't be added", async () => {
    await seedUser("alice", true);
    await assertFails(setDoc(entry(dbAs("alice", unverified("alice")), ALICE), { uid: "alice" }));
    await assertFails(setDoc(entry(dbAs("alice", { email: "alice@example.com" }), ALICE), { uid: "alice" }));
  });

  test("nothing can be added without opting in", async () => {
    const claims = { ...verified("alice"), ...github("101") };
    await assertFails(setDoc(entry(dbAs("alice", claims), ALICE), { uid: "alice" }));
    await seedUser("alice");
    await assertFails(setDoc(entry(dbAs("alice", claims), ALICE), { uid: "alice" }));
    await seedUser("alice", false);
    await assertFails(setDoc(entry(dbAs("alice", claims), "github:101"), { uid: "alice" }));
  });

  test("signed-out visitors can't add anything", async () => {
    await assertFails(setDoc(entry(guestDb(), ALICE), { uid: "alice" }));
  });
});

describe("looking people up", () => {
  beforeEach(async () => {
    await adminSet(`findBy/${ALICE}`, { uid: "alice" });
    await adminSet("findBy/github:101", { uid: "alice" });
    await adminSet(`findBy/${BOB}`, { uid: "bob" });
  });

  test("anyone signed in can look up a key they know; signed-out visitors can't", async () => {
    const snap = await assertSucceeds(getDoc(entry(dbAs("carol"), ALICE)));
    expect(snap.data()).toEqual({ uid: "alice" });
    await assertSucceeds(getDoc(entry(dbAs("carol"), emailFindKey("nobody@example.com"))));
    await assertFails(getDoc(entry(guestDb(), ALICE)));
  });

  test("nobody can list the collection, except their own entries", async () => {
    const carol = dbAs("carol");
    await assertFails(getDocs(collection(carol, "findBy")));
    await assertFails(getDocs(query(collection(carol, "findBy"), where("uid", "==", "alice"))));
    const own = await assertSucceeds(getDocs(query(collection(dbAs("alice"), "findBy"), where("uid", "==", "alice"))));
    expect(own.docs.map((d) => d.id).sort()).toEqual([ALICE, "github:101"].sort());
  });

  test("lookUpFindKeys returns each member found once, in order, never yourself", async () => {
    await adminSet(`findBy/${emailFindKey("carol@example.com")}`, { uid: "carol" });
    const keys = [BOB, emailFindKey("nobody@example.com"), ALICE, "github:101", emailFindKey("carol@example.com")] as const;
    await expect(lookUpFindKeys(dbAs("carol"), keys, "carol", 2)).resolves.toEqual(["bob", "alice"]);
    await expect(lookUpFindKeys(dbAs("carol"), [], "carol")).resolves.toEqual([]);
  });
});

describe("removing lookup entries", () => {
  test("only the member an entry points at removes it, or whoever owns its key now", async () => {
    await adminSet(`findBy/${ALICE}`, { uid: "alice" });
    await adminSet("findBy/github:101", { uid: "alice" });
    await assertFails(deleteDoc(entry(dbAs("bob", verified("bob")), ALICE)));
    await assertFails(updateDoc(entry(dbAs("bob", verified("bob")), ALICE), { uid: "bob" }));
    await assertSucceeds(deleteDoc(entry(dbAs("alice"), ALICE)));
    // A GitHub account moved to another eyelevel account: its new owner may
    // take over or remove the old entry.
    await seedUser("bob", true);
    await assertSucceeds(setDoc(entry(dbAs("bob", { email_verified: true, ...github("101") }), "github:101"), { uid: "bob" }));
    await assertSucceeds(deleteDoc(entry(dbAs("bob", github("101")), "github:101")));
  });
});

describe("users/{uid}.privacy.findable", () => {
  test("is a yes or no, kept when the other privacy settings change", async () => {
    await seedUser("alice");
    const alice = dbAs("alice", verified("alice"));
    await assertSucceeds(updateDoc(doc(alice, "users/alice"), { "privacy.findable": true, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice, "users/alice"), { "privacy.findable": "yes", updatedAt: serverTimestamp() }));
    await updatePrivacy(alice, "alice", { shareWatched: false, shareRatings: true, findable: false });
    expect((await adminGet("users/alice"))?.privacy).toEqual({ shareWatched: false, shareRatings: true, findable: true });
  });
});

// -------------------------------------------------------------- data layer

describe("setFindable and syncFindKeys", () => {
  test("turning it on adds the member's keys with the setting; turning it off removes them all", async () => {
    await seedUser("alice");
    const claims = { ...verified("alice"), ...github("101") };
    const alice = dbAs("alice", claims);
    const keys = ownFindKeys(claims);
    expect(keys).toEqual([ALICE, githubFindKey("101")]);

    await setFindable(alice, "alice", true, keys);
    expect(await adminIds("findBy")).toEqual([ALICE, "github:101"].sort());
    expect((await adminGet(`findBy/${ALICE}`))?.uid).toBe("alice");
    expect((await adminGet("users/alice"))?.privacy.findable).toBe(true);

    await setFindable(alice, "alice", false, keys);
    expect(await adminIds("findBy")).toEqual([]);
    expect((await adminGet("users/alice"))?.privacy).toEqual({ shareWatched: true, shareRatings: true, findable: false });
  });

  test("before the email address is confirmed it can't be saved, like anything else", async () => {
    await seedUser("alice");
    const claims = unverified("alice");
    await expect(setFindable(dbAs("alice", claims), "alice", true, ownFindKeys(claims))).rejects.toThrow();
    expect(await adminIds("findBy")).toEqual([]);
    expect((await adminGet("users/alice"))?.privacy.findable).not.toBe(true);
  });

  test("syncFindKeys adds a newly verified email address and drops a GitHub account no longer connected", async () => {
    await seedUser("alice", true);
    await adminSet("findBy/github:101", { uid: "alice" });
    await adminSet(`findBy/${BOB}`, { uid: "bob" });
    const claims = verified("alice");
    await syncFindKeys(dbAs("alice", claims), "alice", ownFindKeys(claims));
    expect(await adminIds("findBy")).toEqual([ALICE, BOB].sort());
    // Nothing to change: no writes at all (a write would need opting in).
    await seedUser("alice", false);
    await expect(syncFindKeys(dbAs("alice", claims), "alice", ownFindKeys(claims))).resolves.toBeUndefined();
  });
});

describe("signing up and deleting the account", () => {
  test("the choice made while signing up is saved, and deleting the account removes the entries", async () => {
    const claims = { ...verified("alice"), ...github("101") };
    const alice = dbAs("alice", claims);
    // As the app does it: the account first, then the choice (a separate write,
    // so signing up never depends on it).
    await setupAccount(alice, { uid: "alice", email: "alice@Example.com", displayName: "Alice", username: "alice", existing: null, hasLists: false });
    await setFindable(alice, "alice", true, ownFindKeys(claims));
    const userDoc = toUserDoc(await asAdmin((db) => getDoc(doc(db, "users/alice"))));
    expect(userDoc?.privacy.findable).toBe(true);
    expect(await adminIds("findBy")).toEqual([ALICE, "github:101"].sort());
    await syncFindKeys(alice, "alice", ownFindKeys(claims));
    expect(await adminIds("findBy")).toEqual([ALICE, "github:101"].sort());

    await deleteUserData(alice, "alice", "alice");
    expect(await adminIds("findBy")).toEqual([]);
    expect(await adminGet("users/alice")).toBeUndefined();
  });

  test("an account set up without choosing has not been asked yet", async () => {
    const alice = dbAs("alice", verified("alice"));
    await setupAccount(alice, { uid: "alice", email: "alice@example.com", displayName: "Alice", username: "alice", existing: null, hasLists: false });
    expect((await adminGet("users/alice"))?.privacy).toEqual({ shareWatched: true, shareRatings: true });
  });
});

describe("before these rules are published", () => {
  /** Loads rules into the emulator for this project, as initializeTestEnvironment does. */
  async function loadRules(rules: string) {
    const response = await fetch("http://127.0.0.1:8080/emulator/v1/projects/demo-eyelevel:securityRules", {
      method: "PUT",
      body: JSON.stringify({ rules: { files: [{ content: rules }] } }),
    });
    if (!response.ok) throw new Error(`The emulator didn't take the rules: ${await response.text()}`);
  }

  /** Rules older than the app: nothing about findBy, so all of it is refused. */
  const OLDER_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid} { allow read, write: if request.auth != null && request.auth.uid == uid; }
  }
}`;

  test("the app can tell, so it neither asks nor offers look-ups until they are", async () => {
    await seedUser("alice");
    const alice = dbAs("alice", verified("alice"));
    expect(await findFriendsReady(alice, "alice")).toBe(true);
    expect(await findFriendsReady(guestDb(), "alice")).toBe(false);

    await loadRules(OLDER_RULES);
    try {
      expect(await findFriendsReady(alice, "alice")).toBe(false);
      // What it saves the app from: the choice can't be saved.
      await expect(setFindable(alice, "alice", false, [])).rejects.toMatchObject({ code: "permission-denied" });
    } finally {
      await loadRules(readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8"));
    }
    expect(await findFriendsReady(alice, "alice")).toBe(true);
  });
});
