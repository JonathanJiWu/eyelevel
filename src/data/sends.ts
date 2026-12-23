/**
 * Send a list in Firestore: sends/{code} holds a list's films as they were
 * when it was sent, and sends/{code}/pickers/{uid} each person's decisions on
 * them. sends/{code}/removed/{uid} marks someone the sender removed.
 * firestore.rules says who may read and write what. A send is open to new
 * people for 30 days and a person has 30 days from starting to finish; a
 * finished pick is kept for 90 days (the nightly clean-up deletes what has
 * expired).
 */
import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "@/src/lib/firestore";
import type { DocumentSnapshot, Firestore, Unsubscribe } from "firebase/firestore";
import { refs } from "./refs";
import { errorCode } from "@/src/lib/errors";
import { assertAllowed } from "@/src/lib/moderation";
import { newSendCode } from "@/src/lib/swipe";
import { KEEP_FINISHED_DAYS, newPickToken, PICK_DAYS, SEND_OPEN_DAYS, stillOpen } from "@/src/lib/sends";
import { sanitizeText } from "@/src/lib/validation";
import { LIMITS, type MovieSnapshot, type Send, type SendPick } from "./types";

/** Sends can't be saved: the database rules that allow them aren't published yet. */
export class SendsOffError extends Error {
  constructor() {
    super("Sending lists is coming soon.");
    this.name = "SendsOffError";
  }
}

const denied = (error: unknown) => errorCode(error) === "permission-denied";

/** Runs a write, turning a refusal by the database rules into SendsOffError. */
async function write<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (denied(error)) throw new SendsOffError();
    throw error;
  }
}

export const sendRefs = {
  sends: (db: Firestore) => collection(db, "sends"),
  send: (db: Firestore, code: string) => doc(db, "sends", code),
  pickers: (db: Firestore, code: string) => collection(db, "sends", code, "pickers"),
  picker: (db: Firestore, code: string, uid: string) => doc(db, "sends", code, "pickers", uid),
  removedPeople: (db: Firestore, code: string) => collection(db, "sends", code, "removed"),
  removed: (db: Firestore, code: string, uid: string) => doc(db, "sends", code, "removed", uid),
};

const DAY = 24 * 3600 * 1000;
const daysFromNow = (days: number) => Timestamp.fromMillis(Date.now() + days * DAY);

/** Each id once, in order. */
const unique = (ids: readonly number[]) => Array.from(new Set(ids));

const ts = (v: unknown) => (v instanceof Timestamp ? v : null);
const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is number => typeof x === "number" && Number.isInteger(x)) : []);

function toSnapshot(raw: unknown): MovieSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const f = raw as Record<string, unknown>;
  if (typeof f.movieId !== "number" || !Number.isInteger(f.movieId) || typeof f.title !== "string" || !f.title) return null;
  const text = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    movieId: f.movieId,
    title: f.title,
    posterPath: text(f.posterPath),
    releaseDate: text(f.releaseDate),
    year: typeof f.year === "number" ? f.year : null,
    genreIds: ids(f.genreIds),
    voteAverage: typeof f.voteAverage === "number" ? f.voteAverage : 0,
    originalLanguage: text(f.originalLanguage),
  };
}

/** A send as stored, each film checked (the rules only count them). */
export function toSend(snap: DocumentSnapshot): Send | null {
  const d = snap.data();
  if (!d || !Array.isArray(d.films)) return null;
  const films = d.films.map(toSnapshot).filter((f): f is MovieSnapshot => f !== null);
  const expiresAt = ts(d.expiresAt);
  if (!expiresAt) return null;
  const from = (d.from ?? {}) as Record<string, unknown>;
  return {
    code: snap.id,
    createdBy: String(d.createdBy ?? ""),
    senderName: String(d.senderName ?? ""),
    title: String(d.title ?? ""),
    note: typeof d.note === "string" ? d.note : "",
    films,
    filmIds: films.map((f) => f.movieId),
    filmCount: films.length,
    from: { kind: from.kind === "collection" ? "collection" : "list", listId: String(from.listId ?? "") },
    createdAt: ts(d.createdAt),
    expiresAt,
    stoppedAt: ts(d.stoppedAt),
    pickerCount: typeof d.pickerCount === "number" ? d.pickerCount : 0,
  };
}

export function toSendPick(snap: DocumentSnapshot): SendPick | null {
  const d = snap.data();
  if (!d) return null;
  return {
    uid: snap.id,
    sendCode: String(d.sendCode ?? ""),
    sendOwner: String(d.sendOwner ?? ""),
    name: String(d.name ?? ""),
    token: typeof d.token === "string" ? d.token : "",
    kept: ids(d.kept),
    skipped: ids(d.skipped),
    done: d.done === true,
    startedAt: ts(d.startedAt),
    finishedAt: ts(d.finishedAt),
    updatedAt: ts(d.updatedAt),
    expiresAt: ts(d.expiresAt),
  };
}

export interface NewSend {
  senderName: string;
  title: string;
  note: string;
  films: MovieSnapshot[];
  from: Send["from"];
}

/** Sends a list: writes its films as they are now, under a code no other send has (it tries up to five), and returns the code. */
export async function createSend(db: Firestore, uid: string, input: NewSend, makeCode: () => string = newSendCode): Promise<string> {
  const note = sanitizeText(input.note, LIMITS.sendNote);
  await assertAllowed([note], "talk");
  const seen = new Set<number>();
  const films = input.films
    .filter((f) => !seen.has(f.movieId) && seen.add(f.movieId))
    .slice(0, LIMITS.filmsPerSend)
    // Only a snapshot's own fields, whatever else the caller's films carry.
    .map((f) => ({
      movieId: f.movieId,
      title: f.title,
      posterPath: f.posterPath,
      releaseDate: f.releaseDate,
      year: f.year,
      genreIds: f.genreIds,
      voteAverage: f.voteAverage,
      originalLanguage: f.originalLanguage,
    }));
  if (!films.length) throw new Error("There are no films to send.");
  const data = {
    createdBy: uid,
    senderName: sanitizeText(input.senderName, 60),
    title: sanitizeText(input.title, LIMITS.listName),
    note,
    films,
    filmIds: films.map((f) => f.movieId),
    filmCount: films.length,
    from: { kind: input.from.kind, listId: input.from.listId },
    createdAt: serverTimestamp(),
    expiresAt: daysFromNow(SEND_OPEN_DAYS),
    stoppedAt: null,
    pickerCount: 0,
  };
  // A create on a code that's taken is refused like any create the rules
  // refuse (and a send that's not yours can't be looked at to tell which). So
  // a refusal tries another code, and only five in a row mean the rules.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const code = makeCode();
      await setDoc(sendRefs.send(db, code), data);
      return code;
    } catch (error) {
      if (!denied(error)) throw error;
    }
  }
  throw new SendsOffError();
}

/** Stop sharing: closes the link to new people. People already in can finish. */
export async function stopSend(db: Firestore, code: string): Promise<void> {
  await write(() => updateDoc(sendRefs.send(db, code), { stoppedAt: serverTimestamp() }));
}

export function subscribeSend(db: Firestore, code: string, onSend: (send: Send | null) => void, onError: (error: unknown) => void): Unsubscribe {
  return onSnapshot(sendRefs.send(db, code), (snap) => onSend(toSend(snap)), onError);
}

/** A send once, by its code: null when there's none, or it isn't readable. */
export async function getSend(db: Firestore, code: string): Promise<Send | null> {
  return toSend(await getDoc(sendRefs.send(db, code)));
}

/** The sources (picks' tokens) of the collections you deleted: they aren't made again. */
export function subscribeDismissed(db: Firestore, uid: string, onSources: (sources: Set<string>) => void, onError: (error: unknown) => void): Unsubscribe {
  return onSnapshot(refs.dismissed(db, uid), (snap) => onSources(new Set(snap.docs.map((d) => d.id))), onError);
}

/**
 * The codes of your sends of a list or collection that are still open (not
 * stopped, not past their 30 days; full ones too), as the database has them
 * now. None where the rules for sends aren't published (reading them is refused).
 */
export async function openSendsOf(db: Firestore, uid: string, listId: string, now = new Date()): Promise<string[]> {
  let mine;
  try {
    mine = await getDocs(query(sendRefs.sends(db), where("createdBy", "==", uid)));
  } catch (error) {
    if (denied(error)) return [];
    throw error;
  }
  return mine.docs
    .map(toSend)
    .filter((s): s is Send => s !== null && s.from.listId === listId && stillOpen(s, now))
    .map((s) => s.code);
}

/** The sends you made, newest first (sorted here, so no index is needed). */
export function subscribeMySends(db: Firestore, uid: string, onSends: (sends: Send[]) => void, onError: (error: unknown) => void): Unsubscribe {
  const millis = (s: Send) => (s.createdAt ? s.createdAt.toMillis() : Number.MAX_SAFE_INTEGER);
  return onSnapshot(
    query(sendRefs.sends(db), where("createdBy", "==", uid)),
    (snap) => onSends(snap.docs.map(toSend).filter((s): s is Send => s !== null).sort((a, b) => millis(b) - millis(a))),
    onError,
  );
}

/**
 * Starts going through a send: your picks, and the send's count of people, in
 * one batch. Your picks get a new token, which both copies of the collection
 * made from them are known by (never the send's code).
 */
export async function startPick(db: Firestore, send: Send, uid: string, name: string): Promise<void> {
  const clean = sanitizeText(name, 60);
  if (!clean) throw new Error("Give your name first.");
  await assertAllowed([clean], "talk");
  const batch = writeBatch(db);
  batch.set(sendRefs.picker(db, send.code, uid), {
    uid,
    sendCode: send.code,
    sendOwner: send.createdBy,
    name: clean,
    token: newPickToken(),
    kept: [],
    skipped: [],
    done: false,
    startedAt: serverTimestamp(),
    finishedAt: null,
    updatedAt: serverTimestamp(),
    expiresAt: daysFromNow(PICK_DAYS),
  });
  batch.update(sendRefs.send(db, send.code), { pickerCount: increment(1) });
  await write(() => batch.commit());
}

/** Keeps what you've decided so far (each film once). */
export async function savePick(db: Firestore, code: string, uid: string, kept: number[], skipped: number[]): Promise<void> {
  await write(() => updateDoc(sendRefs.picker(db, code, uid), { kept: unique(kept), skipped: unique(skipped), updatedAt: serverTimestamp() }));
}

/** Finishes: done now, and kept 90 days from now for the sender's collection. */
export async function finishPick(db: Firestore, code: string, uid: string, kept: number[], skipped: number[]): Promise<void> {
  await write(() =>
    updateDoc(sendRefs.picker(db, code, uid), {
      kept: unique(kept),
      skipped: unique(skipped),
      done: true,
      finishedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      expiresAt: daysFromNow(KEEP_FINISHED_DAYS),
    }),
  );
}

export function subscribePick(db: Firestore, code: string, uid: string, onPick: (pick: SendPick | null) => void, onError: (error: unknown) => void): Unsubscribe {
  return onSnapshot(sendRefs.picker(db, code, uid), (snap) => onPick(toSendPick(snap)), onError);
}

/** The sender's view of who's going through a send (asks for its own picks, as the rules need). */
export function subscribeSendPicks(
  db: Firestore,
  code: string,
  senderUid: string,
  onPicks: (picks: SendPick[]) => void,
  onError: (error: unknown) => void,
): Unsubscribe {
  return onSnapshot(
    query(sendRefs.pickers(db, code), where("sendOwner", "==", senderUid)),
    (snap) => onPicks(snap.docs.map(toSendPick).filter((p): p is SendPick => p !== null)),
    onError,
  );
}

/** Finished picks on all your sends: each one is a collection for you. */
export function subscribeFinishedPicksForMe(db: Firestore, uid: string, onPicks: (picks: SendPick[]) => void, onError: (error: unknown) => void): Unsubscribe {
  return onSnapshot(
    query(collectionGroup(db, "pickers"), where("sendOwner", "==", uid), where("done", "==", true)),
    (snap) => onPicks(snap.docs.map(toSendPick).filter((p): p is SendPick => p !== null)),
    onError,
  );
}

/**
 * The sender takes someone out: they can't start again or carry on, and their
 * picks are deleted. One batch. If the picks are already gone (the person left,
 * or it was done before), only the removal is written.
 */
export async function removePick(db: Firestore, code: string, senderUid: string, pickerUid: string): Promise<void> {
  const already = await write(() => getDocs(query(sendRefs.removedPeople(db, code), where("sendOwner", "==", senderUid))));
  if (already.docs.some((d) => d.id === pickerUid)) return;
  const removal = { sendOwner: senderUid, removedAt: serverTimestamp() };
  const both = writeBatch(db);
  both.set(sendRefs.removed(db, code, pickerUid), removal);
  both.delete(sendRefs.picker(db, code, pickerUid));
  try {
    await both.commit();
    return;
  } catch (error) {
    // Deleting picks that aren't there is refused.
    if (!denied(error)) throw error;
  }
  await write(() => setDoc(sendRefs.removed(db, code, pickerUid), removal));
}
