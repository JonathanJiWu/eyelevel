/**
 * Each person's recent shareable activity, in users/{uid}/shared/feed, which
 * their friends read to build their feeds. It's written after the change it
 * describes, on its own: if it fails (for example before the database rules
 * that include it are published), nothing else does.
 */
import { serverTimestamp, setDoc } from "@/src/lib/firestore";
import type { Firestore } from "firebase/firestore";
import { refs } from "./refs";
import type { FeedEvent } from "./types";

/** Firestore doesn't store `undefined`; events only hold plain values. */
const plain = (event: FeedEvent) => ({ ...event });

export async function writeFeed(db: Firestore, uid: string, events: readonly FeedEvent[]): Promise<void> {
  await setDoc(refs.sharedFeed(db, uid), { version: 1, events: events.map(plain), updatedAt: serverTimestamp() });
}
