/**
 * Each person's recent shareable activity, in users/{uid}/shared/feed, which
 * their friends read to build their feeds. It's written after the change it
 * describes, on its own: if it fails (for example before the database rules
 * that include it are published), nothing else does.
 */
import { onSnapshot, serverTimestamp, setDoc, type Firestore, type FirestoreError, type Unsubscribe } from "firebase/firestore";
import { refs, toSharedFeed } from "./refs";
import type { FeedEvent, SharedFeed } from "./types";

/** Firestore doesn't store `undefined`; events only hold plain values. */
const plain = (event: FeedEvent) => ({ ...event });

export async function writeFeed(db: Firestore, uid: string, events: readonly FeedEvent[]): Promise<void> {
  await setDoc(refs.sharedFeed(db, uid), { version: 1, events: events.map(plain), updatedAt: serverTimestamp() });
}

export function subscribeFeed(db: Firestore, uid: string, onChange: (feed: SharedFeed | null) => void, onError: (error: FirestoreError) => void): Unsubscribe {
  return onSnapshot(refs.sharedFeed(db, uid), (snap) => onChange(toSharedFeed(snap)), onError);
}
