/**
 * Finding friends you already know: by email address (from your phone's
 * contacts, or typed in), by the GitHub accounts you follow, or with an invite
 * link (which needs nothing stored).
 *
 *   findBy/{key}   { uid }   key "email:<SHA-256 of a verified email address, lowercased>"
 *                            or "github:<GitHub user id>" (src/lib/findKeys.ts)
 *
 * Only members who turned on "Let friends find me" have entries, and only for
 * an email address they verified or a GitHub account connected to their
 * eyelevel account: firestore.rules checks both against their sign-in token,
 * and checks privacy.findable. Anyone signed in can look a key up, but no one
 * can list the collection, so finding someone takes already knowing their
 * email address or GitHub account. Contact lists are never uploaded or stored:
 * their addresses are hashed on the device and each hash is looked up once.
 */
import { getDoc, getDocs, query, serverTimestamp, where, writeBatch } from "@/src/lib/firestore";
import type { Firestore } from "firebase/firestore";
import { errorCode } from "@/src/lib/errors";
import type { FindKey } from "@/src/lib/findKeys";
import { refs } from "./refs";

/** The lookup entries that point at this member (their keys). */
async function entriesFor(db: Firestore, uid: string): Promise<string[]> {
  const snap = await getDocs(query(refs.findBy(db), where("uid", "==", uid)));
  return snap.docs.map((d) => d.id);
}

/**
 * Whether the published database rules include finding friends. Rules older
 * than the app refuse everything in findBy, even a member's own entries; then
 * the choice can't be saved and no one can be looked up. Any other error
 * counts as ready, so a passing glitch hides nothing.
 */
export async function findFriendsReady(db: Firestore, uid: string): Promise<boolean> {
  try {
    await entriesFor(db, uid);
    return true;
  } catch (e) {
    return errorCode(e) !== "permission-denied";
  }
}

/**
 * Turn "Let friends find me" on or off. On: an entry for each key this member
 * can be found by (the keys from their sign-in token, see ownFindKeys). Off:
 * every entry that points at them goes, in the same write.
 */
export async function setFindable(db: Firestore, uid: string, findable: boolean, keys: FindKey[]): Promise<void> {
  const existing = await entriesFor(db, uid);
  const wanted = new Set<string>(findable ? keys : []);
  const batch = writeBatch(db);
  batch.update(refs.user(db, uid), { "privacy.findable": findable, updatedAt: serverTimestamp() });
  for (const key of existing) if (!wanted.has(key)) batch.delete(refs.findKey(db, key));
  for (const key of wanted) if (!existing.includes(key)) batch.set(refs.findKey(db, key), { uid });
  await batch.commit();
}

/**
 * For someone who can be found: bring their entries up to date with the keys
 * they have now (an email address verified since, a GitHub account connected
 * or removed). Writes nothing when nothing changed.
 */
export async function syncFindKeys(db: Firestore, uid: string, keys: FindKey[]): Promise<void> {
  const existing = await entriesFor(db, uid);
  const wanted = new Set<string>(keys);
  const stale = existing.filter((key) => !wanted.has(key));
  const missing = [...wanted].filter((key) => !existing.includes(key));
  if (!stale.length && !missing.length) return;
  const batch = writeBatch(db);
  for (const key of stale) batch.delete(refs.findKey(db, key));
  for (const key of missing) batch.set(refs.findKey(db, key), { uid });
  await batch.commit();
}

/** Look keys up, a few at a time. Returns the members found (not `me`), each once, in the order of their keys. */
export async function lookUpFindKeys(db: Firestore, keys: readonly FindKey[], me: string, concurrency = 8): Promise<string[]> {
  const found: (string | null)[] = new Array(keys.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < keys.length) {
      const index = next++;
      const snap = await getDoc(refs.findKey(db, keys[index]));
      const uid: unknown = snap.exists() ? snap.data().uid : null;
      if (typeof uid === "string" && uid && uid !== me) found[index] = uid;
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, keys.length) }, worker));
  return [...new Set(found.filter((uid): uid is string => uid !== null))];
}

export class GithubFollowsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GithubFollowsError";
  }
}

/**
 * The ids of the GitHub accounts someone follows (their public follows), read
 * with the access token GitHub gave eyelevel when they connected it. The
 * token is used for this read only and never stored.
 */
export async function fetchGithubFollowing(token: string, maxPages = 10, fetcher: typeof fetch = fetch): Promise<number[]> {
  const ids: number[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const response = await fetcher(`https://api.github.com/user/following?per_page=100&page=${page}`, {
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new GithubFollowsError(
        response.status === 401 ? "GitHub didn't accept the sign-in. Please try again." : "GitHub isn't answering right now. Please try again later.",
      );
    }
    const users: unknown = await response.json();
    if (!Array.isArray(users)) break;
    for (const user of users) {
      const id = (user as { id?: unknown } | null)?.id;
      if (typeof id === "number" && Number.isInteger(id) && id > 0) ids.push(id);
    }
    if (users.length < 100) break;
  }
  return ids;
}
