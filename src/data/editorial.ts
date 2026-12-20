/**
 * Editor's Choice storage.
 *
 * Editors work on drafts (editorsChoiceDrafts/{slug}, readable by editors
 * only). Publishing copies a draft to editorsChoice/{slug}, which everyone can
 * read, in the same batch that stamps the draft. Unpublishing deletes the
 * public copy. Firestore rules allow these writes only for accounts listed in
 * editors/{uid}.
 */
import { limit, onSnapshot, query, runTransaction, serverTimestamp, updateDoc, writeBatch } from "@/src/lib/firestore";
import type { FirestoreError, Firestore, Unsubscribe } from "firebase/firestore";
import { cleanContent, countFilms, shelfOrder, validateSlug } from "@/src/lib/editorial";
import { refs, toEditorialList } from "./refs";
import type { EditorialContent, EditorialList } from "./types";

export class EditorialError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EditorialError";
  }
}

/** Shelf positions are spaced out so a list can be slotted between two others. */
export const RANK_STEP = 10;

function contentData(content: EditorialContent) {
  const clean = cleanContent(content);
  if (!clean.title) throw new EditorialError("Give the list a title.");
  return { ...clean, filmCount: countFilms(clean) };
}

/** Creates a draft; fails if a list already uses the slug. */
export async function createDraft(db: Firestore, input: { slug: string; content: EditorialContent; rank: number }): Promise<void> {
  const problem = validateSlug(input.slug);
  if (problem) throw new EditorialError(`Link: ${problem}`);
  const data = contentData(input.content);
  const ref = refs.editorialDraft(db, input.slug);
  await runTransaction(db, async (tx) => {
    const existing = await tx.get(ref);
    if (existing.exists()) throw new EditorialError("A list already uses that link. Choose another one.");
    tx.set(ref, {
      slug: input.slug,
      ...data,
      rank: input.rank,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      publishedAt: null,
    });
  });
}

export async function saveDraft(db: Firestore, slug: string, content: EditorialContent): Promise<void> {
  await updateDoc(refs.editorialDraft(db, slug), { ...contentData(content), updatedAt: serverTimestamp() });
}

/** Saves the draft and makes it public, in one batch. */
export async function publishDraft(db: Firestore, draft: EditorialList, content: EditorialContent): Promise<void> {
  const data = contentData(content);
  if (data.filmCount === 0) throw new EditorialError("Add at least one film before publishing.");
  const batch = writeBatch(db);
  batch.update(refs.editorialDraft(db, draft.slug), { ...data, updatedAt: serverTimestamp(), publishedAt: serverTimestamp() });
  batch.set(refs.editorialPublishedList(db, draft.slug), {
    slug: draft.slug,
    ...data,
    rank: draft.rank,
    createdAt: draft.createdAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
    publishedAt: serverTimestamp(),
  });
  await batch.commit();
}

/** Takes a list off the shelf; the draft stays. */
export async function unpublishList(db: Firestore, slug: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(refs.editorialPublishedList(db, slug));
  batch.update(refs.editorialDraft(db, slug), { publishedAt: null, updatedAt: serverTimestamp() });
  await batch.commit();
}

/** Deletes the draft and, if published, the public list. */
export async function deleteEditorialList(db: Firestore, slug: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(refs.editorialPublishedList(db, slug));
  batch.delete(refs.editorialDraft(db, slug));
  await batch.commit();
}

/** Stores the shelf order: `lists` from first to last. */
export async function setShelfOrder(db: Firestore, lists: { slug: string; published: boolean }[]): Promise<void> {
  const batch = writeBatch(db);
  lists.forEach((list, index) => {
    const rank = index * RANK_STEP;
    batch.update(refs.editorialDraft(db, list.slug), { rank, updatedAt: serverTimestamp() });
    if (list.published) batch.update(refs.editorialPublishedList(db, list.slug), { rank, updatedAt: serverTimestamp() });
  });
  await batch.commit();
}

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------

type OnError = (error: FirestoreError) => void;

const lists = (docs: Parameters<typeof toEditorialList>[0][]) => docs.map(toEditorialList).filter((l): l is EditorialList => l !== null);

/** Whether the signed-in account is an editor (its own editors/{uid} document exists). */
export function subscribeEditorStatus(db: Firestore, uid: string, onChange: (isEditor: boolean) => void, onError: OnError): Unsubscribe {
  return onSnapshot(refs.editor(db, uid), (snap) => onChange(snap.exists()), onError);
}

/** Published lists in shelf order. */
export function subscribePublished(db: Firestore, onChange: (lists: EditorialList[]) => void, onError: OnError): Unsubscribe {
  return onSnapshot(query(refs.editorialPublished(db), limit(50)), (snap) => onChange(shelfOrder(lists(snap.docs))), onError);
}

export function subscribePublishedList(db: Firestore, slug: string, onChange: (list: EditorialList | null) => void, onError: OnError): Unsubscribe {
  return onSnapshot(refs.editorialPublishedList(db, slug), (snap) => onChange(toEditorialList(snap)), onError);
}

/** All drafts in shelf order (editors only). */
export function subscribeDrafts(db: Firestore, onChange: (lists: EditorialList[]) => void, onError: OnError): Unsubscribe {
  return onSnapshot(query(refs.editorialDrafts(db), limit(100)), (snap) => onChange(shelfOrder(lists(snap.docs))), onError);
}

export function subscribeDraft(db: Firestore, slug: string, onChange: (list: EditorialList | null) => void, onError: OnError): Unsubscribe {
  return onSnapshot(refs.editorialDraft(db, slug), (snap) => onChange(toEditorialList(snap)), onError);
}
