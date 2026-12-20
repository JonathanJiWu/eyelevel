/**
 * Editor's Choice against the Firestore emulator with the real rules: the
 * app's data-layer functions (src/data/editorial.ts) for editors, and raw
 * allow/deny checks for everyone else.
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
  serverTimestamp,
  setDoc,
  setLogLevel,
  Timestamp,
  updateDoc,
  writeBatch,
  type DocumentData,
  type Firestore,
} from "firebase/firestore";
import {
  createDraft,
  deleteEditorialList,
  EditorialError,
  publishDraft,
  RANK_STEP,
  saveDraft,
  setShelfOrder,
  subscribeDrafts,
  subscribeEditorStatus,
  subscribePublished,
  unpublishList,
} from "@/src/data/editorial";
import { refs, toEditorialList } from "@/src/data/refs";
import type { EditorialContent, EditorialList } from "@/src/data/types";
import { BUILT_IN_LISTS } from "@/src/editorial/builtIn";
import { addFilm, cleanContent, contentOf, countFilms, sameContent, updateFilm } from "@/src/lib/editorial";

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
});

// ---------------------------------------------------------------- helpers

function userDb(uid: string): Firestore {
  let db = clients.get(uid);
  if (!db) {
    db = testEnv.authenticatedContext(uid, { email_verified: true }).firestore({ ignoreUndefinedProperties: true, merge: true }) as unknown as Firestore;
    clients.set(uid, db);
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

const adminGet = (path: string) => asAdmin(async (db) => (await getDoc(doc(db, path))).data());
const adminSet = (path: string, data: DocumentData) => asAdmin((db) => setDoc(doc(db, path), data));

/** What the site owner does in the Firebase console. */
const makeEditor = (uid: string) => adminSet(`editors/${uid}`, { name: uid });

async function readDraft(db: Firestore, slug: string): Promise<EditorialList> {
  const list = toEditorialList(await getDoc(refs.editorialDraft(db, slug)));
  if (!list) throw new Error(`No draft ${slug}`);
  return list;
}

async function caught(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error("Expected the promise to reject");
}

type Subscribe<T> = (onChange: (value: T) => void, onError: (e: Error) => void) => () => void;

/** The first value a subscription delivers that passes `accept`. */
function first<T>(subscribe: Subscribe<T>, accept: (value: T) => boolean = () => true): Promise<T> {
  return new Promise((resolvePromise, reject) => {
    let done = false;
    let stop: (() => void) | undefined;
    const finish = () => {
      done = true;
      stop?.();
    };
    stop = subscribe(
      (value) => {
        if (done || !accept(value)) return;
        finish();
        resolvePromise(value);
      },
      (e) => {
        if (done) return;
        finish();
        reject(e);
      },
    );
    if (done) stop();
  });
}

const film = (movieId: number, title: string, year: number) => ({
  movieId,
  title,
  year,
  releaseDate: `${year}-01-01`,
  posterPath: `/p${movieId}.jpg`,
  backdropPath: `/b${movieId}.jpg`,
  genreIds: [18],
  voteAverage: 7.5,
  originalLanguage: "en",
  depicts: "",
  note: "",
});

const content = (over: Partial<EditorialContent> = {}): EditorialContent => ({
  title: "The Cold War on Screen",
  kicker: "A chronology",
  dek: "From the Berlin airlift to the Wall coming down.",
  curator: "Jo",
  coverMovieId: null,
  sections: [{ id: "s1", title: "Beginnings", period: "1947–1953", note: "", films: [film(1, "The Third Man", 1949)] }],
  ...over,
});

/** A valid stored document, as the data layer would write it. */
const rawList = (slug: string, over: DocumentData = {}): DocumentData => {
  const c = cleanContent(content());
  return {
    slug,
    ...c,
    filmCount: countFilms(c),
    rank: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    publishedAt: null,
    ...over,
  };
};

// ------------------------------------------------------------------ editors

describe("editors collection", () => {
  test("an account can read only its own editors document, and no client can write any", async () => {
    await makeEditor("alice");
    const alice = userDb("alice");
    await assertSucceeds(getDoc(doc(alice, "editors/alice")));
    await assertSucceeds(getDoc(doc(userDb("bob"), "editors/bob"))); // missing, but still their own
    await assertFails(getDoc(doc(userDb("bob"), "editors/alice")));
    await assertFails(getDoc(doc(guestDb(), "editors/alice")));
    await assertFails(getDocs(collection(alice, "editors")));
    // Not even an editor can add, change or remove editors.
    await assertFails(setDoc(doc(alice, "editors/bob"), { name: "bob" }));
    await assertFails(setDoc(doc(userDb("bob"), "editors/bob"), { name: "bob" }));
    await assertFails(updateDoc(doc(alice, "editors/alice"), { name: "Alice" }));
    await assertFails(deleteDoc(doc(alice, "editors/alice")));
  });

  test("subscribeEditorStatus reports the console change live", async () => {
    const seen: boolean[] = [];
    const status: Subscribe<boolean> = (ok, err) =>
      subscribeEditorStatus(
        userDb("bob"),
        "bob",
        (isEditor) => {
          seen.push(isEditor);
          ok(isEditor);
        },
        err,
      );
    // One listener throughout: the first value, then the change.
    const becameEditor = first(status, (isEditor) => isEditor);
    for (let i = 0; i < 200 && seen.length === 0; i += 1) await new Promise((r) => setTimeout(r, 50));
    expect(seen[0]).toBe(false);
    await makeEditor("bob");
    await expect(becameEditor).resolves.toBe(true);
  });
});

// ------------------------------------------------------------- the workflow

describe("editor workflow (data layer)", () => {
  beforeEach(() => makeEditor("ed"));

  test("create, autosave, publish, edit, republish, unpublish and delete", async () => {
    const ed = userDb("ed");
    await createDraft(ed, { slug: "cold-war", content: content(), rank: 0 });

    let draft = await readDraft(ed, "cold-war");
    expect(draft).toMatchObject({ slug: "cold-war", title: "The Cold War on Screen", filmCount: 1, rank: 0, publishedAt: null });
    expect(draft.createdAt).toBeInstanceOf(Timestamp);
    // Not public yet.
    expect((await getDoc(refs.editorialPublishedList(guestDb(), "cold-war"))).exists()).toBe(false);

    // Autosave (with text the app would trim on save).
    const edited = addFilm(content({ title: "  The Cold War on Screen  " }), "s1", film(2, "Dr. Strangelove", 1964)).content;
    await saveDraft(ed, "cold-war", edited);
    draft = await readDraft(ed, "cold-war");
    expect(draft.title).toBe("The Cold War on Screen");
    expect(draft.filmCount).toBe(2);

    await publishDraft(ed, draft, contentOf(draft));
    const live = toEditorialList(await getDoc(refs.editorialPublishedList(guestDb(), "cold-war")));
    expect(live).not.toBeNull();
    expect(sameContent(live!, draft)).toBe(true);
    expect(live!.publishedAt).toBeInstanceOf(Timestamp);
    expect(live!.createdAt?.toMillis()).toBe(draft.createdAt?.toMillis());
    draft = await readDraft(ed, "cold-war");
    expect(draft.publishedAt).toBeInstanceOf(Timestamp);

    // Draft edits stay private until they are published again.
    const noted = updateFilm(contentOf(draft), 2, { note: "Kubrick's nightmare comedy." });
    await saveDraft(ed, "cold-war", noted);
    let shelf = await first<EditorialList[]>((ok, err) => subscribePublished(guestDb(), ok, err));
    expect(shelf.map((l) => l.slug)).toEqual(["cold-war"]);
    expect(shelf[0].sections[0].films[1].note).toBe("");
    await publishDraft(ed, await readDraft(ed, "cold-war"), noted);
    shelf = await first<EditorialList[]>((ok, err) => subscribePublished(guestDb(), ok, err));
    expect(shelf[0].sections[0].films[1].note).toBe("Kubrick's nightmare comedy.");

    await unpublishList(ed, "cold-war");
    expect((await getDoc(refs.editorialPublishedList(guestDb(), "cold-war"))).exists()).toBe(false);
    expect((await readDraft(ed, "cold-war")).publishedAt).toBeNull();

    await deleteEditorialList(ed, "cold-war");
    expect(await adminGet("editorsChoiceDrafts/cold-war")).toBeUndefined();
  });

  test("createDraft refuses a link that is taken or malformed, and a list without a title", async () => {
    const ed = userDb("ed");
    await createDraft(ed, { slug: "cold-war", content: content(), rank: 0 });
    const taken = await caught(createDraft(ed, { slug: "cold-war", content: content({ title: "Another" }), rank: 10 }));
    expect(taken).toBeInstanceOf(EditorialError);
    expect(taken.message).toMatch(/already uses that link/);
    expect((await readDraft(ed, "cold-war")).title).toBe("The Cold War on Screen");
    expect(await caught(createDraft(ed, { slug: "Cold War", content: content(), rank: 0 }))).toBeInstanceOf(EditorialError);
    expect(await caught(createDraft(ed, { slug: "new-list", content: content({ title: "   " }), rank: 0 }))).toBeInstanceOf(EditorialError);
  });

  test("an empty list can't be published", async () => {
    const ed = userDb("ed");
    const empty = content({ sections: [{ id: "s1", title: "", period: "", note: "", films: [] }] });
    await createDraft(ed, { slug: "empty", content: empty, rank: 0 });
    const error = await caught(publishDraft(ed, await readDraft(ed, "empty"), empty));
    expect(error).toBeInstanceOf(EditorialError);
    expect(await adminGet("editorsChoice/empty")).toBeUndefined();
  });

  test("setShelfOrder reorders drafts and their published copies", async () => {
    const ed = userDb("ed");
    for (const [i, slug] of ["alpha", "bravo", "charlie"].entries()) {
      await createDraft(ed, { slug, content: content({ title: slug }), rank: i * RANK_STEP });
    }
    for (const slug of ["alpha", "charlie"]) {
      const draft = await readDraft(ed, slug);
      await publishDraft(ed, draft, contentOf(draft));
    }
    let shelf = await first<EditorialList[]>((ok, err) => subscribePublished(guestDb(), ok, err));
    expect(shelf.map((l) => l.slug)).toEqual(["alpha", "charlie"]);

    await setShelfOrder(ed, [
      { slug: "charlie", published: true },
      { slug: "bravo", published: false },
      { slug: "alpha", published: true },
    ]);
    // The client's first snapshot can come from its cache, which only holds
    // the drafts it has read; wait for the server's answer.
    const drafts = await first<EditorialList[]>(
      (ok, err) => subscribeDrafts(ed, ok, err),
      (lists) => lists.length === 3,
    );
    expect(drafts.map((l) => [l.slug, l.rank])).toEqual([
      ["charlie", 0],
      ["bravo", 10],
      ["alpha", 20],
    ]);
    shelf = await first<EditorialList[]>((ok, err) => subscribePublished(guestDb(), ok, err));
    expect(shelf.map((l) => l.slug)).toEqual(["charlie", "alpha"]);
  });

  test("every built-in list passes the rules as a draft and when published", async () => {
    const ed = userDb("ed");
    for (const [i, { slug, ...starter }] of BUILT_IN_LISTS.entries()) {
      await createDraft(ed, { slug, content: { ...starter, curator: "Ed" }, rank: i * RANK_STEP });
      const draft = await readDraft(ed, slug);
      expect(draft.filmCount).toBe(countFilms(starter));
      expect(sameContent(draft, { ...starter, curator: "Ed" })).toBe(true);
      await publishDraft(ed, draft, contentOf(draft));
    }
    const shelf = await first<EditorialList[]>((ok, err) => subscribePublished(guestDb(), ok, err));
    expect(shelf.map((l) => l.slug)).toEqual(BUILT_IN_LISTS.map((s) => s.slug));
  });
});

// ------------------------------------------------------------- access rules

describe("drafts and published lists (rules)", () => {
  beforeEach(async () => {
    await makeEditor("ed");
    await asAdmin(async (db) => {
      await setDoc(doc(db, "editorsChoiceDrafts/cold-war"), { ...rawList("cold-war"), createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
      await setDoc(doc(db, "editorsChoice/cold-war"), {
        ...rawList("cold-war"),
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
        publishedAt: Timestamp.now(),
      });
    });
  });

  test("anyone can read published lists; only editors can read drafts", async () => {
    for (const db of [guestDb(), userDb("bob"), userDb("ed")]) {
      await assertSucceeds(getDoc(doc(db, "editorsChoice/cold-war")));
      await assertSucceeds(getDocs(collection(db, "editorsChoice")));
    }
    for (const db of [guestDb(), userDb("bob")]) {
      await assertFails(getDoc(doc(db, "editorsChoiceDrafts/cold-war")));
      await assertFails(getDocs(collection(db, "editorsChoiceDrafts")));
    }
    await assertSucceeds(getDocs(collection(userDb("ed"), "editorsChoiceDrafts")));
  });

  test("non-editors can't create, change, publish or delete anything", async () => {
    for (const db of [guestDb(), userDb("bob")]) {
      await assertFails(setDoc(doc(db, "editorsChoiceDrafts/new-list"), rawList("new-list")));
      await assertFails(updateDoc(doc(db, "editorsChoiceDrafts/cold-war"), { title: "Hacked", updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(db, "editorsChoice/cold-war"), { title: "Hacked", updatedAt: serverTimestamp() }));
      await assertFails(setDoc(doc(db, "editorsChoice/new-list"), { ...rawList("new-list"), publishedAt: serverTimestamp() }));
      await assertFails(deleteDoc(doc(db, "editorsChoice/cold-war")));
      await assertFails(deleteDoc(doc(db, "editorsChoiceDrafts/cold-war")));
    }
  });

  test("drafts must have the expected shape", async () => {
    const ed = userDb("ed");
    const create = (slug: string, over: DocumentData) => setDoc(doc(ed, `editorsChoiceDrafts/${slug}`), rawList(slug, over));
    await assertSucceeds(create("good-list", {}));
    await assertFails(create("extra-field", { secret: true }));
    await assertFails(create("no-title", { title: "" }));
    await assertFails(create("long-title", { title: "x".repeat(81) }));
    await assertFails(create("long-dek", { dek: "x".repeat(601) }));
    await assertFails(create("too-many-films", { filmCount: 201 }));
    await assertFails(create("no-sections", { sections: [] }));
    await assertFails(create("bad-cover", { coverMovieId: "1" }));
    await assertFails(create("bad-rank", { rank: -1 }));
    await assertFails(create("wrong-slug", { slug: "other-slug" }));
    await assertFails(create("Bad_Slug", { slug: "Bad_Slug" }));
    await assertFails(create("old-created", { createdAt: Timestamp.fromMillis(0) }));
    await assertFails(create("stale-update", { updatedAt: Timestamp.fromMillis(0) }));
    const missing = rawList("missing-field");
    delete missing.kicker;
    await assertFails(setDoc(doc(ed, "editorsChoiceDrafts/missing-field"), missing));
    // createdAt never changes after creation.
    await assertFails(updateDoc(doc(ed, "editorsChoiceDrafts/cold-war"), { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(ed, "editorsChoiceDrafts/cold-war"), { title: "Renamed", updatedAt: serverTimestamp() }));
  });

  test("a published list needs its draft and a publish time", async () => {
    const ed = userDb("ed");
    // No draft for this slug.
    await assertFails(setDoc(doc(ed, "editorsChoice/orphan"), { ...rawList("orphan"), publishedAt: serverTimestamp() }));
    // Writing the draft in the same batch is fine.
    const batch = writeBatch(ed);
    batch.set(doc(ed, "editorsChoiceDrafts/orphan"), rawList("orphan"));
    batch.set(doc(ed, "editorsChoice/orphan"), { ...rawList("orphan"), publishedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
    await assertFails(updateDoc(doc(ed, "editorsChoice/cold-war"), { publishedAt: null, updatedAt: serverTimestamp() }));
    // Deleting a draft and its published copy together is allowed.
    const remove = writeBatch(ed);
    remove.delete(doc(ed, "editorsChoice/orphan"));
    remove.delete(doc(ed, "editorsChoiceDrafts/orphan"));
    await assertSucceeds(remove.commit());
  });

  test("an editor removed in the console loses access at once", async () => {
    const ed = userDb("ed");
    await assertSucceeds(getDoc(doc(ed, "editorsChoiceDrafts/cold-war")));
    await asAdmin((db) => deleteDoc(doc(db, "editors/ed")));
    await assertFails(getDoc(doc(ed, "editorsChoiceDrafts/cold-war")));
    await assertFails(updateDoc(doc(ed, "editorsChoice/cold-war"), { title: "Renamed", updatedAt: serverTimestamp() }));
  });
});
