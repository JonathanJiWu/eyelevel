/**
 * Delete every document that belongs to a user. Called before deleting the
 * Firebase Auth account (which must happen last, while still authenticated).
 */
import {
  collectionGroup,
  FirestoreError,
  getDoc,
  getDocs,
  orderBy,
  query,
  where,
  writeBatch,
  type DocumentReference,
  type Firestore,
  type QuerySnapshot,
} from "firebase/firestore";
import { refs } from "./refs";

async function deleteAll(db: Firestore, docRefs: DocumentReference[]) {
  for (let i = 0; i < docRefs.length; i += 450) {
    const batch = writeBatch(db);
    for (const ref of docRefs.slice(i, i + 450)) batch.delete(ref);
    await batch.commit();
  }
}

/**
 * The diary and comments arrived with later database rules. Before those
 * are published nobody can have written any, and reading them is refused:
 * that's nothing to delete. (A missing index is the same story for the
 * comments someone wrote on friends' entries.)
 */
async function docsOrNone(read: Promise<QuerySnapshot>, tolerate: string[]): Promise<DocumentReference[]> {
  try {
    return (await read).docs.map((d) => d.ref);
  } catch (e) {
    if (e instanceof FirestoreError && tolerate.includes(e.code)) return [];
    throw e;
  }
}

export async function deleteUserData(db: Firestore, uid: string, usernameLower: string | null) {
  // Nobody can find them any more (before the rules for finding friends are
  // published there are no entries, and listing them is refused).
  const findEntries = await docsOrNone(getDocs(query(refs.findBy(db), where("uid", "==", uid))), ["permission-denied"]);
  await deleteAll(db, findEntries);
  const [library, watchlists, activity, incoming, outgoing, friendships, diary, commentsOnMine, commentsByMe] = await Promise.all([
    getDocs(refs.library(db, uid)),
    getDocs(refs.watchlists(db, uid)),
    getDocs(refs.activity(db, uid)),
    getDocs(query(refs.friendRequests(db), where("to", "==", uid))),
    getDocs(query(refs.friendRequests(db), where("from", "==", uid))),
    getDocs(query(refs.friendships(db), where("members", "array-contains", uid))),
    docsOrNone(getDocs(refs.diary(db, uid)), ["permission-denied"]),
    docsOrNone(getDocs(query(collectionGroup(db, "comments"), where("entryOwner", "==", uid), orderBy("createdAt", "desc"))), [
      "permission-denied",
      "failed-precondition",
    ]),
    docsOrNone(getDocs(query(collectionGroup(db, "comments"), where("author", "==", uid))), ["permission-denied", "failed-precondition"]),
  ]);
  // Comments before the entries they're on; others' comments on friends'
  // entries go too (their author may delete them).
  const comments = new Map([...commentsOnMine, ...commentsByMe].map((ref) => [ref.path, ref]));
  await deleteAll(db, [...comments.values()]);
  await deleteAll(db, [
    ...library.docs.map((d) => d.ref),
    ...watchlists.docs.map((d) => d.ref),
    ...activity.docs.map((d) => d.ref),
    ...diary,
    ...incoming.docs.map((d) => d.ref),
    ...outgoing.docs.map((d) => d.ref),
    ...friendships.docs.map((d) => d.ref),
  ]);
  // Profile and private docs first; the username claim last (rules release a
  // claim only once the profile no longer uses it). Every step tolerates a
  // previous partial run, so deletion can simply be retried.
  await deleteAll(db, [refs.sharedIndex(db, uid), refs.sharedFeed(db, uid), refs.profile(db, uid), refs.user(db, uid)]);
  if (usernameLower) {
    const claim = await getDoc(refs.username(db, usernameLower));
    if (claim.exists() && claim.data()?.uid === uid) await deleteAll(db, [claim.ref]);
  }
}
