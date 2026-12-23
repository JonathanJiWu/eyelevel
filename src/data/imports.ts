/**
 * Saving an import from Letterboxd or IMDb. `planImport` works out every
 * change from what's here now (pure, so the preview, the save and the tests
 * see the same thing); `saveImport` writes it in batches.
 *
 * Doing the same import again adds nothing twice: diary entries and lists
 * get ids from the export, and films keep what they already have here (a
 * rating given here isn't replaced by an imported one).
 */
import { getDocs, query, Timestamp, where, writeBatch } from "@/src/lib/firestore";
import type { Firestore, WriteBatch } from "firebase/firestore";
import { cleanDiaryInput, parseIsoDay, todayIso } from "@/src/lib/diary";
import type { FilmRef, ImportedList, ImportSource, ParsedImport } from "@/src/lib/imports";
import { sanitizeText } from "@/src/lib/validation";
import type { MatchedFilm } from "@/src/types/movies";
import { importedEntryData } from "./diary";
import { entryData, keepEntry, logActivity, newEntry, putSharedIndex, snapshotFromMovie, type LibraryState } from "./library";
import { refs } from "./refs";
import { LIMITS, type DiaryInput, type LibraryEntry, type MovieSnapshot, type Visibility, type Watchlist } from "./types";

export interface ImportOptions {
  /** Letterboxd diary entries, with their reviews. */
  logs: boolean;
  /** Ratings, likes and films marked watched. */
  films: boolean;
  /** The watchlist, into your list called "Watchlist". */
  watchlist: boolean;
  /** Other lists, each a list here. */
  lists: boolean;
  /** Who sees the imported diary entries and new lists. */
  visibility: Visibility;
}

/** What the movie database search found for each film (by `FilmRef.key`). */
export type Matches = Readonly<Record<string, MatchedFilm | null | undefined>>;

export interface PlannedList {
  id: string;
  name: string;
  kind: ImportedList["kind"];
  /** New here; otherwise the films go into a list you have. */
  created: boolean;
  /** Films going in that aren't in it yet. */
  added: number;
}

export interface PlannedLog {
  id: string;
  movie: MovieSnapshot;
  input: DiaryInput;
  /** When it was logged on the other site. */
  loggedAt: Timestamp;
}

export interface ImportPlan {
  source: ImportSource;
  lists: PlannedList[];
  /** The new lists, as they'll be stored. */
  newLists: Watchlist[];
  /** Lists left out because you'd have more than allowed. */
  listsLeftOut: string[];
  /** Library entries that are new or change. */
  entries: LibraryEntry[];
  /** New diary entries. */
  logs: PlannedLog[];
  /** Diary entries imported before. */
  alreadyLogged: number;
  /** Films the export names that weren't found in the movie database. */
  notFound: FilmRef[];
  /** How many films the import adds or changes. */
  films: number;
  /** The lists and library after the import (for the friends-visible index). */
  after: LibraryState;
}

export const sourceName = (source: ImportSource) => (source === "letterboxd" ? "Letterboxd" : "IMDb");

const DAY = 24 * 60 * 60 * 1000;
const PREFIX: Record<ImportSource, string> = { letterboxd: "lb", imdb: "imdb" };

/** Short and stable (FNV-1a). */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** The id an imported list gets here, the same every time it's imported. */
export function importedListId(source: ImportSource, list: Pick<ImportedList, "kind" | "file">): string {
  if (list.kind === "watchlist") return `${PREFIX[source]}-watchlist`;
  const file = (list.file.split("/").pop() ?? list.file).toLowerCase();
  return `${PREFIX[source]}-list-${hash(file)}`;
}

/** Noon on a day (in local time), as epoch ms, or null. */
function noonOf(iso: string | null | undefined): number | null {
  const date = iso ? parseIsoDay(iso) : null;
  if (!date) return null;
  date.setHours(12);
  return date.getTime();
}

/** A list name nobody else has: "Favourites", then "Favourites (Letterboxd)", "Favourites (Letterboxd 2)"… */
export function uniqueListName(name: string, taken: ReadonlySet<string>, tag: string): string {
  const clean = sanitizeText(name, LIMITS.listName) || "Imported list";
  const fit = (tail: string) => `${clean.slice(0, LIMITS.listName - tail.length).trim()}${tail}`;
  if (!taken.has(clean.toLowerCase())) return clean;
  for (let n = 1; ; n++) {
    const candidate = fit(n === 1 ? ` (${tag})` : ` (${tag} ${n})`);
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** What the export says about one film here (several of its films can be one here). */
interface Facts {
  movie: MovieSnapshot;
  watched: boolean;
  watchedOn: string | null;
  rating: number | null;
  ratedOn: string | null;
  liked: boolean;
  listIds: string[];
  /** For a new library entry: puts imported lists in their order. */
  addedAt: number | null;
}

export function planImport(
  state: LibraryState,
  parsed: ParsedImport,
  matches: Matches,
  options: ImportOptions,
  importedBefore: ReadonlySet<string>,
  now = Date.now(),
): ImportPlan {
  const source = parsed.source;
  const today = todayIso(new Date(now));
  const notFound = new Map<string, FilmRef>();
  const match = (ref: FilmRef) => {
    const found = matches[ref.key];
    if (!found) notFound.set(ref.key, ref);
    return found ?? null;
  };
  const facts = new Map<number, Facts>();
  const factsFor = (found: MatchedFilm): Facts => {
    let f = facts.get(found.id);
    if (!f) {
      const movie = snapshotFromMovie(found);
      facts.set(found.id, (f = { movie, watched: false, watchedOn: null, rating: null, ratedOn: null, liked: false, listIds: [], addedAt: null }));
    }
    return f;
  };
  const latest = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : (a ?? b));

  if (options.films) {
    for (const film of parsed.films) {
      const found = match(film.film);
      if (!found) continue;
      const f = factsFor(found);
      f.watched ||= film.watched;
      f.watchedOn = latest(f.watchedOn, film.watchedOn);
      if (film.rating !== null) {
        f.rating = film.rating;
        f.ratedOn = film.ratedOn;
      }
      f.liked ||= film.liked;
    }
  }

  // The diary: a logged film was watched.
  const logs: PlannedLog[] = [];
  let alreadyLogged = 0;
  if (options.logs) {
    parsed.logs.forEach((log, index) => {
      const found = match(log.film);
      if (!found) return;
      const f = factsFor(found);
      f.watched = true;
      f.watchedOn = latest(f.watchedOn, log.watchedOn);
      if (importedBefore.has(log.id)) {
        alreadyLogged++;
        return;
      }
      const input = cleanDiaryInput({ ...log, visibility: options.visibility }, { today, visibility: options.visibility });
      // When it was logged there, but at least a day ago (the database
      // refuses times ahead of its clock), in the export's order.
      const logged = noonOf(log.loggedOn) ?? noonOf(log.watchedOn) ?? now;
      logs.push({ id: log.id, movie: f.movie, input, loggedAt: Timestamp.fromMillis(Math.min(logged, now - DAY) + index) });
    });
  }

  // Lists: one here per list there, found by its id when imported before.
  const lists: PlannedList[] = [];
  const newLists: Watchlist[] = [];
  const listsLeftOut: string[] = [];
  const taken = new Set(state.lists.map((l) => l.name.toLowerCase()));
  const stamp = Timestamp.fromMillis(now);
  for (const list of parsed.lists) {
    if (list.kind === "watchlist" ? !options.watchlist : !options.lists) continue;
    const id = importedListId(source, list);
    let target = lists.find((l) => l.id === id);
    if (!target) {
      const own =
        state.lists.find((l) => l.id === id) ??
        (list.kind === "watchlist" ? state.lists.find((l) => l.name.trim().toLowerCase() === "watchlist") : undefined);
      if (own) {
        target = { id: own.id, name: own.name, kind: list.kind, created: false, added: 0 };
      } else if (state.lists.filter((l) => !l.collection).length + newLists.length >= LIMITS.listsPerUser) {
        listsLeftOut.push(list.name);
        continue;
      } else {
        const name = list.kind === "watchlist" && !taken.has("watchlist") ? "Watchlist" : uniqueListName(list.name, taken, sourceName(source));
        taken.add(name.toLowerCase());
        newLists.push({ id, name, description: list.description, visibility: options.visibility, collection: null, createdAt: stamp, updatedAt: stamp });
        target = { id, name, kind: list.kind, created: true, added: 0 };
      }
      lists.push(target);
    }
    const listId = target.id;
    const count = list.films.length;
    list.films.forEach((entry, index) => {
      const found = match(entry.film);
      if (!found) return;
      const f = factsFor(found);
      if (!f.listIds.includes(listId)) f.listIds.push(listId);
      // Lists here show the newest additions first: a watchlist by when each
      // film went in, a ranked list with its first film on top.
      const order =
        list.kind === "watchlist" ? (noonOf(entry.addedOn) ?? now - (count - index) * 1000) + index : now - index * 1000;
      f.addedAt = Math.max(f.addedAt ?? 0, Math.min(order, now));
    });
  }

  // Library entries: what's here stays; the import adds to it.
  const byMovie = new Map(state.library.map((e) => [e.movieId, e]));
  const entries: LibraryEntry[] = [];
  const at = (iso: string | null) => Timestamp.fromMillis(Math.min(noonOf(iso) ?? now, now));
  for (const [movieId, f] of facts) {
    const current = byMovie.get(movieId);
    const base = current ?? { ...newEntry(f.movie), addedAt: Timestamp.fromMillis(f.addedAt ?? now) };
    const next: LibraryEntry = { ...base, listIds: [...base.listIds] };
    if (f.watched && !base.watched) {
      next.watched = true;
      next.watchedAt = at(f.watchedOn);
    }
    if (f.rating !== null && base.rating === null) {
      next.rating = f.rating;
      next.ratedAt = at(f.ratedOn ?? f.watchedOn);
    }
    if (f.liked && !base.liked) next.liked = true;
    for (const id of f.listIds) {
      if (next.listIds.includes(id) || next.listIds.length >= LIMITS.listIdsPerMovie) continue;
      next.listIds.push(id);
      const list = lists.find((l) => l.id === id);
      if (list) list.added++;
    }
    const changed = !current || next.watched !== base.watched || next.rating !== base.rating || next.liked !== base.liked || next.listIds.length !== base.listIds.length;
    if (changed && keepEntry(next)) entries.push(next);
  }

  const changedIds = new Set(entries.map((e) => e.movieId));
  const library = [...state.library.filter((e) => !changedIds.has(e.movieId)), ...entries];
  const films = new Set([...changedIds, ...logs.map((l) => l.movie.movieId)]).size;
  return {
    source,
    lists,
    newLists,
    listsLeftOut,
    entries,
    logs,
    alreadyLogged,
    notFound: [...notFound.values()],
    films,
    after: { ...state, lists: [...state.lists, ...newLists], library },
  };
}

/** The ids of diary entries imported from this source before. */
export async function fetchImportedLogIds(db: Firestore, uid: string, source: ImportSource): Promise<Set<string>> {
  const snap = await getDocs(query(refs.diary(db, uid), where("source", "==", source)));
  return new Set(snap.docs.map((d) => d.id));
}

const BATCH = 400;

/**
 * Writes the plan: new lists, then library entries, then diary entries, in
 * batches; last, the friends-visible index and an activity record. If it
 * stops partway, doing it again picks up where it left off.
 */
export async function saveImport(db: Firestore, uid: string, plan: ImportPlan, onProgress?: (done: number, total: number) => void): Promise<void> {
  const writes: ((batch: WriteBatch) => void)[] = [];
  for (const list of plan.newLists) {
    writes.push((b) =>
      b.set(refs.watchlist(db, uid, list.id), {
        name: list.name,
        description: list.description,
        visibility: list.visibility,
        createdAt: list.createdAt,
        updatedAt: list.updatedAt,
      }),
    );
  }
  for (const entry of plan.entries) writes.push((b) => b.set(refs.libraryEntry(db, uid, entry.movieId), entryData(entry)));
  for (const log of plan.logs) {
    writes.push((b) => b.set(refs.diaryEntry(db, uid, log.id), importedEntryData(log.movie, log.input, plan.source, log.loggedAt)));
  }
  const total = writes.length + 1;
  let done = 0;
  onProgress?.(done, total);
  for (let i = 0; i < writes.length; i += BATCH) {
    const batch = writeBatch(db);
    const chunk = writes.slice(i, i + BATCH);
    for (const write of chunk) write(batch);
    await batch.commit();
    done += chunk.length;
    onProgress?.(done, total);
  }
  const batch = writeBatch(db);
  const now = Timestamp.now();
  // Lists of yours that got films are updated now, in the index too.
  const grown = new Set(plan.lists.filter((l) => !l.created && l.added > 0).map((l) => l.id));
  for (const id of grown) batch.update(refs.watchlist(db, uid, id), { updatedAt: now });
  putSharedIndex(batch, db, uid, { ...plan.after, lists: plan.after.lists.map((l) => (grown.has(l.id) ? { ...l, updatedAt: now } : l)) });
  if (plan.films > 0) logActivity(batch, db, uid, "imported", { title: sourceName(plan.source), count: plan.films });
  await batch.commit();
  onProgress?.(total, total);
}
