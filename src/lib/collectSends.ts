/**
 * One pass of the sender's collector (src/hooks/useCollectSends.ts): your copy
 * of each collection someone made from a list you sent, for the finished picks
 * that have none in your lists yet, made one at a time. Everything it reads
 * and writes comes in `pass` (your lists through `library()`, read again after
 * each wait), so it runs without React or the database in the unit tests.
 */
import type { CollectionInput } from "@/src/data/library";
import { LIMITS, type CollectionInfo, type LibraryEntry, type Send, type SendPick } from "@/src/data/types";
import { isAllowed } from "./moderation";
import { collectionName, collectionShown, isPickToken } from "./sends";

/** What a pass needs of your lists and library (LibraryContext's value has it). */
export interface CollectorLibrary {
  lists: readonly { id: string; name: string; collection: CollectionInfo | null }[];
  collections: readonly unknown[];
  entryFor: (movieId: number) => Pick<LibraryEntry, "listIds"> | undefined;
  createCollection: (input: CollectionInput) => Promise<string | null>;
}

export interface CollectorPass {
  /** The finished picks on your sends, as last heard. */
  picks: readonly SendPick[];
  /** Your lists and library as they are now. */
  library: () => CollectorLibrary;
  isBlocked: (uid: string) => boolean;
  /** The sources of the collections you deleted. */
  dismissed: () => ReadonlySet<string> | null;
  /** Sources that couldn't be made (the send is gone or unreadable): not tried again until eyelevel restarts. */
  failed: () => Set<string>;
  /**
   * Whether the account signed in is still the one this pass is for. Once it
   * isn't, the pass stops: your lists (LibraryContext) are then the next
   * account's, and anything it made would land there.
   */
  stillYou: () => boolean;
  getSend: (code: string) => Promise<Send | null>;
  /** How many collections are held back for lack of room, for the Lists tab. */
  setWaiting: (count: number) => void;
  settleMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const SETTLE_MS = 10_000;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Who a collection is with, when it's named for you: a pick's name is whatever its picker wrote, so one the word filter refuses for a name is "Someone". */
const SOMEONE = "Someone";
const pickerName = async (name: string) => ((await isAllowed(name, "name")) ? name : SOMEONE);

/**
 * Makes the collections that are missing, one at a time. It stops, writing
 * and saying nothing more, as soon as someone else is signed in (or no one):
 * checked before each step that reads your lists or writes to them.
 */
export async function makeMissingCollections(pass: CollectorPass): Promise<void> {
  const { picks, stillYou, settleMs = SETTLE_MS, sleep = pause } = pass;
  const missing = () => {
    const lib = pass.library();
    const dismissed = pass.dismissed();
    const failed = pass.failed();
    return picks.filter((p) => {
      // The collection's source and id: the pick's token.
      const source = p.token;
      return (
        isPickToken(source) &&
        p.kept.length > 0 &&
        !pass.isBlocked(p.uid) &&
        !failed.has(source) &&
        !dismissed?.has(source) &&
        !lib.lists.some((l) => l.id === source || l.collection?.source === source)
      );
    });
  };
  if (!stillYou()) return;
  for (let todo = missing(); todo.length; todo = missing()) {
    if (pass.library().collections.length >= LIMITS.collectionsPerUser) {
      pass.setWaiting(todo.length);
      return;
    }
    const pick = todo[0];
    const source = pick.token;
    try {
      const send = await pass.getSend(pick.sendCode);
      if (!stillYou()) return;
      if (!send) {
        pass.failed().add(source);
        continue;
      }
      const name = await pickerName(pick.name);
      if (!stillYou()) return;
      const lib = pass.library();
      const kept = new Set(pick.kept);
      const films = send.films.filter((f) => kept.has(f.movieId));
      const id = await lib.createCollection({
        name: collectionName(
          send.senderName,
          name,
          lib.lists.map((l) => l.name),
        ),
        info: { with: [name], fromTitle: send.title, fromName: send.senderName, source },
        films,
      });
      if (!stillYou()) return;
      // The next collection is made from your lists as they are, with this
      // one in them: two made from the same state could drop a film's
      // membership of the first.
      if (id)
        await settled(
          id,
          films.map((f) => f.movieId),
        );
      else pass.failed().add(source);
    } catch (e) {
      if (!stillYou()) return;
      console.warn("[collections] couldn't make a collection from a finished pick", e);
      pass.failed().add(source);
    }
    if (!stillYou()) return;
  }
  pass.setWaiting(0);

  /** Waits until your lists and library show the collection `id` with these films in it (or someone else is signed in). */
  async function settled(id: string, films: number[]) {
    const until = Date.now() + settleMs;
    while (Date.now() < until) {
      if (!stillYou()) return;
      const lib = pass.library();
      if (lib.lists.some((l) => l.id === id) && collectionShown(id, films, lib.entryFor)) return;
      await sleep(50);
    }
    console.warn(`[collections] your library didn't show collection ${id} within ${settleMs / 1000} s; going on`);
  }
}
