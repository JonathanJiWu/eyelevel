/**
 * Firestore data model (schema version 2).
 *
 *   profiles/{uid}                     public profile (any signed-in user can read;
 *                                      only discoverable profiles are searchable)
 *   usernames/{usernameLower}          unique username claims -> { uid }
 *   users/{uid}                        PRIVATE account doc (owner only)
 *   users/{uid}/watchlists/{listId}    owner only
 *   users/{uid}/library/{movieId}      one doc per movie the user saved/watched/rated (owner only)
 *   users/{uid}/activity/{id}          owner-only activity log
 *   users/{uid}/diary/{entryId}        the diary: one entry per viewing (date, rating,
 *                                      like, rewatch, review). Friends can read the
 *                                      entries marked "friends", like them and comment
 *   users/{uid}/diary/{id}/comments/{commentId}
 *                                      comments on a diary entry (its owner and the
 *                                      owner's friends)
 *   users/{uid}/shared/index           friends-readable summary of ONLY what the
 *                                      owner chose to share (friends-visible lists,
 *                                      optionally watched status and ratings)
 *   users/{uid}/shared/feed            friends-readable recent activity (logs, ratings,
 *                                      likes, list additions) that the owner shares:
 *                                      friends' feeds are made from these
 *   friendRequests/{fromUid}_{toUid}   pending requests (sender + recipient can read)
 *   friendships/{uidA}_{uidB}          accepted friendships, uidA < uidB (members can read)
 *   editors/{uid}                      who may curate Editor's Choice (added by the site
 *                                      owner in the Firebase console; each editor can
 *                                      read only their own document)
 *   editorsChoiceDrafts/{slug}         Editor's Choice lists being worked on (editors only)
 *   editorsChoice/{slug}               published Editor's Choice lists (public, even to
 *                                      signed-out visitors; written by editors)
 *   findBy/{key}                       -> { uid } for members who let friends find them:
 *                                      key "email:<SHA-256 of their verified email>" or
 *                                      "github:<GitHub user id>". Looked up one key at
 *                                      a time; it can't be listed (src/data/findFriends.ts)
 *   programmeDrafts/discover           the Discover programme being worked on (editors only)
 *   programme/discover                 the published Discover programme: heading, lenses,
 *                                      featured and hidden lists (public; written by editors)
 *
 * Firestore security rules (firestore.rules) enforce these boundaries on the
 * backend; the client code below never relies on hiding data in the UI.
 */
import type { Timestamp } from "firebase/firestore";
import type { Lens } from "@/src/types/movies";

export const SCHEMA_VERSION = 2;

export type Visibility = "private" | "friends";

export interface Profile {
  uid: string;
  displayName: string;
  displayNameLower: string;
  username: string;
  usernameLower: string;
  bio: string;
  avatarColor: string;
  discoverable: boolean;
  allowFriendRequests: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PrivacySettings {
  shareWatched: boolean;
  shareRatings: boolean;
  /**
   * "Let friends find me": people who have your email address, or follow you
   * on GitHub, can find you (see src/data/findFriends.ts). Off until chosen;
   * undefined means you haven't been asked yet.
   */
  findable?: boolean;
}

export interface Preferences {
  favoriteGenres: number[];
  preferredLanguage: string | null;
}

/** The streaming services someone has, for "where to watch" and the On my services filter. */
export interface StreamingSettings {
  /** ISO 3166-1 country whose catalogues apply, e.g. "US". */
  region: string;
  /** TMDB watch provider ids, in the order they were added. */
  services: number[];
}

export interface UserDoc {
  email: string | null;
  privacy: PrivacySettings;
  preferences: Preferences;
  /** Null until chosen. Private, like the rest of this document. */
  streaming: StreamingSettings | null;
  /** The version of the community rules agreed to (COMMUNITY_RULES_VERSION); null for accounts from before them. */
  rulesAccepted: number | null;
  schemaVersion: number;
  migratedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
  /** Legacy (v1) fields — kept untouched for safety, no longer used. */
  watchlist?: unknown[];
  name?: string;
  friends?: unknown[];
}

export interface Watchlist {
  id: string;
  name: string;
  description: string;
  visibility: Visibility;
  /** Set on a collection: a list made from going through a sent list. Null on a plain list. */
  collection: CollectionInfo | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

/**
 * What makes a list a collection: who it's with (names), where it came from
 * (the send's title and its sender's name), and the pick it was made from
 * (the pick's token, also the list's id), so it's never made twice.
 */
export interface CollectionInfo {
  with: string[];
  fromTitle: string;
  fromName: string;
  source: string;
}

/** A list or collection sent by link: sends/{code}. Its films are a snapshot. */
export interface Send {
  code: string;
  createdBy: string;
  senderName: string;
  title: string;
  note: string;
  films: MovieSnapshot[];
  filmIds: number[];
  filmCount: number;
  from: { kind: "list" | "collection"; listId: string };
  /** Null for a moment after it's written, until the server stamps it. */
  createdAt: Timestamp | null;
  expiresAt: Timestamp;
  /** Set when the sender stops sharing: closed to new people only. */
  stoppedAt: Timestamp | null;
  pickerCount: number;
}

/** One person's decisions on a send: sends/{code}/pickers/{uid}. */
export interface SendPick {
  uid: string;
  sendCode: string;
  sendOwner: string;
  name: string;
  /** Written when they start, never changed: the id of both copies of the collection made from it (see newPickToken). */
  token: string;
  kept: number[];
  skipped: number[];
  done: boolean;
  startedAt: Timestamp | null;
  finishedAt: Timestamp | null;
  updatedAt: Timestamp | null;
  expiresAt: Timestamp | null;
}

/** The subset of movie data stored with a user's library entries. */
export interface MovieSnapshot {
  movieId: number;
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  year: number | null;
  genreIds: number[];
  voteAverage: number;
  originalLanguage: string | null;
}

export interface LibraryEntry extends MovieSnapshot {
  listIds: string[];
  watched: boolean;
  watchedAt: Timestamp | null;
  /** ½–5 stars in halves (0.5–5), or null when unrated. */
  rating: number | null;
  ratedAt: Timestamp | null;
  /** The heart: the viewer loved it. */
  liked: boolean;
  addedAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type ActivityType =
  | "added"
  | "removed"
  | "rated"
  | "unrated"
  | "watched"
  | "unwatched"
  | "liked"
  | "unliked"
  | "logged"
  | "imported"
  | "list_created"
  | "list_updated"
  | "list_deleted"
  | "friend_added";

export interface Activity {
  id: string;
  type: ActivityType;
  movieId: number | null;
  title: string | null;
  listId: string | null;
  listName: string | null;
  rating: number | null;
  /** For "imported": how many films. */
  count: number | null;
  createdAt: Timestamp | null;
}

// ---------------------------------------------------------------------------
// Diary
// ---------------------------------------------------------------------------

/** Where a diary entry came from: logged here, or imported. */
export type DiarySource = "eyelevel" | "letterboxd" | "imdb";

/** What the person logging a film says about one viewing. */
export interface DiaryInput {
  /** The day it was watched, YYYY-MM-DD. */
  watchedOn: string;
  /** ½–5 stars (0.5–5), or null. */
  rating: number | null;
  liked: boolean;
  rewatch: boolean;
  review: string;
  spoilers: boolean;
  tags: string[];
  visibility: Visibility;
}

/** One viewing of a film, Letterboxd style. */
export interface DiaryEntry extends DiaryInput {
  id: string;
  /** Whose diary it is. */
  uid: string;
  movieId: number;
  title: string;
  posterPath: string | null;
  year: number | null;
  source: DiarySource;
  /** Friends who liked the entry, with when (epoch ms). */
  likes: Record<string, number>;
  lastLikedAt: Timestamp | null;
  /** When it was logged (for imports, when it was logged there). */
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type ReportKind = "comment" | "review" | "person";
export type ReportReason = "spam" | "harassment" | "hate" | "sexual" | "other";

/** A report of a comment, a review or a person, with a copy of the reported text. */
export interface Report {
  id: string;
  reporter: string;
  kind: ReportKind;
  /** Whose comment, review or profile it is. */
  subject: string;
  /** The comment's or entry's path; null for a person. */
  path: string | null;
  text: string;
  reason: ReportReason;
  note: string | null;
  createdAt: Timestamp | null;
  status: "open" | "handled";
}

export interface DiaryComment {
  id: string;
  author: string;
  /** Whose diary the entry is in. */
  entryOwner: string;
  entryId: string;
  text: string;
  createdAt: Timestamp | null;
}

/**
 * Something a person did that their friends see in their feed. Kept in
 * users/{uid}/shared/feed, newest first. Only what the owner shares goes in:
 * logs marked "friends", and ratings, watches, likes and list additions as
 * their privacy settings and list visibility allow.
 */
export type FeedEventType = "log" | "watched" | "rated" | "liked" | "listed" | "imported";

export interface FeedEvent {
  /** Stable per thing, so a change replaces the old event: "log:<entryId>", "rated:<movieId>"… */
  id: string;
  type: FeedEventType;
  /** When (epoch ms). */
  at: number;
  movieId: number | null;
  title: string | null;
  posterPath: string | null;
  year: number | null;
  rating: number | null;
  liked: boolean;
  rewatch: boolean;
  /** "log": the day watched (YYYY-MM-DD). */
  watchedOn: string | null;
  /** "log": the start of the review. */
  review: string | null;
  spoilers: boolean;
  /** "log": the diary entry, to open, like and comment on. */
  entryId: string | null;
  listId: string | null;
  listName: string | null;
  /** "imported": from where, and how many films. */
  source: DiarySource | null;
  count: number | null;
}

export interface SharedFeed {
  version: 1;
  events: FeedEvent[];
  updatedAt: Timestamp | null;
}

export const DIARY_LIMITS = {
  review: 6000,
  tags: 20,
  tag: 40,
  likes: 500,
  comment: 1000,
  feedEvents: 50,
  reviewExcerpt: 280,
} as const;

/** Why something is reported, with its label, in the order the report sheet offers them. */
export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  spam: "Spam",
  harassment: "Harassment or bullying",
  hate: "Hate speech",
  sexual: "Sexual content",
  other: "Something else",
};
export const REPORT_REASONS = Object.keys(REPORT_REASON_LABELS) as ReportReason[];

export const REPORT_LIMITS = { note: 500 } as const;

/** Compact per-movie entry in the friends-visible shared index. */
export interface SharedMovie {
  /** title */
  t: string;
  /** poster path */
  p: string | null;
  /** release year */
  y: number | null;
  /** genre ids (first few) */
  g: number[];
  /** ids of friends-visible lists containing the movie */
  l: string[];
  /** watched (only when the owner shares watched status) */
  w?: boolean;
  /** rating 1–5 (only when the owner shares ratings) */
  r?: number;
}

export interface SharedList {
  /** name */
  n: string;
  /** description */
  d: string;
  /** movie count */
  c: number;
  /** last updated (epoch ms) */
  u: number;
}

export interface SharedIndexData {
  version: 1;
  movies: Record<string, SharedMovie>;
  lists: Record<string, SharedList>;
}

export interface SharedIndex extends SharedIndexData {
  updatedAt: Timestamp | null;
}

export interface FriendRequest {
  id: string;
  from: string;
  to: string;
  createdAt: Timestamp | null;
}

export interface Friendship {
  id: string;
  members: [string, string];
  requestedBy: string;
  createdAt: Timestamp | null;
}

/** A film in an Editor's Choice list: the movie plus the editor's annotations. */
export interface EditorialFilm extends MovieSnapshot {
  backdropPath: string | null;
  /** When and where the story is set, e.g. "1937 · Nanjing". May be empty. */
  depicts: string;
  /** The editor's note on why the film is here. May be empty. */
  note: string;
}

/** A chapter of an Editor's Choice list. A list with one untitled chapter shows no chapter headings. */
export interface EditorialSection {
  id: string;
  title: string;
  /** e.g. "1918–1939". */
  period: string;
  note: string;
  films: EditorialFilm[];
}

/** What an editor writes; the same shape is stored in the draft and the published copy. */
export interface EditorialContent {
  title: string;
  /** Short line above the title, e.g. "A chronological history". */
  kicker: string;
  /** The introduction. */
  dek: string;
  /** Byline. */
  curator: string;
  sections: EditorialSection[];
  /** The film whose backdrop is the list's cover; null = the first film. */
  coverMovieId: number | null;
}

export interface EditorialList extends EditorialContent {
  /** Also the document id and the URL: /editors-choice/{slug}. */
  slug: string;
  filmCount: number;
  /** Position on the Editor's Choice shelf (lowest first). */
  rank: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  /** Last time the list was published; null while it isn't. */
  publishedAt: Timestamp | null;
}

/**
 * What an editor sets for the top of Discover (the programme): the heading
 * over the films, the lenses, the Editor's Choice lists featured there, and
 * which built-in Editor's Choice lists are left off the shelf. The draft and
 * the published copy have the same shape.
 */
export interface ProgrammeContent {
  /** Small line above the heading, e.g. "This week". Empty: none (the built-in heading has none). */
  eyebrow: string;
  /** The heading over the films, e.g. "Now showing". */
  title: string;
  /** An optional line under the heading. */
  note: string;
  /** Editor's Choice lists featured on Discover, in order (slugs). */
  picks: string[];
  /** Built-in Editor's Choice lists left off the shelf (slugs). */
  hiddenLists: string[];
  /** The lens row, in order. */
  lenses: Lens[];
}

export interface Programme extends ProgrammeContent {
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  /** Last time the programme was published; null while it isn't. */
  publishedAt: Timestamp | null;
}

export const PROGRAMME_LIMITS = {
  eyebrow: 40,
  title: 60,
  note: 280,
  picks: 3,
  hiddenLists: 50,
  lenses: 30,
  lensId: 40,
  lensTitle: 40,
  lensBlurb: 80,
} as const;

export const EDITORIAL_LIMITS = {
  slug: { min: 3, max: 60 },
  title: 80,
  kicker: 40,
  dek: 600,
  curator: 60,
  sections: 24,
  sectionTitle: 80,
  period: 40,
  sectionNote: 400,
  films: 200,
  depicts: 60,
  filmNote: 400,
  rank: 9999,
} as const;

export const DEFAULT_PRIVACY: PrivacySettings = { shareWatched: true, shareRatings: true };
export const DEFAULT_PREFERENCES: Preferences = { favoriteGenres: [], preferredLanguage: null };

export const LIMITS = {
  displayName: 40,
  username: { min: 3, max: 20 },
  bio: 160,
  listName: 60,
  listDescription: 280,
  /** Plain lists only: collections have their own limit. */
  listsPerUser: 50,
  collectionsPerUser: 100,
  /** In up to 50 lists and 100 collections. */
  listIdsPerMovie: 150,
  filmsPerSend: 200,
  pickersPerSend: 50,
  sendNote: 140,
  favoriteGenres: 10,
  streamingServices: 20,
  sharedMovies: 4000,
} as const;

export const AVATAR_COLORS = ["#5C6BC0", "#1E88E5", "#00897B", "#43A047", "#F4511E", "#8E24AA", "#D81B60", "#6D4C41", "#3949AB", "#00ACC1"];

export const pairId = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`);
export const requestId = (from: string, to: string) => `${from}_${to}`;
