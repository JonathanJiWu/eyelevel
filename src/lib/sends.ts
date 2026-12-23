/**
 * Send a list: someone sends a list or collection by link, and whoever opens
 * it goes through its films, keeping or skipping each. Pure logic: the
 * Firestore reads and writes are in src/data/sends.ts.
 */
import { DEFAULT_GENRES } from "@/src/context/ReferenceDataContext";
import { LIMITS, type CollectionInfo, type LibraryEntry, type MovieSnapshot, type Send, type SendPick } from "@/src/data/types";
import { siteUrl } from "./api";
import { siteOrigin } from "./invite";
import { randomUnit, type RoundFilm } from "./swipe";
import { cutText } from "./validation";

/** A send is open to new people this long. */
export const SEND_OPEN_DAYS = 30;
/** Someone has this long from starting to finish. */
export const PICK_DAYS = 30;
/** A finished pick is kept this long after it's finished. */
export const KEEP_FINISHED_DAYS = 90;

const millis = (t: { toMillis(): number } | null | undefined) => (t ? t.toMillis() : 0);

/**
 * The films a list sends: the newest 200 by when they were added (films with
 * no date last), as snapshots only (no list ids or anything else from the
 * library). `total` is how many the list has.
 */
export function sendFilms(entries: readonly LibraryEntry[]): { films: MovieSnapshot[]; total: number } {
  const films = [...entries]
    .sort((a, b) => millis(b.addedAt) - millis(a.addedAt))
    .slice(0, LIMITS.filmsPerSend)
    .map((e) => ({
      movieId: e.movieId,
      title: e.title,
      posterPath: e.posterPath,
      releaseDate: e.releaseDate,
      year: e.year,
      genreIds: e.genreIds,
      voteAverage: e.voteAverage,
      originalLanguage: e.originalLanguage,
    }));
  return { films, total: entries.length };
}

/** What the Send sheet says about a list too long to send whole. */
export function sendSizeNote(total: number): string | null {
  return total > LIMITS.filmsPerSend ? `This sends the newest ${LIMITS.filmsPerSend} of its ${total} films.` : null;
}

/** Whether new people can start it: stopped by its sender, past its 30 days, full, or open. */
export function sendState(send: Send, now: Date): "open" | "stopped" | "expired" | "full" {
  if (send.stoppedAt) return "stopped";
  if (now.getTime() >= send.expiresAt.toMillis()) return "expired";
  if (send.pickerCount >= LIMITS.pickersPerSend) return "full";
  return "open";
}

/** Not stopped and not past its 30 days (full or not): what deleting the list it was sent from stops. */
export function stillOpen(send: Send, now: Date): boolean {
  const state = sendState(send, now);
  return state === "open" || state === "full";
}

/**
 * A collection's name: "<sender> & <picker>", with " 2", " 3"… when the sender
 * has one by that name already (case aside). At most 60 characters: long names
 * are shortened to fit, the number included.
 */
export function collectionName(senderName: string, pickerName: string, taken: readonly string[]): string {
  const max = LIMITS.listName;
  const used = new Set(taken.map((t) => t.toLowerCase()));
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? "" : ` ${n}`;
    const room = max - suffix.length - 3;
    let a = senderName.trim();
    let b = pickerName.trim();
    if (a.length + b.length > room) {
      const half = Math.floor(room / 2);
      if (a.length <= half) b = cutText(b, room - a.length);
      else if (b.length <= room - half) a = cutText(a, room - b.length);
      else {
        a = cutText(a, half);
        b = cutText(b, room - half);
      }
    }
    const name = `${a.trim()} & ${b.trim()}${suffix}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/** What a collection says of where it's from: "with Sam · from Alex's Noir". */
export const collectionLine = (info: CollectionInfo) => `with ${info.with.join(", ")} · from ${info.fromName}'s ${info.fromTitle}`;

/**
 * Whether your library shows collection `id` with these films in it: each film
 * has an entry that lists it (or is in as many lists as a film can be, so the
 * film was left out). A film with no entry yet means the library hasn't caught
 * up with the write, so it isn't settled.
 */
export function collectionShown(id: string, filmIds: readonly number[], entryFor: (movieId: number) => Pick<LibraryEntry, "listIds"> | undefined): boolean {
  return filmIds.every((movieId) => {
    const entry = entryFor(movieId);
    return !!entry && (entry.listIds.includes(id) || entry.listIds.length >= LIMITS.listIdsPerMovie);
  });
}

const TOKEN_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const TOKEN_LENGTH = 20;
const TOKEN_RE = new RegExp(`^[A-Za-z0-9]{${TOKEN_LENGTH}}$`);

/**
 * A pick's token: 20 random letters and digits, written on the pick when
 * someone starts. Both copies of the collection made from the pick are known
 * by it (it's their id and their `source`), so making one twice is a no-op,
 * and a collection, shown to friends or sent on, says nothing of the send it
 * came from (its code would open it).
 */
export function newPickToken(random: () => number = randomUnit): string {
  let token = "";
  for (let i = 0; i < TOKEN_LENGTH; i++) token += TOKEN_ALPHABET[Math.floor(random() * TOKEN_ALPHABET.length)];
  return token;
}

export function isPickToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_RE.test(value);
}

/**
 * How far someone is through a send: films decided (kept or skipped), and the
 * first film they haven't decided (past the end when they have). Opening the
 * link again, or on another device, carries on from there.
 */
export function pickProgress(send: Send, pick: SendPick | null): { decided: number; total: number; nextIndex: number } {
  const decided = new Set([...(pick?.kept ?? []), ...(pick?.skipped ?? [])]);
  const index = send.filmIds.findIndex((id) => !decided.has(id));
  return {
    decided: send.filmIds.filter((id) => decided.has(id)).length,
    total: send.filmIds.length,
    nextIndex: index === -1 ? send.filmIds.length : index,
  };
}

const DEFAULT_GENRE_NAMES = new Map(DEFAULT_GENRES.map((g) => [g.id, g.name]));

/**
 * A send's film as a swipe card shows it. Genre names come from the app's
 * TMDB genre list (the reference data Discover's cards use); pass its
 * `genreName` to use the list fetched from the server. A snapshot has no
 * runtime or overview.
 */
export function toRoundFilm(film: MovieSnapshot, genreName: (id: number) => string | undefined = (id) => DEFAULT_GENRE_NAMES.get(id)): RoundFilm {
  return {
    id: film.movieId,
    title: film.title,
    posterPath: film.posterPath,
    year: film.year,
    runtime: null,
    voteAverage: film.voteAverage || null,
    genres: film.genreIds
      .map(genreName)
      .filter((name): name is string => !!name)
      .slice(0, 3),
    overview: "",
  };
}

/** The link to a send. */
export const pickUrl = (code: string) => siteUrl(`/pick/${code}`);

/**
 * The link to share: pickUrl with the site's address in front where it has
 * none (on the web it's relative to the page, which isn't a link to send).
 */
export function pickLink(code: string): string {
  const url = pickUrl(code);
  return url.startsWith("/") ? `${(siteOrigin() ?? "https://eyelevel-pi.vercel.app").replace(/\/+$/, "")}${url}` : url;
}
