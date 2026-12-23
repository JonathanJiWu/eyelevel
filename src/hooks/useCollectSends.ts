/**
 * The sender's copy of a collection. When someone finishes a list you sent,
 * your app makes your own "<you> & <them>" collection from the films they
 * kept (nobody can write into another person's lists, so each side makes its
 * own). Mounted once, for a signed-in account that's ready: it listens to the
 * finished picks on all your sends, so a collection arrives while eyelevel is
 * open and the next time it's opened.
 *
 * It's safe on several devices at once and across restarts: a collection's id
 * is its source, the pick's token (never the send's code), so making it twice
 * is a no-op.
 */
import type { Firestore } from "firebase/firestore";
import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useAuth } from "@/src/context/AuthContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useSocial } from "@/src/context/SocialContext";
import { getSend, subscribeDismissed, subscribeFinishedPicksForMe } from "@/src/data/sends";
import { LIMITS, type SendPick } from "@/src/data/types";
import { withFirebase } from "@/src/lib/firebase";
import { collectionName, collectionShown, isPickToken } from "@/src/lib/sends";

// How many collections are held back for lack of room, for the Lists tab.
let waitingCount = 0;
const listeners = new Set<() => void>();
function setWaiting(count: number) {
  if (count === waitingCount) return;
  waitingCount = count;
  listeners.forEach((l) => l());
}
const subscribeWaiting = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** How many of your collections are waiting for room (at 100, remove one to add them). */
export function useCollectionsWaiting(): number {
  return useSyncExternalStore(
    subscribeWaiting,
    () => waitingCount,
    () => 0,
  );
}

const SETTLE_MS = 10_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function useCollectSends() {
  const { user, accountReady } = useAuth();
  const library = useLibrary();
  const { isBlocked, blocksLoaded } = useSocial();
  const uid = user?.uid ?? null;
  const picks = useRef<SendPick[] | null>(null);
  const latest = useRef({ library, isBlocked, blocksLoaded });
  const running = useRef(false);
  const again = useRef(false);
  // Sources that couldn't be made (the send is gone or unreadable): not tried again until eyelevel restarts.
  const failed = useRef(new Set<string>());
  // The sources of collections you deleted (null until known): those aren't made again.
  const dismissed = useRef<Set<string> | null>(null);
  useLayoutEffect(() => {
    latest.current = { library, isBlocked, blocksLoaded };
  });

  /** Makes what's missing, one pass at a time (a pass asked for during another runs after it). Reads everything through refs. */
  const pass = useCallback(async () => {
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      do {
        again.current = false;
        await makeWhatIsMissing();
      } while (again.current);
    } finally {
      running.current = false;
    }

    /** The finished picks that need a collection, one at a time. */
    async function makeWhatIsMissing() {
      const list = picks.current;
      // Not before your lists, blocks and deleted collections are known: a collection might be there already, or wanted gone.
      if (!list || !dismissed.current || !latest.current.library.ready || !latest.current.blocksLoaded) return;
      const missing = () => {
        const { library: lib, isBlocked: blocked } = latest.current;
        return list.filter((p) => {
          // The collection's source and id: the pick's token.
          const source = p.token;
          return (
            isPickToken(source) &&
            p.kept.length > 0 &&
            !blocked(p.uid) &&
            !failed.current.has(source) &&
            !dismissed.current?.has(source) &&
            !lib.lists.some((l) => l.id === source || l.collection?.source === source)
          );
        });
      };
      for (let todo = missing(); todo.length; todo = missing()) {
        const { library: lib } = latest.current;
        if (lib.collections.length >= LIMITS.collectionsPerUser) {
          setWaiting(todo.length);
          return;
        }
        const pick = todo[0];
        const source = pick.token;
        try {
          const send = await withFirebaseOnce((db) => getSend(db, pick.sendCode));
          if (!send) {
            failed.current.add(source);
            continue;
          }
          const taken = latest.current.library.lists.map((l) => l.name);
          const kept = new Set(pick.kept);
          const films = send.films.filter((f) => kept.has(f.movieId));
          const id = await latest.current.library.createCollection({
            name: collectionName(send.senderName, pick.name, taken),
            info: {
              with: [pick.name],
              fromTitle: send.title,
              fromName: send.senderName,
              source,
            },
            films,
          });
          // The next collection is made from your lists as they are, with this
          // one in them: two made from the same state could drop a film's
          // membership of the first.
          if (id)
            await settled(
              id,
              films.map((f) => f.movieId),
            );
          else failed.current.add(source);
        } catch (e) {
          console.warn("[collections] couldn't make a collection from a finished pick", e);
          failed.current.add(source);
        }
      }
      setWaiting(0);
    }

    /** Waits until your lists and library show the collection `id` with these films in it. */
    async function settled(id: string, films: number[]) {
      const until = Date.now() + SETTLE_MS;
      while (Date.now() < until) {
        const { library: lib } = latest.current;
        if (lib.lists.some((l) => l.id === id) && collectionShown(id, films, lib.entryFor)) return;
        await sleep(50);
      }
      console.warn(`[collections] your library didn't show collection ${id} within ${SETTLE_MS / 1000} s; going on`);
    }
  }, []);

  useEffect(() => {
    picks.current = null;
    dismissed.current = null;
    failed.current = new Set();
    setWaiting(0);
    if (!uid || !accountReady) return;
    const stop = withFirebase(
      ({ db }) => {
        const stopDismissed = subscribeDismissed(
          db,
          uid,
          (sources) => {
            dismissed.current = sources;
            void pass();
          },
          // Refused until the rules that allow it are published: none deleted.
          () => {
            dismissed.current = new Set();
            void pass();
          },
        );
        const stopPicks = subscribeFinishedPicksForMe(
          db,
          uid,
          (found) => {
            picks.current = found;
            void pass();
          },
          // Refused until the rules that allow sends are published: nothing to make.
          () => {
            picks.current = [];
          },
        );
        return () => {
          stopDismissed();
          stopPicks();
        };
      },
      () => undefined,
    );
    return () => {
      stop();
      picks.current = null;
      dismissed.current = null;
      setWaiting(0);
    };
  }, [uid, accountReady, pass]);

  // A pass also runs when your lists change (room made by removing a
  // collection) or your blocks load.
  const ready = library.ready && blocksLoaded;
  useEffect(() => {
    if (ready && picks.current) void pass();
  }, [pass, ready, library.collections.length, library.lists.length, isBlocked]);
}

/** Runs a read with the database, once Firebase is there. */
function withFirebaseOnce<T>(read: (db: Firestore) => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    withFirebase(({ db }) => void read(db).then(resolve, reject), reject);
  });
}
