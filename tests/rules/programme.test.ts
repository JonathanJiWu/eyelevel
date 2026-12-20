/**
 * The Discover programme against the Firestore emulator with the real rules:
 * the app's data-layer functions (src/data/programme.ts) for editors, and raw
 * allow/deny checks for everyone else.
 *
 * Needs the Firestore emulator: run with `npm run test:rules`.
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, setLogLevel, Timestamp, updateDoc, writeBatch, type DocumentData, type Firestore } from "firebase/firestore";
import { EditorialError } from "@/src/data/editorial";
import {
  createProgrammeDraft,
  deleteProgramme,
  publishProgramme,
  saveProgrammeDraft,
  subscribeProgramme,
  unpublishProgramme,
} from "@/src/data/programme";
import { refs, toProgramme } from "@/src/data/refs";
import type { Programme, ProgrammeContent } from "@/src/data/types";
import { cleanProgramme, defaultProgramme, programmeStatus, setListHidden, togglePick } from "@/src/lib/programme";
import { LENS_DEFINITIONS } from "@/src/server/lenses";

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

const adminSet = (path: string, data: DocumentData) => asAdmin((db) => setDoc(doc(db, path), data));
const adminGet = (path: string) => asAdmin(async (db) => (await getDoc(doc(db, path))).data());

/** What the site owner does in the Firebase console. */
const makeEditor = (uid: string) => adminSet(`editors/${uid}`, { name: uid });

async function readDraft(db: Firestore): Promise<Programme> {
  const programme = toProgramme(await getDoc(refs.programmeDraft(db)));
  if (!programme) throw new Error("No programme draft");
  return programme;
}

async function caught(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error("Expected the promise to reject");
}

/** The built-in lenses as /api/lenses serves them when TMDB knows every name (ids made up here). */
const builtInLenses = LENS_DEFINITIONS.map((l, i) => ({
  id: l.id,
  title: l.title,
  blurb: l.blurb,
  params: { ...(l.params ?? {}), ...(l.keywords ? { keywords: String(1000 + i) } : {}), ...(l.companies ? { companies: String(2000 + i) } : {}) },
}));

const programme = (over: Partial<ProgrammeContent> = {}): ProgrammeContent => ({ ...defaultProgramme(builtInLenses), ...over });

/** A valid stored document, as the data layer would write it. */
const rawProgramme = (over: DocumentData = {}): DocumentData => ({
  ...cleanProgramme(programme()),
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  publishedAt: null,
  ...over,
});

// ---------------------------------------------------------------- workflow

describe("programme workflow (data layer)", () => {
  const ed = "editor-1";

  test("start, autosave, publish, change, republish, unpublish and delete", async () => {
    await makeEditor(ed);
    const db = userDb(ed);

    await createProgrammeDraft(db, programme());
    let draft = await readDraft(db);
    expect(draft.title).toBe("Now showing");
    expect(draft.lenses.map((l) => l.id)).toEqual(LENS_DEFINITIONS.map((l) => l.id));
    expect(draft.publishedAt).toBeNull();
    // Nothing is public yet.
    expect((await getDoc(refs.programmePublished(guestDb()))).exists()).toBe(false);
    // There is one draft.
    expect(await caught(createProgrammeDraft(db, programme()))).toBeInstanceOf(EditorialError);

    // Autosave: a new heading, the canon first, a built-in list featured and another hidden.
    let content = programme({ eyebrow: "This week", title: "Cold War nights", note: "Spies, walls and bombs." });
    content = togglePick(content, "so-bad-its-good");
    content = setListHidden(content, "nineties-kids", true);
    content = { ...content, lenses: [content.lenses[1], content.lenses[0], ...content.lenses.slice(2)] };
    await saveProgrammeDraft(db, content);
    draft = await readDraft(db);
    expect(draft.title).toBe("Cold War nights");
    expect(draft.picks).toEqual(["so-bad-its-good"]);
    expect(draft.hiddenLists).toEqual(["nineties-kids"]);
    expect(draft.lenses[0].id).toBe("the-canon");

    // Publish: everyone (signed out too) can read it.
    await publishProgramme(db, draft, content);
    const live = toProgramme(await getDoc(refs.programmePublished(guestDb())));
    expect(live?.title).toBe("Cold War nights");
    expect(live?.lenses[0].id).toBe("the-canon");
    expect(live?.publishedAt).toBeInstanceOf(Timestamp);
    draft = await readDraft(db);
    expect(draft.publishedAt).toBeInstanceOf(Timestamp);
    expect(programmeStatus(draft, live)).toBe("published");

    // A change saved to the draft isn't public until it's published again.
    const changed = { ...content, title: "Cold War weekend" };
    await saveProgrammeDraft(db, changed);
    draft = await readDraft(db);
    expect(programmeStatus(draft, toProgramme(await getDoc(refs.programmePublished(guestDb()))))).toBe("changed");
    await publishProgramme(db, draft, changed);
    expect(toProgramme(await getDoc(refs.programmePublished(guestDb())))?.title).toBe("Cold War weekend");

    // The guest's live view follows along.
    const seen = await new Promise<Programme | null>((resolvePromise, reject) => {
      const stop = subscribeProgramme(
        guestDb(),
        (p) => {
          stop();
          resolvePromise(p);
        },
        reject,
      );
    });
    expect(seen?.title).toBe("Cold War weekend");

    // Unpublishing puts the built-in programme back; the draft stays.
    await unpublishProgramme(db);
    expect((await getDoc(refs.programmePublished(guestDb()))).exists()).toBe(false);
    draft = await readDraft(db);
    expect(draft.publishedAt).toBeNull();
    expect(draft.title).toBe("Cold War weekend");

    await publishProgramme(db, draft, changed);
    await deleteProgramme(db);
    expect((await getDoc(refs.programmePublished(guestDb()))).exists()).toBe(false);
    expect(await asAdmin(async (admin) => (await getDoc(refs.programmeDraft(admin))).exists())).toBe(false);
  });

  test("a programme with an unfinished lens or no heading can't be published", async () => {
    await makeEditor(ed);
    const db = userDb(ed);
    await createProgrammeDraft(db, programme());
    const draft = await readDraft(db);

    const untitled = programme({ lenses: [...builtInLenses, { id: "lens", title: "", blurb: "", params: { genres: "18" } }] });
    await saveProgrammeDraft(db, untitled); // drafts may hold unfinished lenses
    expect((await readDraft(db)).lenses).toHaveLength(builtInLenses.length + 1);
    expect((await caught(publishProgramme(db, draft, untitled))).message).toBe("Lens No. 16: Give this lens a title.");

    const unfiltered = programme({ lenses: [{ id: "lens", title: "Everything", blurb: "", params: {} }] });
    expect((await caught(publishProgramme(db, draft, unfiltered))).message).toBe("Lens No. 01: Choose at least one filter.");

    const twins = programme({ lenses: [builtInLenses[0], { ...builtInLenses[0], id: "twin", title: "Twin" }] });
    expect((await caught(publishProgramme(db, draft, twins))).message).toMatch(/^Lens No\. 02: Uses the same filters as No\. 01/);

    expect((await caught(publishProgramme(db, draft, programme({ title: "  " })))).message).toBe("Give the programme a heading.");
    expect((await getDoc(refs.programmePublished(guestDb()))).exists()).toBe(false);
  });
});

// ------------------------------------------------------------------- rules

describe("programme rules", () => {
  const ed = "editor-1";
  const viewer = "viewer-1";
  const draftPath = "programmeDrafts/discover";
  const livePath = "programme/discover";

  test("anyone can read the published programme; only editors can read the draft", async () => {
    await makeEditor(ed);
    await adminSet(draftPath, rawProgramme());
    await adminSet(livePath, rawProgramme({ publishedAt: Timestamp.now() }));
    await assertSucceeds(getDoc(doc(guestDb(), livePath)));
    await assertSucceeds(getDoc(doc(userDb(viewer), livePath)));
    await assertFails(getDoc(doc(guestDb(), draftPath)));
    await assertFails(getDoc(doc(userDb(viewer), draftPath)));
    await assertSucceeds(getDoc(doc(userDb(ed), draftPath)));
  });

  test("non-editors can't start, change, publish or delete the programme", async () => {
    const db = userDb(viewer);
    await assertFails(setDoc(doc(db, draftPath), rawProgramme()));
    await assertFails(createProgrammeDraft(db, programme()));
    await adminSet(draftPath, rawProgramme());
    await assertFails(updateDoc(doc(db, draftPath), { title: "Mine now", updatedAt: serverTimestamp() }));
    const batch = writeBatch(db);
    batch.set(doc(db, livePath), rawProgramme({ publishedAt: serverTimestamp() }));
    await assertFails(batch.commit());
    await adminSet(livePath, rawProgramme({ publishedAt: Timestamp.now() }));
    await assertFails(deleteDoc(doc(db, livePath)));
    await assertFails(deleteDoc(doc(db, draftPath)));
    await assertFails(deleteDoc(doc(guestDb(), livePath)));
  });

  test("the draft must have the expected shape", async () => {
    await makeEditor(ed);
    const db = userDb(ed);
    await assertFails(setDoc(doc(db, "programmeDrafts/elsewhere"), rawProgramme())); // one programme, for Discover
    await assertFails(setDoc(doc(db, draftPath), rawProgramme({ extra: true })));
    const { note: _note, ...withoutNote } = rawProgramme();
    await assertFails(setDoc(doc(db, draftPath), withoutNote));
    await assertFails(setDoc(doc(db, draftPath), rawProgramme({ title: "x".repeat(61) })));
    await assertFails(setDoc(doc(db, draftPath), rawProgramme({ eyebrow: 7 })));
    await assertFails(setDoc(doc(db, draftPath), rawProgramme({ note: "x".repeat(281) })));
    await assertFails(setDoc(doc(db, draftPath), rawProgramme({ picks: ["a-list", "b-list", "c-list", "d-list"] })));
    await assertFails(setDoc(doc(db, draftPath), rawProgramme({ hiddenLists: "nineties-kids" })));
    await assertFails(setDoc(doc(db, draftPath), rawProgramme({ lenses: Array.from({ length: 31 }, (_, i) => ({ id: `l${i}` })) })));
    await assertFails(setDoc(doc(db, draftPath), rawProgramme({ createdAt: Timestamp.fromMillis(0) })));
    await assertFails(setDoc(doc(db, draftPath), rawProgramme({ updatedAt: Timestamp.fromMillis(0) })));
    // While typing, a draft's heading may be empty.
    await assertSucceeds(setDoc(doc(db, draftPath), rawProgramme({ title: "" })));
    // createdAt can't be rewritten later.
    await assertFails(updateDoc(doc(db, draftPath), { createdAt: Timestamp.fromMillis(0), updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db, draftPath), { title: "Late show", updatedAt: serverTimestamp() }));
  });

  test("a published programme needs its draft, a heading and a publish time", async () => {
    await makeEditor(ed);
    const db = userDb(ed);
    await assertFails(setDoc(doc(db, livePath), rawProgramme({ publishedAt: serverTimestamp() }))); // no draft
    await adminSet(draftPath, rawProgramme());
    await assertFails(setDoc(doc(db, livePath), rawProgramme())); // no publish time
    await assertFails(setDoc(doc(db, livePath), rawProgramme({ title: "", publishedAt: serverTimestamp() })));
    await assertFails(setDoc(doc(db, "programme/elsewhere"), rawProgramme({ publishedAt: serverTimestamp() })));
    await assertSucceeds(setDoc(doc(db, livePath), rawProgramme({ publishedAt: serverTimestamp() })));
    expect((await adminGet(livePath))?.title).toBe("Now showing");
    await assertSucceeds(deleteDoc(doc(db, livePath)));
  });

  test("an editor removed in the console loses access at once", async () => {
    await makeEditor(ed);
    const db = userDb(ed);
    await createProgrammeDraft(db, programme());
    await asAdmin((admin) => deleteDoc(doc(admin, `editors/${ed}`)));
    await assertFails(getDoc(doc(db, draftPath)));
    await assertFails(saveProgrammeDraft(db, programme({ title: "Gone" })));
  });
});
