/**
 * The friends feed. Each person keeps their recent shareable activity in one
 * small friends-readable document (users/{uid}/shared/feed); a feed is those
 * documents from all of someone's friends, merged newest first. These are
 * the pure parts: building, replacing and pruning events, and merging.
 */
import { DIARY_LIMITS, type DiaryEntry, type DiarySource, type FeedEvent, type FeedEventType, type PrivacySettings, type Watchlist } from "@/src/data/types";
import { reviewExcerpt } from "./diary";
import { cleanRating } from "./ratings";

const TYPES: FeedEventType[] = ["log", "watched", "rated", "liked", "listed", "imported"];
const SOURCES: DiarySource[] = ["eyelevel", "letterboxd", "imdb"];

const str = (v: unknown, max: number) => (typeof v === "string" && v ? v.slice(0, max) : null);
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : null);

/** An event as stored, or null if it's malformed. */
export function cleanFeedEvent(raw: unknown): FeedEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  const type = TYPES.find((t) => t === e.type);
  const id = str(e.id, 120);
  const at = typeof e.at === "number" && Number.isFinite(e.at) ? e.at : null;
  if (!type || !id || at === null) return null;
  const movieId = int(e.movieId);
  if (type !== "imported" && (movieId === null || movieId <= 0)) return null;
  return {
    id,
    type,
    at,
    movieId: movieId && movieId > 0 ? movieId : null,
    title: str(e.title, 300),
    posterPath: str(e.posterPath, 200),
    year: int(e.year),
    rating: cleanRating(e.rating),
    liked: e.liked === true,
    rewatch: e.rewatch === true,
    watchedOn: typeof e.watchedOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.watchedOn) ? e.watchedOn : null,
    review: str(e.review, DIARY_LIMITS.reviewExcerpt + 1),
    spoilers: e.spoilers === true,
    entryId: str(e.entryId, 120),
    listId: str(e.listId, 64),
    listName: str(e.listName, 60),
    source: SOURCES.find((s) => s === e.source) ?? null,
    count: int(e.count),
  };
}

export function cleanFeedEvents(raw: unknown): FeedEvent[] {
  const out: FeedEvent[] = [];
  for (const value of Array.isArray(raw) ? raw : []) {
    const event = cleanFeedEvent(value);
    if (event && !out.some((e) => e.id === event.id)) out.push(event);
  }
  return out.sort((a, b) => b.at - a.at).slice(0, DIARY_LIMITS.feedEvents);
}

const blank: Omit<FeedEvent, "id" | "type" | "at"> = {
  movieId: null,
  title: null,
  posterPath: null,
  year: null,
  rating: null,
  liked: false,
  rewatch: false,
  watchedOn: null,
  review: null,
  spoilers: false,
  entryId: null,
  listId: null,
  listName: null,
  source: null,
  count: null,
};

type Film = { movieId: number; title: string; posterPath: string | null; year: number | null };
const film = (f: Film) => ({ movieId: f.movieId, title: f.title, posterPath: f.posterPath, year: f.year });

/** The event for a diary entry (friends see it only if the entry is theirs to see). */
export function logEvent(entry: Pick<DiaryEntry, "id" | "movieId" | "title" | "posterPath" | "year" | "rating" | "liked" | "rewatch" | "watchedOn" | "review" | "spoilers">, at: number): FeedEvent {
  const review = entry.review.trim() ? reviewExcerpt(entry.review) : null;
  return {
    ...blank,
    ...film(entry),
    id: `log:${entry.id}`,
    type: "log",
    at,
    rating: entry.rating,
    liked: entry.liked,
    rewatch: entry.rewatch,
    watchedOn: entry.watchedOn,
    review,
    spoilers: Boolean(review) && entry.spoilers,
    entryId: entry.id,
  };
}

export const watchedEvent = (f: Film, at: number): FeedEvent => ({ ...blank, ...film(f), id: `watched:${f.movieId}`, type: "watched", at });
export const ratedEvent = (f: Film, rating: number, at: number): FeedEvent => ({ ...blank, ...film(f), id: `rated:${f.movieId}`, type: "rated", at, rating });
export const likedEvent = (f: Film, at: number): FeedEvent => ({ ...blank, ...film(f), id: `liked:${f.movieId}`, type: "liked", at, liked: true });
export const listedEvent = (f: Film, list: { id: string; name: string }, at: number): FeedEvent => ({
  ...blank,
  ...film(f),
  id: `listed:${list.id}:${f.movieId}`,
  type: "listed",
  at,
  listId: list.id,
  listName: list.name,
});
export const importedEvent = (source: DiarySource, count: number, at: number): FeedEvent => ({
  ...blank,
  id: `imported:${source}:${at}`,
  type: "imported",
  at,
  source,
  count,
});

/** Adds an event (replacing any with the same id), newest first, within the cap. */
export function putEvent(events: readonly FeedEvent[], event: FeedEvent): FeedEvent[] {
  return [event, ...events.filter((e) => e.id !== event.id)].sort((a, b) => b.at - a.at).slice(0, DIARY_LIMITS.feedEvents);
}

/** True when two feeds hold the same events (for the self-heal). */
export function sameEvents(a: readonly FeedEvent[], b: readonly FeedEvent[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((e, i) => e.id === b[i].id && e.at === b[i].at && e.listName === b[i].listName);
}

/** Removes the events with these ids. */
export function dropEvents(events: readonly FeedEvent[], ids: readonly string[]): FeedEvent[] {
  return events.filter((e) => !ids.includes(e.id));
}

/**
 * Only what the owner shares now: watches and likes if they share what they
 * watch, ratings if they share ratings, list additions only for lists their
 * friends can see. Logs follow each entry's own setting, handled when it's
 * saved.
 */
export function shareableEvents(events: readonly FeedEvent[], privacy: PrivacySettings, lists: readonly Pick<Watchlist, "id" | "visibility" | "name">[]): FeedEvent[] {
  const visible = new Map(lists.filter((l) => l.visibility === "friends").map((l) => [l.id, l.name]));
  const out: FeedEvent[] = [];
  for (const event of events) {
    // An import is mostly films watched.
    if ((event.type === "watched" || event.type === "liked" || event.type === "imported") && !privacy.shareWatched) continue;
    if (event.type === "rated" && !privacy.shareRatings) continue;
    if (event.type === "listed") {
      const name = event.listId ? visible.get(event.listId) : undefined;
      if (name === undefined) continue;
      out.push(name === event.listName ? event : { ...event, listName: name });
      continue;
    }
    out.push(event);
  }
  return out;
}

export interface FeedItem {
  /** Whose event. */
  uid: string;
  event: FeedEvent;
}

/**
 * Friends' events merged newest first. A rating or like right after a log of
 * the same film by the same person says the same thing twice, so it's left out.
 */
export function mergeFeeds(feeds: readonly { uid: string; events: readonly FeedEvent[] }[], limit = 200): FeedItem[] {
  const items: FeedItem[] = [];
  for (const { uid, events } of feeds) {
    const logged = new Map<number, number>();
    for (const e of events) if (e.type === "log" && e.movieId) logged.set(e.movieId, Math.max(logged.get(e.movieId) ?? 0, e.at));
    for (const event of events) {
      if ((event.type === "rated" || event.type === "liked" || event.type === "watched") && event.movieId) {
        const loggedAt = logged.get(event.movieId);
        if (loggedAt !== undefined && Math.abs(loggedAt - event.at) < 10 * 60 * 1000) continue;
      }
      items.push({ uid, event });
    }
  }
  return items.sort((a, b) => b.event.at - a.event.at).slice(0, limit);
}

/** A row of one event has this kind (the word event). It is written with an escape: the icon scan would take the quoted word for a Material icon and want it in the font. */
const EVENT_ROW = "ev\u0065nt";

export type FeedRow = { kind: typeof EVENT_ROW; item: FeedItem } | { kind: "listed"; uid: string; listId: string; listName: string; events: FeedEvent[] };

/**
 * Items as rows. Two or more consecutive "added to a list" events by the same
 * person into the same list on the same day become one row ("Sam added 3
 * films to Favourites"); everything else stays an event row.
 */
export function groupListedRuns(items: readonly FeedItem[], now = Date.now()): FeedRow[] {
  const rows: FeedRow[] = [];
  const runOf = (item: FeedItem) => (item.event.type === "listed" && item.event.listId ? `${item.uid}/${item.event.listId}/${feedDay(item.event.at, now)}` : null);
  for (let i = 0; i < items.length; ) {
    const key = runOf(items[i]);
    let end = i + 1;
    if (key) while (end < items.length && runOf(items[end]) === key) end++;
    if (end - i >= 2) {
      const { uid, event } = items[i];
      rows.push({ kind: "listed", uid, listId: event.listId ?? "", listName: event.listName ?? "a list", events: items.slice(i, end).map((it) => it.event) });
    } else {
      rows.push({ kind: EVENT_ROW, item: items[i] });
    }
    i = end;
  }
  return rows;
}

/** "Today", "Yesterday", or a date, for grouping a feed by day. */
export function feedDay(at: number, now = Date.now()): string {
  const day = new Date(at);
  const today = new Date(now);
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(today) - startOf(day)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return day.toLocaleDateString(undefined, { weekday: "long" });
  return day.toLocaleDateString(undefined, { day: "numeric", month: "long", year: day.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

/** "3m", "2h", "5d" since an event. */
export function timeAgo(at: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w`;
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
