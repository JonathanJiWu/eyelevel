/**
 * Swipe together rounds in Firestore: swipes/{code} holds a round's ten films,
 * and swipes/{code}/swipers/{uid} each person's swipes. Members and guests
 * (anonymous sign-in) take part alike. firestore.rules says who may write
 * what. A round closes a day after it starts (expiresAt), and a job every
 * night deletes closed rounds with their swipes (scripts/cleanup-rounds.js).
 */
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from "@/src/lib/firestore";
import type { DocumentSnapshot, Firestore, Unsubscribe } from "firebase/firestore";
import { errorCode } from "@/src/lib/errors";
import { assertAllowed } from "@/src/lib/moderation";
import { isRoundCode, newRoundCode, ROUND_HOURS, ROUND_SIZE, type RoundFilm, type Swiper } from "@/src/lib/swipe";

export interface Round {
  code: string;
  createdBy: string;
  /** The first name of whoever started it. */
  hostName: string;
  /** What the films were picked from: "Popular right now", "Hidden gems"… */
  pool: string;
  /** The Discover filters they came from, as a query string (empty for what's popular). */
  query: string;
  /** Films the rounds before this one showed. */
  seen: number[];
  films: RoundFilm[];
  /** Rounds started with "Ten more" count up from 1. */
  number: number;
  prev: string | null;
  /** The round of ten more that followed this one, once someone starts it. */
  next: string | null;
  expiresAt: Date;
}

/** Rounds can't be saved: the database rules that allow them aren't published yet. */
export class RoundsOffError extends Error {
  constructor() {
    super("Swiping together isn't switched on yet on this site.");
    this.name = "RoundsOffError";
  }
}

export const roundRefs = {
  round: (db: Firestore, code: string) => doc(db, "swipes", code),
  swipers: (db: Firestore, code: string) => collection(db, "swipes", code, "swipers"),
  swiper: (db: Firestore, code: string, uid: string) => doc(db, "swipes", code, "swipers", uid),
};

function toDate(value: unknown): Date | null {
  return value instanceof Timestamp ? value.toDate() : null;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A round's film as stored, checked field by field (the rules only cap sizes). */
/**
 * A film as the round's starter wrote it. The rules only tie each film to its
 * id and cap its size (see firestore.rules), so everything is checked and
 * trimmed here before it's shown.
 */
function toRoundFilm(raw: unknown): RoundFilm | null {
  if (!raw || typeof raw !== "object") return null;
  const f = raw as Record<string, unknown>;
  const id = num(f.id);
  const title = typeof f.title === "string" ? f.title.trim().slice(0, 200) : "";
  if (id === null || !title) return null;
  const poster = f.posterPath;
  return {
    id,
    title,
    posterPath: typeof poster === "string" && poster.startsWith("/") && poster.length <= 200 ? poster : null,
    year: num(f.year),
    runtime: num(f.runtime),
    voteAverage: num(f.voteAverage),
    genres: Array.isArray(f.genres)
      ? f.genres
          .filter((g): g is string => typeof g === "string" && g.length > 0)
          .slice(0, 3)
          .map((g) => g.slice(0, 40))
      : [],
    overview: typeof f.overview === "string" ? f.overview.slice(0, 300) : "",
  };
}

export function toRound(snap: DocumentSnapshot): Round | null {
  const d = snap.data();
  if (!d || !Array.isArray(d.films)) return null;
  return {
    code: snap.id,
    createdBy: String(d.createdBy ?? ""),
    hostName: String(d.hostName ?? ""),
    pool: String(d.pool ?? ""),
    query: typeof d.query === "string" ? d.query : "",
    seen: Array.isArray(d.seen) ? d.seen.filter((x): x is number => typeof x === "number") : [],
    films: d.films.map(toRoundFilm).filter((f): f is RoundFilm => f !== null),
    number: typeof d.number === "number" ? d.number : 1,
    prev: typeof d.prev === "string" ? d.prev : null,
    next: typeof d.next === "string" ? d.next : null,
    expiresAt: toDate(d.expiresAt) ?? new Date(0),
  };
}

export function toSwiper(snap: DocumentSnapshot): Swiper | null {
  const d = snap.data();
  if (!d) return null;
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is number => typeof x === "number") : []);
  return {
    id: snap.id,
    name: String(d.name ?? ""),
    color: typeof d.color === "string" ? d.color : "#888888",
    likes: ids(d.likes),
    passes: ids(d.passes),
    account: d.account === true,
  };
}

const denied = (error: unknown) => errorCode(error) === "permission-denied";

export interface NewRound {
  hostName: string;
  pool: string;
  query?: string;
  seen?: number[];
  films: RoundFilm[];
  number?: number;
  prev?: string | null;
}

/** Starts a round with a code no other round has, and returns the code. */
export async function createRound(db: Firestore, uid: string, input: NewRound, makeCode: () => string = newRoundCode): Promise<string> {
  await assertAllowed([input.hostName], "name");
  if (input.films.length !== ROUND_SIZE) throw new Error(`A round needs ${ROUND_SIZE} films.`);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = makeCode();
    if ((await getDoc(roundRefs.round(db, code))).exists()) continue;
    try {
      await setDoc(roundRefs.round(db, code), {
        createdBy: uid,
        hostName: input.hostName,
        pool: input.pool,
        query: input.query ?? "",
        seen: (input.seen ?? []).slice(-50),
        films: input.films,
        filmIds: input.films.map((f) => f.id),
        number: input.number ?? 1,
        prev: input.prev ?? null,
        createdAt: serverTimestamp(),
        expiresAt: Timestamp.fromMillis(Date.now() + ROUND_HOURS * 3600 * 1000),
      });
      return code;
    } catch (error) {
      if (denied(error)) throw new RoundsOffError();
      throw error;
    }
  }
  throw new Error("We couldn't start a round. Please try again.");
}

export async function fetchRound(db: Firestore, code: string): Promise<Round | null> {
  if (!isRoundCode(code)) return null;
  return toRound(await getDoc(roundRefs.round(db, code)));
}

export interface SwiperInput {
  name: string;
  color: string;
  account: boolean;
}

/** Joins a round, or comes back to it: your swipes so far are kept. */
export async function joinRound(db: Firestore, round: Pick<Round, "code" | "expiresAt">, uid: string, input: SwiperInput): Promise<void> {
  await assertAllowed([input.name], "name");
  const ref = roundRefs.swiper(db, round.code, uid);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, { name: input.name, color: input.color, account: input.account, updatedAt: serverTimestamp() });
      return;
    }
    await setDoc(ref, {
      name: input.name,
      color: input.color,
      account: input.account,
      likes: [],
      passes: [],
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      expiresAt: Timestamp.fromDate(round.expiresAt),
    });
  } catch (error) {
    if (denied(error)) throw new RoundsOffError();
    throw error;
  }
}

/** One swipe: right (liked) for "I'd watch it", left for "not tonight". Swiping a film again changes your answer. */
export async function recordSwipe(db: Firestore, code: string, uid: string, filmId: number, liked: boolean): Promise<void> {
  await updateDoc(
    roundRefs.swiper(db, code, uid),
    liked
      ? { likes: arrayUnion(filmId), passes: arrayRemove(filmId), updatedAt: serverTimestamp() }
      : { passes: arrayUnion(filmId), likes: arrayRemove(filmId), updatedAt: serverTimestamp() },
  );
}

/** Takes back a swipe: the film is neither liked nor passed again, so it's back on top of the deck. */
export async function undoSwipe(db: Firestore, code: string, uid: string, filmId: number): Promise<void> {
  await updateDoc(roundRefs.swiper(db, code, uid), { likes: arrayRemove(filmId), passes: arrayRemove(filmId), updatedAt: serverTimestamp() });
}

/** Takes someone out of a round (yourself, or anyone if you started it): their swipes stop counting. */
export async function removeSwiper(db: Firestore, code: string, personId: string): Promise<void> {
  await deleteDoc(roundRefs.swiper(db, code, personId));
}

/**
 * Ten more films after this round: starts the next round and points this one
 * at it, so everyone still here can follow. If someone else got there first,
 * returns their round instead (the one just made is left to expire).
 */
export async function startNextRound(db: Firestore, uid: string, current: Round, input: Omit<NewRound, "number" | "prev" | "query" | "seen">): Promise<string> {
  if (current.next) return current.next;
  const code = await createRound(db, uid, {
    ...input,
    query: current.query,
    seen: [...current.seen, ...current.films.map((f) => f.id)],
    number: current.number + 1,
    prev: current.code,
  });
  try {
    await updateDoc(roundRefs.round(db, current.code), { next: code });
    return code;
  } catch (error) {
    const latest = await fetchRound(db, current.code);
    if (latest?.next) return latest.next;
    throw error;
  }
}

export function subscribeRound(db: Firestore, code: string, onRound: (round: Round | null) => void, onError: (error: unknown) => void): Unsubscribe {
  return onSnapshot(roundRefs.round(db, code), (snap) => onRound(toRound(snap)), onError);
}

export function subscribeSwipers(db: Firestore, code: string, onSwipers: (swipers: Swiper[]) => void, onError: (error: unknown) => void): Unsubscribe {
  return onSnapshot(
    roundRefs.swipers(db, code),
    (snap) => onSwipers(snap.docs.map(toSwiper).filter((s): s is Swiper => s !== null)),
    onError,
  );
}
