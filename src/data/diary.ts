/**
 * The diary in Firestore. Logging a film writes, in one batch: the diary
 * entry, the film's library entry (watched, and the rating and heart from the
 * log), an activity record and the friends-visible index. Friends can read
 * entries marked "friends", like them and comment on them; the rules check
 * that a like only adds or removes the liker's own name.
 */
import {
  addDoc,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  FieldPath,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "@/src/lib/firestore";
import type { DocumentSnapshot, Firestore, FirestoreError, QueryConstraint, Unsubscribe } from "firebase/firestore";
import { cleanDiaryInput } from "@/src/lib/diary";
import { assertAllowed } from "@/src/lib/moderation";
import { sanitizeMultiline } from "@/src/lib/validation";
import { LibraryError, logActivity, newEntry, putEntry, putSharedIndex, replaceEntry, type LibraryState } from "./library";
import { refs, toComment, toDiaryEntry } from "./refs";
import {
  DIARY_LIMITS,
  type DiaryComment,
  type DiaryEntry,
  type DiaryInput,
  type DiarySource,
  type LibraryEntry,
  type MovieSnapshot,
} from "./types";

/** The fields a diary entry stores about its film. */
export const filmFields = (movie: Pick<MovieSnapshot, "movieId" | "title" | "posterPath" | "year">) => ({
  movieId: movie.movieId,
  title: movie.title,
  posterPath: movie.posterPath,
  year: movie.year,
});

/** The film's library entry after a log: watched, with the log's rating and heart. */
export function entryAfterLog(current: LibraryEntry | undefined, movie: MovieSnapshot, input: Pick<DiaryInput, "rating" | "liked">, now = Timestamp.now()): LibraryEntry {
  const base = current ?? newEntry(movie);
  return {
    ...base,
    ...movie,
    listIds: base.listIds,
    watched: true,
    watchedAt: base.watched && base.watchedAt ? base.watchedAt : now,
    rating: input.rating ?? base.rating,
    ratedAt: input.rating !== null && input.rating !== base.rating ? now : base.ratedAt,
    liked: input.liked,
  };
}

/** Logs a viewing. Returns the new entry's id. */
export async function logFilm(db: Firestore, uid: string, state: LibraryState, movie: MovieSnapshot, raw: Partial<DiaryInput>): Promise<string> {
  await assertAllowed([raw.review, ...(raw.tags ?? [])], "talk");
  const input = cleanDiaryInput(raw);
  const ref = doc(refs.diary(db, uid));
  const next = entryAfterLog(state.library.find((e) => e.movieId === movie.movieId), movie, input);
  const batch = writeBatch(db);
  batch.set(ref, {
    ...filmFields(movie),
    ...input,
    source: "eyelevel",
    likes: {},
    lastLikedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  putEntry(batch, db, uid, next);
  putSharedIndex(batch, db, uid, { ...state, library: replaceEntry(state.library, next, movie.movieId) });
  logActivity(batch, db, uid, "logged", { movieId: movie.movieId, title: movie.title, rating: input.rating });
  await batch.commit();
  return ref.id;
}

/**
 * Changes a log. A new rating or heart also becomes the film's own, as when
 * logging it.
 */
export async function updateLog(db: Firestore, uid: string, state: LibraryState, entry: DiaryEntry, raw: Partial<DiaryInput>): Promise<void> {
  await assertAllowed([raw.review, ...(raw.tags ?? [])], "talk");
  // What isn't given stays as it was.
  const input = cleanDiaryInput({ ...entry, ...raw }, { visibility: entry.visibility });
  const batch = writeBatch(db);
  batch.update(refs.diaryEntry(db, uid, entry.id), { ...input, updatedAt: serverTimestamp() });
  const current = state.library.find((e) => e.movieId === entry.movieId);
  const ratingChanged = input.rating !== null && input.rating !== entry.rating;
  const likeChanged = input.liked !== entry.liked;
  if (current && (ratingChanged || likeChanged)) {
    const now = Timestamp.now();
    const next: LibraryEntry = {
      ...current,
      rating: ratingChanged ? input.rating : current.rating,
      ratedAt: ratingChanged ? now : current.ratedAt,
      liked: likeChanged ? input.liked : current.liked,
    };
    putEntry(batch, db, uid, next);
    putSharedIndex(batch, db, uid, { ...state, library: replaceEntry(state.library, next, entry.movieId) });
  }
  await batch.commit();
}

/** Deletes a log and the comments on it. The film stays watched. */
export async function deleteLog(db: Firestore, uid: string, entryId: string): Promise<void> {
  const comments = await getDocs(refs.comments(db, uid, entryId));
  for (let i = 0; i < comments.docs.length; i += 400) {
    const batch = writeBatch(db);
    for (const c of comments.docs.slice(i, i + 400)) batch.delete(c.ref);
    await batch.commit();
  }
  await deleteDoc(refs.diaryEntry(db, uid, entryId));
}

// ---------------------------------------------------------------------------
// Friends: likes and comments
// ---------------------------------------------------------------------------

/** Likes (or stops liking) a friend's diary entry. */
export async function setEntryLike(db: Firestore, owner: string, entryId: string, me: string, liked: boolean): Promise<void> {
  const ref = refs.diaryEntry(db, owner, entryId);
  if (liked) await updateDoc(ref, new FieldPath("likes", me), serverTimestamp(), "lastLikedAt", serverTimestamp());
  else await updateDoc(ref, new FieldPath("likes", me), deleteField());
}

export async function addComment(db: Firestore, owner: string, entryId: string, me: string, text: string): Promise<void> {
  await assertAllowed([text], "talk");
  const clean = sanitizeMultiline(text, DIARY_LIMITS.comment);
  if (!clean) throw new LibraryError("Write something first.");
  await addDoc(refs.comments(db, owner, entryId), { author: me, entryOwner: owner, text: clean, createdAt: serverTimestamp() });
}

export async function deleteComment(db: Firestore, owner: string, entryId: string, commentId: string): Promise<void> {
  await deleteDoc(refs.comment(db, owner, entryId, commentId));
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

type OnError = (error: FirestoreError) => void;

export function subscribeEntry(db: Firestore, owner: string, entryId: string, onChange: (entry: DiaryEntry | null) => void, onError: OnError): Unsubscribe {
  return onSnapshot(refs.diaryEntry(db, owner, entryId), (snap) => onChange(toDiaryEntry(snap, owner)), onError);
}

export function subscribeComments(db: Firestore, owner: string, entryId: string, onChange: (comments: DiaryComment[]) => void, onError: OnError): Unsubscribe {
  return onSnapshot(
    query(refs.comments(db, owner, entryId), orderBy("createdAt", "asc"), limit(200)),
    (snap) => onChange(snap.docs.map((d) => toComment(d, entryId)).filter((c): c is DiaryComment => c !== null)),
    onError,
  );
}

/**
 * A page of someone's diary, newest viewing first. Friends (`asFriend`) only
 * see the entries marked "friends"; the rules require asking for just those.
 */
export async function fetchDiaryPage(
  db: Firestore,
  owner: string,
  options: { asFriend: boolean; pageSize?: number; after?: DocumentSnapshot | null; reviewsOnly?: boolean },
): Promise<{ entries: DiaryEntry[]; last: DocumentSnapshot | null; more: boolean }> {
  const size = options.pageSize ?? 30;
  const constraints: QueryConstraint[] = [];
  if (options.asFriend) constraints.push(where("visibility", "==", "friends"));
  constraints.push(orderBy("watchedOn", "desc"));
  if (options.after) constraints.push(startAfter(options.after));
  constraints.push(limit(size));
  const snap = await getDocs(query(refs.diary(db, owner), ...constraints));
  const entries = snap.docs.map((d) => toDiaryEntry(d, owner)).filter((e): e is DiaryEntry => e !== null);
  return { entries, last: snap.docs[snap.docs.length - 1] ?? null, more: snap.docs.length === size };
}

/** How many logs someone has (friends: that they can see), optionally since a day. */
export async function countDiary(db: Firestore, owner: string, options: { asFriend: boolean; from?: string }): Promise<number> {
  const constraints: QueryConstraint[] = [];
  if (options.asFriend) constraints.push(where("visibility", "==", "friends"));
  // Ordered like the diary itself, so friends' counts use the same index
  // (visibility, watchedOn descending).
  if (options.from) constraints.push(where("watchedOn", ">=", options.from), orderBy("watchedOn", "desc"));
  const snap = await getCountFromServer(query(refs.diary(db, owner), ...constraints));
  return snap.data().count;
}

/** Someone's logs of one film (friends: only those marked "friends"). */
export async function fetchLogsForMovie(db: Firestore, owner: string, movieId: number, asFriend: boolean): Promise<DiaryEntry[]> {
  const constraints: QueryConstraint[] = [where("movieId", "==", movieId)];
  if (asFriend) constraints.push(where("visibility", "==", "friends"));
  const snap = await getDocs(query(refs.diary(db, owner), ...constraints, limit(50)));
  return snap.docs.map((d) => toDiaryEntry(d, owner)).filter((e): e is DiaryEntry => e !== null);
}

/** One's own logs of a film, live. */
export function subscribeMyLogsForMovie(db: Firestore, uid: string, movieId: number, onChange: (entries: DiaryEntry[]) => void, onError: OnError): Unsubscribe {
  return onSnapshot(
    query(refs.diary(db, uid), where("movieId", "==", movieId), limit(50)),
    (snap) => onChange(snap.docs.map((d) => toDiaryEntry(d, uid)).filter((e): e is DiaryEntry => e !== null)),
    onError,
  );
}

/** One's own most recent logs, live. */
export function subscribeRecentLogs(db: Firestore, uid: string, count: number, onChange: (entries: DiaryEntry[]) => void, onError: OnError): Unsubscribe {
  return onSnapshot(
    query(refs.diary(db, uid), orderBy("watchedOn", "desc"), limit(count)),
    (snap) => onChange(snap.docs.map((d) => toDiaryEntry(d, uid)).filter((e): e is DiaryEntry => e !== null)),
    onError,
  );
}

export async function getEntry(db: Firestore, owner: string, entryId: string): Promise<DiaryEntry | null> {
  return toDiaryEntry(await getDoc(refs.diaryEntry(db, owner, entryId)), owner);
}

/** Comments on one's own entries, newest first. */
export function subscribeIncomingComments(db: Firestore, uid: string, count: number, onChange: (comments: DiaryComment[]) => void, onError: OnError): Unsubscribe {
  return onSnapshot(
    query(collectionGroup(db, "comments"), where("entryOwner", "==", uid), orderBy("createdAt", "desc"), limit(count)),
    (snap) =>
      onChange(
        snap.docs
          .map((d) => toComment(d, d.ref.parent.parent?.id ?? ""))
          .filter((c): c is DiaryComment => c !== null && c.entryId !== "" && c.author !== uid),
      ),
    onError,
  );
}

/** One's own entries with the most recent likes, newest like first. */
export function subscribeLikedEntries(db: Firestore, uid: string, count: number, onChange: (entries: DiaryEntry[]) => void, onError: OnError): Unsubscribe {
  return onSnapshot(
    query(refs.diary(db, uid), orderBy("lastLikedAt", "desc"), limit(count)),
    (snap) =>
      onChange(
        snap.docs.map((d) => toDiaryEntry(d, uid)).filter((e): e is DiaryEntry => e !== null && Object.keys(e.likes).length > 0),
      ),
    onError,
  );
}

/** For imports: the fields of an entry that came from somewhere else. */
export function importedEntryData(movie: MovieSnapshot, input: DiaryInput, source: DiarySource, loggedAt: Timestamp) {
  return {
    ...filmFields(movie),
    ...input,
    source,
    likes: {},
    lastLikedAt: null,
    createdAt: loggedAt,
    updatedAt: serverTimestamp(),
  };
}
