/**
 * Turning Firestore snapshots into React state without redrawing more than
 * changed.
 */
import type { QueryDocumentSnapshot, QuerySnapshot } from "firebase/firestore";

/** Sets one flag, keeping the same object when it's unchanged (so nothing re-renders). */
export function withFlag<T extends Record<string, boolean>>(key: keyof T, value: boolean) {
  return (state: T): T => (state[key] === value ? state : { ...state, [key]: value });
}

/**
 * A collection's documents as values, in the snapshot's order. A document that
 * didn't change keeps its value object from before, so memoized parts of the
 * screen (film cards) don't redraw for films that didn't change.
 */
export function readDocs<T>(
  snap: Pick<QuerySnapshot, "docs" | "docChanges">,
  previous: ReadonlyMap<string, T>,
  read: (doc: QueryDocumentSnapshot) => T | null,
): Map<string, T> {
  const changed = new Set(snap.docChanges().map((change) => change.doc.id));
  const next = new Map<string, T>();
  for (const doc of snap.docs) {
    const value = changed.has(doc.id) ? read(doc) : (previous.get(doc.id) ?? read(doc));
    if (value !== null) next.set(doc.id, value);
  }
  return next;
}
