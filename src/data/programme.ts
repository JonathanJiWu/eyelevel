/**
 * Discover programme storage, the same way as Editor's Choice lists: editors
 * work on a draft (programmeDrafts/discover, readable by editors only), and
 * publishing copies it to programme/discover, which everyone can read, in the
 * same batch that stamps the draft. Unpublishing deletes the public copy, and
 * Discover goes back to its built-in programme. Firestore rules allow these
 * writes only for accounts listed in editors/{uid}.
 */
import { onSnapshot, runTransaction, serverTimestamp, updateDoc, writeBatch } from "@/src/lib/firestore";
import type { Firestore, FirestoreError, Unsubscribe } from "firebase/firestore";
import { cleanProgramme, programmeProblem } from "@/src/lib/programme";
import { EditorialError } from "./editorial";
import { refs, toProgramme } from "./refs";
import type { Programme, ProgrammeContent } from "./types";

/** Starts the draft; fails if there already is one. */
export async function createProgrammeDraft(db: Firestore, content: ProgrammeContent): Promise<void> {
  const ref = refs.programmeDraft(db);
  const data = cleanProgramme(content);
  await runTransaction(db, async (tx) => {
    const existing = await tx.get(ref);
    if (existing.exists()) throw new EditorialError("There already is a programme draft.");
    tx.set(ref, { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), publishedAt: null });
  });
}

export async function saveProgrammeDraft(db: Firestore, content: ProgrammeContent): Promise<void> {
  await updateDoc(refs.programmeDraft(db), { ...cleanProgramme(content), updatedAt: serverTimestamp() });
}

/** Saves the draft and puts it on Discover, in one batch. */
export async function publishProgramme(db: Firestore, draft: Programme, content: ProgrammeContent): Promise<void> {
  const data = cleanProgramme(content);
  const problem = programmeProblem(data);
  if (problem) throw new EditorialError(problem);
  const batch = writeBatch(db);
  batch.update(refs.programmeDraft(db), { ...data, updatedAt: serverTimestamp(), publishedAt: serverTimestamp() });
  batch.set(refs.programmePublished(db), {
    ...data,
    createdAt: draft.createdAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
    publishedAt: serverTimestamp(),
  });
  await batch.commit();
}

/** Discover goes back to the built-in programme; the draft stays. */
export async function unpublishProgramme(db: Firestore): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(refs.programmePublished(db));
  batch.update(refs.programmeDraft(db), { publishedAt: null, updatedAt: serverTimestamp() });
  await batch.commit();
}

/** Deletes the draft and the published programme. */
export async function deleteProgramme(db: Firestore): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(refs.programmePublished(db));
  batch.delete(refs.programmeDraft(db));
  await batch.commit();
}

type OnError = (error: FirestoreError) => void;

/** The published programme (null when there is none). */
export function subscribeProgramme(db: Firestore, onChange: (programme: Programme | null) => void, onError: OnError): Unsubscribe {
  return onSnapshot(refs.programmePublished(db), (snap) => onChange(toProgramme(snap)), onError);
}

/** The draft (editors only; null when there is none). */
export function subscribeProgrammeDraft(db: Firestore, onChange: (programme: Programme | null) => void, onError: OnError): Unsubscribe {
  return onSnapshot(refs.programmeDraft(db), (snap) => onChange(toProgramme(snap)), onError);
}
