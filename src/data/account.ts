/**
 * Delete every document that belongs to a user. Called before deleting the
 * Firebase Auth account (which must happen last, while still authenticated).
 */
import { collectionGroup, deleteDoc, FirestoreError, getDoc, getDocs, orderBy, query, where, writeBatch } from "@/src/lib/firestore";
import type { DocumentReference, Firestore, QuerySnapshot } from "firebase/firestore";
import { isNearbyCell } from "@/src/lib/geohash";
import { isRoundCode } from "@/src/lib/swipe";
import { setEntryLike } from "./diary";
import { beaconRef } from "./nearby";
import { refs } from "./refs";
import { sendRefs } from "./sends";
import { roundRefs } from "./swipes";

/** What only this device knows about: rounds it joined and the cells of its People nearby beacons. */
export interface DeviceLeftovers {
  rounds?: string[];
  nearbyCells?: string[];
}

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

/**
 * Takes back this user's likes on friends' logs. Likes aren't indexed, so each
 * friend's shared logs are read; it has to happen while they're still friends
 * (afterwards the rules won't let them unlike).
 */
async function removeLikesOnFriendsLogs(db: Firestore, uid: string, friendships: QuerySnapshot) {
  const friends = friendships.docs.flatMap((d) => ((d.data().members as string[] | undefined) ?? []).filter((m) => m !== uid));
  for (const friend of friends) {
    let logs;
    try {
      logs = await getDocs(query(refs.diary(db, friend), where("visibility", "==", "friends")));
    } catch (e) {
      // Before the diary's rules are published there's nothing to unlike.
      if (e instanceof FirestoreError && e.code === "permission-denied") continue;
      throw e;
    }
    const liked = logs.docs.filter((d) => {
      const likes = d.data().likes as Record<string, unknown> | undefined;
      return Boolean(likes && typeof likes === "object" && uid in likes);
    });
    await Promise.all(liked.map((d) => setEntryLike(db, friend, d.id, uid, false)));
  }
}

/**
 * This user's swipes in rounds the device joined, and its People nearby
 * beacons. Rounds close and are deleted within a day or two, and beacons
 * within a night, so a miss here (another device) is cleaned up anyway.
 */
async function removeDeviceLeftovers(db: Firestore, uid: string, leftovers: DeviceLeftovers) {
  const docs = [
    ...(leftovers.rounds ?? []).filter(isRoundCode).map((code) => roundRefs.swiper(db, code, uid)),
    ...(leftovers.nearbyCells ?? []).filter(isNearbyCell).map((cell) => beaconRef(db, cell, uid)),
  ];
  await Promise.all(docs.map((ref) => deleteDoc(ref).catch(() => undefined)));
}

/**
 * Deletes what `list` finds. The rules refuse deleting a pick or a removed
 * person that's already gone, and refuse the whole batch with it, so when the
 * nightly clean-up deleted some between the listing and the delete, it lists
 * again and retries once.
 */
async function deleteListed(db: Firestore, list: () => Promise<DocumentReference[]>) {
  try {
    await deleteAll(db, await list());
  } catch (e) {
    if (!(e instanceof FirestoreError && e.code === "permission-denied")) throw e;
    await deleteAll(db, await list());
  }
}

/** The people in my send and those I removed from it, which only I can list by sendOwner. */
const subdocsOfMySend = (db: Firestore, uid: string, code: string) => async () => [
  ...(await docsOrNone(getDocs(query(sendRefs.pickers(db, code), where("sendOwner", "==", uid))), [])),
  ...(await docsOrNone(getDocs(query(sendRefs.removedPeople(db, code), where("sendOwner", "==", uid))), [])),
];

/**
 * What the sending of lists stores for this user: their sends, each after the
 * people's picks in it and the people they removed (a code could be used again,
 * and what's left would then affect the new send); their own picks in others'
 * sends; and the collections they deleted (so they aren't made again). Before
 * the rules for sends are published there are none, and reading them is refused.
 */
async function deleteSendData(db: Firestore, uid: string) {
  const mine = await docsOrNone(getDocs(query(sendRefs.sends(db), where("createdBy", "==", uid))), ["permission-denied"]);
  for (const send of mine) {
    await deleteListed(db, subdocsOfMySend(db, uid, send.id));
    // The nightly clean-up may have deleted a send that's closed since the listing: deleting one that's gone is refused.
    await deleteListed(db, async () => ((await getDoc(send)).exists() ? [send] : []));
  }
  await deleteListed(db, () => docsOrNone(getDocs(query(collectionGroup(db, "pickers"), where("uid", "==", uid))), ["permission-denied", "failed-precondition"]));
  await deleteAll(db, await docsOrNone(getDocs(refs.dismissed(db, uid)), ["permission-denied"]));
}

export async function deleteUserData(db: Firestore, uid: string, usernameLower: string | null, leftovers: DeviceLeftovers = {}) {
  await removeDeviceLeftovers(db, uid, leftovers);
  // Nobody can find them any more (before the rules for finding friends are
  // published there are no entries, and listing them is refused).
  const findEntries = await docsOrNone(getDocs(query(refs.findBy(db), where("uid", "==", uid))), ["permission-denied"]);
  await deleteAll(db, findEntries);
  const [library, watchlists, activity, incoming, outgoing, friendships, diary, commentsOnMine, commentsByMe, blocks, reports] = await Promise.all([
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
    // Before the block and report rules are published there are none (and reading them is refused).
    docsOrNone(getDocs(refs.blockedList(db, uid)), ["permission-denied"]),
    docsOrNone(getDocs(query(refs.reports(db), where("reporter", "==", uid))), ["permission-denied"]),
  ]);
  await removeLikesOnFriendsLogs(db, uid, friendships);
  await deleteSendData(db, uid);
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
    ...blocks,
    ...reports,
  ]);
  // The profile and its username claim go in one write (the rules release a
  // name only with its profile, so names can't be hoarded). The name comes
  // from the profile itself when it's still there. Every step tolerates a
  // previous partial run, so deletion can simply be retried.
  const profile = await getDoc(refs.profile(db, uid));
  const name = (profile.exists() && (profile.data()?.usernameLower as string | undefined)) || usernameLower;
  const claim = name ? await getDoc(refs.username(db, name)) : null;
  const mine = claim && claim.exists() && claim.data()?.uid === uid ? [claim.ref] : [];
  const own = profile.exists() ? [refs.profile(db, uid)] : [];
  await deleteAll(db, [refs.sharedIndex(db, uid), refs.sharedFeed(db, uid), ...own, refs.user(db, uid), ...mine]);
  // A claim left by older rules (its profile already gone) is released too.
  if (usernameLower && usernameLower !== name) {
    const old = await getDoc(refs.username(db, usernameLower));
    if (old.exists() && old.data()?.uid === uid) await deleteAll(db, [old.ref]);
  }
}
