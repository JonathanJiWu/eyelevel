/**
 * A list sent by link, from the side of whoever opens it (/pick/<code>): the
 * send and your picks on it, kept live; deciding on its films, saved as you
 * go; and finishing, which makes your collection of the films you kept.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/src/context/AuthContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { finishPick, savePick, SendsOffError, subscribePick, subscribeSend } from "@/src/data/sends";
import { LIMITS, type Send, type SendPick } from "@/src/data/types";
import { errorCode, friendlyError } from "@/src/lib/errors";
import { canUseFirebase, getFirebase, withFirebase } from "@/src/lib/firebase";
import { collectionName, pickProgress, sendState } from "@/src/lib/sends";
import { useNow } from "./useNow";

export type PickStatus = "loading" | "ready" | "missing" | "error";

/** What to say when something to do with a send fails (a refusal by the database rules means they aren't published yet). */
export function sendError(error: unknown, fallback: string): string {
  return error instanceof SendsOffError ? "Sending lists is coming soon" : friendlyError(error, fallback);
}

const OPEN_FAILED = "We couldn't open this link.";

type SendRead = { status: "loading" | "missing" } | { status: "ready"; send: Send } | { status: "error"; error: string };
type PickRead = { uid: string; pick: SendPick | null; error?: string };

/**
 * A send by its code, and (signed in) your picks on it. `status` is "missing"
 * for a code with no send, or one the rules won't show you: stopped or
 * expired before you started, across a block, or after its sender removed
 * you. `closed`: it's there, but closed to you all the same.
 */
export function usePick(code: string) {
  const { user, initializing } = useAuth();
  const uid = user?.uid ?? null;
  const now = useNow();
  const [sendRead, setSendRead] = useState<SendRead>({ status: "loading" });
  const [pickRead, setPickRead] = useState<PickRead | null>(null);
  // Reads of the send: one more reads it afresh. The rules are asked once per
  // read, not again while it's open (a block or a removal since doesn't end it).
  const [reads, setReads] = useState(0);
  const lastRead = useRef(0);
  // Those waiting to hear whether the rules still let you read it, with the read that will tell them.
  const waiting = useRef<{ read: number; answer: (readable: boolean) => void }[]>([]);
  // Whose read of which link is shown: reading the same one again keeps it on screen meanwhile.
  const shownFor = useRef<string | null>(null);

  /** Reads the send afresh; resolves whether you may still read it (if not, it's "missing" now). */
  const recheck = useCallback(() => {
    const read = ++lastRead.current;
    setReads(read);
    return new Promise<boolean>((answer) => waiting.current.push({ read, answer }));
  }, []);

  // Wait for the sign-in to be restored: what you may read depends on who you are.
  useEffect(() => {
    if (initializing) return;
    const key = `${code} ${uid}`;
    if (shownFor.current !== key) setSendRead({ status: "loading" });
    shownFor.current = key;
    const answer = (readable: boolean) => {
      const due = waiting.current.filter((w) => w.read <= reads);
      waiting.current = waiting.current.filter((w) => w.read > reads);
      due.forEach((w) => w.answer(readable));
    };
    if (!code) {
      setSendRead({ status: "missing" });
      answer(false);
      return;
    }
    if (!canUseFirebase()) {
      setSendRead({ status: "error", error: "Sent lists need the app's database, which isn't set up here." });
      answer(true);
      return;
    }
    const failed = (e: unknown) => {
      setSendRead({ status: "error", error: friendlyError(e, OPEN_FAILED) });
      answer(true);
    };
    return withFirebase(
      ({ db }) =>
        subscribeSend(
          db,
          code,
          (send) => {
            setSendRead(send ? { status: "ready", send } : { status: "missing" });
            answer(send !== null);
          },
          (e) => {
            // The rules refuse a send that's stopped, expired, unknown or blocked alike.
            if (errorCode(e) !== "permission-denied") return failed(e);
            setSendRead({ status: "missing" });
            answer(false);
          },
        ),
      failed,
    );
  }, [code, uid, initializing, reads]);

  useEffect(() => {
    setPickRead(null);
    if (initializing || !uid || !code || !canUseFirebase()) return;
    const failed = (e: unknown) => setPickRead({ uid, pick: null, error: friendlyError(e, OPEN_FAILED) });
    // Picks that go while you're here mean the sender removed you, and the
    // rules may now refuse you the send: read it again (loading meanwhile).
    let had = false;
    return withFirebase(
      ({ db }) =>
        subscribePick(
          db,
          code,
          uid,
          (pick) => {
            if (had && !pick) {
              setSendRead({ status: "loading" });
              void recheck();
            }
            had = pick !== null;
            setPickRead({ uid, pick });
          },
          failed,
        ),
      failed,
    );
  }, [code, uid, initializing, recheck]);

  const send = sendRead.status === "ready" ? sendRead.send : null;
  const pickLoaded = pickRead !== null && pickRead.uid === uid;
  const pick = pickLoaded ? pickRead.pick : null;
  let status: PickStatus = "ready";
  let error: string | null = null;
  if (initializing || sendRead.status === "loading" || (sendRead.status === "ready" && uid && !pickLoaded)) status = "loading";
  else if (sendRead.status === "missing") status = "missing";
  else if (sendRead.status === "error" || pickRead?.error) {
    status = "error";
    error = sendRead.status === "error" ? sendRead.error : (pickRead?.error ?? null);
  }

  const state = send ? sendState(send, new Date(now)) : null;
  const isSender = !!uid && send?.createdBy === uid;
  // Closed to you: you hadn't started when it stopped, expired or filled up,
  // or your own 30 days to finish ran out. Its sender always gets in.
  const closed = !!send && !isSender && (pick ? !pick.done && !!pick.expiresAt && pick.expiresAt.toMillis() <= now : state !== "open");
  return { send, pick, state, status, error, isSender, closed, recheck };
}

type Toast = ReturnType<typeof useFeedback>["toast"];

/**
 * Says that saving to the send failed. When the rules refused it, the send is
 * read again first: if it's closed to you now (a block either way, or the
 * sender removed you), the page says the link isn't available instead.
 */
async function sayFailed(error: unknown, fallback: string, recheck: () => Promise<boolean>, toast: Toast) {
  if (error instanceof SendsOffError && !(await recheck())) return;
  toast(sendError(error, fallback), { type: "error" });
}

/** Each decided film's choice: true kept, false skipped. */
type Decisions = Record<number, boolean>;
type Pending = Readonly<Record<number, boolean | null>>;

/** The decisions in your picks (a film in both counts as kept), with those on their way on top (null: taken back). */
function decisionsOf(pick: SendPick | null, pending: Pending): Decisions {
  const decided: Decisions = {};
  for (const id of pick?.skipped ?? []) decided[id] = false;
  for (const id of pick?.kept ?? []) decided[id] = true;
  for (const [key, keep] of Object.entries(pending)) {
    if (keep === null) delete decided[Number(key)];
    else decided[Number(key)] = keep;
  }
  return decided;
}

/** The send's films you've kept and skipped, in its order, each once. */
function split(send: Send, decided: Decisions) {
  return { kept: send.filmIds.filter((id) => decided[id] === true), skipped: send.filmIds.filter((id) => decided[id] === false) };
}

/**
 * Going through a send you've started: your decisions, each saved as it's
 * made (and shown at once, before the database has it), and Undo, which takes
 * back this visit's decisions, last first. Finishing closes them (`close`):
 * from then on they're final, and a card still flying off changes nothing.
 */
export function usePickDecisions(send: Send, pick: SendPick, uid: string, recheck: () => Promise<boolean>) {
  const { toast } = useFeedback();
  // Decisions on their way to the database, so the next card shows at once.
  const [pending, setPendingState] = useState<Pending>({});
  const pendingRef = useRef(pending);
  const setPending = useCallback((next: Pending) => {
    pendingRef.current = next;
    setPendingState(next);
  }, []);
  // Decisions made in quick succession each save all of them, those before included.
  const pickRef = useRef(pick);
  useLayoutEffect(() => {
    pickRef.current = pick;
  });
  // The films decided on this visit, last last.
  const history = useRef<number[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const remember = useCallback((next: number[]) => {
    history.current = next;
    setCanUndo(next.length > 0);
  }, []);
  const closed = useRef(false);

  const decided = useMemo(() => decisionsOf(pick, pending), [pick, pending]);
  const { kept, skipped } = useMemo(() => split(send, decided), [send, decided]);
  const progress = pickProgress(send, { ...pick, kept, skipped });

  // Forget decisions on their way once your saved picks have them.
  useEffect(() => {
    const saved = decisionsOf(pick, {});
    const current = pendingRef.current;
    const left = Object.entries(current).filter(([key, keep]) => (keep === null ? Number(key) in saved : saved[Number(key)] !== keep));
    if (left.length !== Object.keys(current).length) setPending(Object.fromEntries(left));
  }, [pick, setPending]);

  /** Keeps or skips a film, or takes back its decision (null), and saves them all. */
  const decide = useCallback(
    (filmId: number, keep: boolean | null) => {
      if (closed.current) return;
      const next = { ...pendingRef.current, [filmId]: keep };
      setPending(next);
      const all = split(send, decisionsOf(pickRef.current, next));
      savePick(getFirebase().db, send.code, uid, all.kept, all.skipped).catch((e: unknown) => {
        // Back to what's saved, and say so.
        const { [filmId]: _failed, ...rest } = pendingRef.current;
        setPending(rest);
        void sayFailed(e, "That didn't save. Try again.", recheck, toast);
      });
    },
    [send, uid, setPending, recheck, toast],
  );

  /** Keeps (true) or skips (false) a film. */
  const choose = useCallback(
    (filmId: number, keep: boolean) => {
      if (closed.current || decisionsOf(pickRef.current, pendingRef.current)[filmId] === keep) return;
      remember([...history.current.filter((id) => id !== filmId), filmId]);
      decide(filmId, keep);
    },
    [decide, remember],
  );

  /** Takes back the last decision made here. Says whether its film is then the first undecided one: back on top of the cards. */
  const undo = useCallback(() => {
    const last = history.current[history.current.length - 1];
    if (closed.current || last === undefined) return false;
    remember(history.current.slice(0, -1));
    const before = decisionsOf(pickRef.current, pendingRef.current);
    decide(last, null);
    return send.filmIds.find((id) => id === last || before[id] === undefined) === last;
  }, [decide, remember, send]);

  /** Makes the decisions final, for finishing, and gives them as they are now. */
  const close = useCallback(() => {
    closed.current = true;
    return split(send, decisionsOf(pickRef.current, pendingRef.current));
  }, [send]);
  /** After a finish that didn't go through: decisions can be made again. */
  const reopen = useCallback(() => {
    closed.current = false;
  }, []);

  return { decided, progress, choose, undo, canUndo, close, reopen };
}

/**
 * Finishing a send: your picks are done for good, then the films you kept
 * become your collection, "<sender> & <you>" (none when you kept none), known
 * by your picks' token. Kept above the cards and the done page, as finishing
 * swaps one for the other before the collection is made.
 */
export function useFinishPick(send: Send | null, token: string | null, uid: string | null, recheck: () => Promise<boolean>) {
  const { profile } = useAuth();
  const library = useLibrary();
  const { toast } = useFeedback();
  const latest = useRef({ library, profile });
  useLayoutEffect(() => {
    latest.current = { library, profile };
  });
  const [busy, setBusy] = useState(false);
  // The name of the collection made here, until your lists have it.
  const [made, setMade] = useState<string | null>(null);
  // Why the collection couldn't be made.
  const [error, setError] = useState<string | null>(null);
  const finishing = useRef(false);
  // Finishing on its own happens once on this page. A finish the database
  // refuses shows the cards again as its "done" is taken back, and those would
  // finish again, and again; Finish is how to try again.
  const triedOnItsOwn = useRef(false);

  /**
   * Makes your collection of these films (once: a collection is made from
   * each pick only once). After finishing, and again from the done page if
   * that failed, or the page closed before it was made.
   */
  const make = useCallback(
    async (kept: readonly number[]) => {
      if (!send || !uid || !token) return;
      const { library: lists, profile: me } = latest.current;
      const name = collectionName(send.senderName, me?.displayName ?? "", lists.lists.map((l) => l.name));
      setBusy(true);
      setError(null);
      try {
        const id = await lists.createCollection({
          name,
          info: { with: [send.senderName], fromTitle: send.title, fromName: send.senderName, source: token },
          films: send.films.filter((f) => kept.includes(f.movieId)),
        });
        // (Null: it was made already, and your lists show it.)
        if (id) setMade(name);
      } catch (e) {
        // With as many collections as anyone can have, it waits for room.
        const full = latest.current.library.collections.length >= LIMITS.collectionsPerUser;
        setError(full ? "Remove a collection to add this one" : friendlyError(e, "We couldn't make your collection."));
      } finally {
        setBusy(false);
      }
    },
    [send, token, uid],
  );

  /**
   * Finishes with these decisions, once at a time (`onItsOwn`: because every
   * film is decided, once per page). Resolves false if the picks weren't
   * finished (Finish can try again), true otherwise.
   */
  const finish = useCallback(
    async (kept: number[], skipped: number[], onItsOwn = false) => {
      if (!send || !uid) return false;
      if (finishing.current) return true;
      if (onItsOwn) {
        if (triedOnItsOwn.current) return false;
        triedOnItsOwn.current = true;
      }
      finishing.current = true;
      setBusy(true);
      try {
        await finishPick(getFirebase().db, send.code, uid, kept, skipped);
      } catch (e) {
        finishing.current = false;
        setBusy(false);
        void sayFailed(e, "We couldn't finish. Try again.", recheck, toast);
        return false;
      }
      if (kept.length) await make(kept);
      else setBusy(false);
      return true;
    },
    [send, uid, make, recheck, toast],
  );

  return { finish, make, busy, made, error };
}
