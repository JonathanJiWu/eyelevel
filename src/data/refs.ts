import { collection, doc, Timestamp } from "@/src/lib/firestore";
import type { DocumentData, DocumentSnapshot, Firestore } from "firebase/firestore";
import { cleanTags } from "@/src/lib/diary";
import { cleanContent, countFilms } from "@/src/lib/editorial";
import { cleanFeedEvents } from "@/src/lib/feed";
import { cleanProgramme } from "@/src/lib/programme";
import { cleanRating } from "@/src/lib/ratings";
import {
  DEFAULT_PREFERENCES,
  DEFAULT_PRIVACY,
  DIARY_LIMITS,
  EDITORIAL_LIMITS,
  LIMITS,
  REPORT_REASONS,
  type Activity,
  type ActivityType,
  type DiaryComment,
  type DiaryEntry,
  type EditorialList,
  type CollectionInfo,
  type FriendRequest,
  type Friendship,
  type LibraryEntry,
  type Profile,
  type Programme,
  type Report,
  type ReportKind,
  type SharedFeed,
  type SharedIndex,
  type StreamingSettings,
  type UserDoc,
  type Watchlist,
} from "./types";

/** The programme's document id: there is one programme, for Discover. */
export const PROGRAMME_ID = "discover";

export const refs = {
  profile: (db: Firestore, uid: string) => doc(db, "profiles", uid),
  profiles: (db: Firestore) => collection(db, "profiles"),
  username: (db: Firestore, usernameLower: string) => doc(db, "usernames", usernameLower),
  user: (db: Firestore, uid: string) => doc(db, "users", uid),
  watchlists: (db: Firestore, uid: string) => collection(db, "users", uid, "watchlists"),
  watchlist: (db: Firestore, uid: string, listId: string) => doc(db, "users", uid, "watchlists", listId),
  dismissed: (db: Firestore, uid: string) => collection(db, "users", uid, "dismissed"),
  dismissedSource: (db: Firestore, uid: string, source: string) => doc(db, "users", uid, "dismissed", source),
  library: (db: Firestore, uid: string) => collection(db, "users", uid, "library"),
  libraryEntry: (db: Firestore, uid: string, movieId: number) => doc(db, "users", uid, "library", String(movieId)),
  activity: (db: Firestore, uid: string) => collection(db, "users", uid, "activity"),
  diary: (db: Firestore, uid: string) => collection(db, "users", uid, "diary"),
  diaryEntry: (db: Firestore, uid: string, entryId: string) => doc(db, "users", uid, "diary", entryId),
  comments: (db: Firestore, uid: string, entryId: string) => collection(db, "users", uid, "diary", entryId, "comments"),
  comment: (db: Firestore, uid: string, entryId: string, commentId: string) => doc(db, "users", uid, "diary", entryId, "comments", commentId),
  sharedIndex: (db: Firestore, uid: string) => doc(db, "users", uid, "shared", "index"),
  sharedFeed: (db: Firestore, uid: string) => doc(db, "users", uid, "shared", "feed"),
  friendRequests: (db: Firestore) => collection(db, "friendRequests"),
  friendRequest: (db: Firestore, id: string) => doc(db, "friendRequests", id),
  friendships: (db: Firestore) => collection(db, "friendships"),
  friendship: (db: Firestore, id: string) => doc(db, "friendships", id),
  blockedList: (db: Firestore, uid: string) => collection(db, "users", uid, "blocked"),
  blocked: (db: Firestore, uid: string, other: string) => doc(db, "users", uid, "blocked", other),
  reports: (db: Firestore) => collection(db, "reports"),
  report: (db: Firestore, id: string) => doc(db, "reports", id),
  findBy: (db: Firestore) => collection(db, "findBy"),
  findKey: (db: Firestore, key: string) => doc(db, "findBy", key),
  editor: (db: Firestore, uid: string) => doc(db, "editors", uid),
  editorialDrafts: (db: Firestore) => collection(db, "editorsChoiceDrafts"),
  editorialDraft: (db: Firestore, slug: string) => doc(db, "editorsChoiceDrafts", slug),
  editorialPublished: (db: Firestore) => collection(db, "editorsChoice"),
  editorialPublishedList: (db: Firestore, slug: string) => doc(db, "editorsChoice", slug),
  programmeDraft: (db: Firestore) => doc(db, "programmeDrafts", PROGRAMME_ID),
  programmePublished: (db: Firestore) => doc(db, "programme", PROGRAMME_ID),
};

const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);
const strOrNull = (v: unknown) => (typeof v === "string" && v ? v : null);
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
const ts = (v: unknown) => (v instanceof Timestamp ? v : null);
const intOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);
const intList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is number => typeof x === "number" && Number.isInteger(x)) : []);
const strList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export function toProfile(snap: DocumentSnapshot<DocumentData>): Profile | null {
  if (!snap.exists()) return null;
  const d = snap.data();
  const username = str(d.username, "user");
  const displayName = str(d.displayName, username);
  return {
    uid: snap.id,
    displayName,
    displayNameLower: str(d.displayNameLower, displayName.toLowerCase()),
    username,
    usernameLower: str(d.usernameLower, username.toLowerCase()),
    bio: str(d.bio),
    avatarColor: str(d.avatarColor, "#5C6BC0"),
    discoverable: bool(d.discoverable, true),
    allowFriendRequests: bool(d.allowFriendRequests, true),
    createdAt: ts(d.createdAt),
    updatedAt: ts(d.updatedAt),
  };
}

/** Streaming settings from a stored value; null when absent or malformed. */
export function toStreamingSettings(value: unknown): StreamingSettings | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.region !== "string" || !/^[A-Z]{2}$/.test(v.region)) return null;
  const services = Array.from(new Set(intList(v.services).filter((id) => id > 0))).slice(0, LIMITS.streamingServices);
  return { region: v.region, services };
}

export function toUserDoc(snap: DocumentSnapshot<DocumentData>): UserDoc | null {
  if (!snap.exists()) return null;
  const d = snap.data();
  const privacy = (d.privacy ?? {}) as Record<string, unknown>;
  const preferences = (d.preferences ?? {}) as Record<string, unknown>;
  return {
    email: strOrNull(d.email),
    privacy: {
      shareWatched: bool(privacy.shareWatched, DEFAULT_PRIVACY.shareWatched),
      shareRatings: bool(privacy.shareRatings, DEFAULT_PRIVACY.shareRatings),
      ...(typeof privacy.findable === "boolean" ? { findable: privacy.findable } : {}),
    },
    preferences: {
      favoriteGenres: intList(preferences.favoriteGenres),
      preferredLanguage: strOrNull(preferences.preferredLanguage) ?? DEFAULT_PREFERENCES.preferredLanguage,
    },
    streaming: toStreamingSettings(d.streaming),
    rulesAccepted: typeof d.rulesAccepted === "number" ? d.rulesAccepted : null,
    schemaVersion: typeof d.schemaVersion === "number" ? d.schemaVersion : 1,
    migratedAt: ts(d.migratedAt),
    createdAt: ts(d.createdAt),
    updatedAt: ts(d.updatedAt),
    watchlist: Array.isArray(d.watchlist) ? d.watchlist : undefined,
    name: typeof d.name === "string" ? d.name : undefined,
    friends: Array.isArray(d.friends) ? d.friends : undefined,
  };
}

export function toWatchlist(snap: DocumentSnapshot<DocumentData>): Watchlist | null {
  if (!snap.exists()) return null;
  const d = snap.data();
  return {
    id: snap.id,
    name: str(d.name, "Untitled list"),
    description: str(d.description),
    visibility: d.visibility === "friends" ? "friends" : "private",
    collection: toCollectionInfo(d.collection),
    createdAt: ts(d.createdAt),
    updatedAt: ts(d.updatedAt),
  };
}

function toCollectionInfo(value: unknown): CollectionInfo | null {
  if (!value || typeof value !== "object") return null;
  const c = value as Record<string, unknown>;
  if (typeof c.source !== "string" || !c.source) return null;
  return { with: strList(c.with), fromTitle: str(c.fromTitle), fromName: str(c.fromName), source: c.source };
}

export function toLibraryEntry(snap: DocumentSnapshot<DocumentData>): LibraryEntry | null {
  if (!snap.exists()) return null;
  const d = snap.data();
  const movieId = intOrNull(d.movieId) ?? Number(snap.id);
  if (!Number.isInteger(movieId) || movieId <= 0) return null;
  return {
    movieId,
    title: str(d.title, "Untitled"),
    posterPath: strOrNull(d.posterPath),
    releaseDate: strOrNull(d.releaseDate),
    year: intOrNull(d.year),
    genreIds: intList(d.genreIds),
    voteAverage: typeof d.voteAverage === "number" ? d.voteAverage : 0,
    originalLanguage: strOrNull(d.originalLanguage),
    listIds: strList(d.listIds),
    watched: bool(d.watched, false),
    watchedAt: ts(d.watchedAt),
    rating: cleanRating(d.rating),
    ratedAt: ts(d.ratedAt),
    liked: bool(d.liked, false),
    addedAt: ts(d.addedAt),
    updatedAt: ts(d.updatedAt),
  };
}

const ACTIVITY_TYPES: ActivityType[] = [
  "added",
  "removed",
  "rated",
  "unrated",
  "watched",
  "unwatched",
  "liked",
  "unliked",
  "logged",
  "imported",
  "list_created",
  "list_updated",
  "list_deleted",
  "friend_added",
];

export function toActivity(snap: DocumentSnapshot<DocumentData>): Activity | null {
  if (!snap.exists()) return null;
  const d = snap.data();
  if (!ACTIVITY_TYPES.includes(d.type)) return null;
  return {
    id: snap.id,
    type: d.type,
    movieId: intOrNull(d.movieId),
    title: strOrNull(d.title),
    listId: strOrNull(d.listId),
    listName: strOrNull(d.listName),
    rating: cleanRating(d.rating),
    count: intOrNull(d.count),
    createdAt: ts(d.createdAt),
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A diary entry (`uid`: whose diary). Unreadable entries come back as null. */
export function toDiaryEntry(snap: DocumentSnapshot<DocumentData>, uid: string): DiaryEntry | null {
  if (!snap.exists()) return null;
  // A like just given has no server time yet: estimate it, so it shows at once.
  const d = snap.data({ serverTimestamps: "estimate" });
  const movieId = intOrNull(d.movieId);
  if (!movieId || movieId <= 0 || typeof d.watchedOn !== "string" || !DATE.test(d.watchedOn)) return null;
  const likes: Record<string, number> = {};
  if (d.likes && typeof d.likes === "object") {
    for (const [liker, at] of Object.entries(d.likes as Record<string, unknown>)) {
      if (at instanceof Timestamp) likes[liker] = at.toMillis();
      else if (typeof at === "number") likes[liker] = at;
    }
  }
  const review = str(d.review).slice(0, DIARY_LIMITS.review);
  return {
    id: snap.id,
    uid,
    movieId,
    title: str(d.title, "Untitled"),
    posterPath: strOrNull(d.posterPath),
    year: intOrNull(d.year),
    watchedOn: d.watchedOn,
    rating: cleanRating(d.rating),
    liked: bool(d.liked, false),
    rewatch: bool(d.rewatch, false),
    review,
    spoilers: Boolean(review) && bool(d.spoilers, false),
    tags: cleanTags(d.tags),
    visibility: d.visibility === "private" ? "private" : "friends",
    source: d.source === "letterboxd" || d.source === "imdb" ? d.source : "eyelevel",
    likes,
    lastLikedAt: ts(d.lastLikedAt),
    createdAt: ts(d.createdAt),
    updatedAt: ts(d.updatedAt),
  };
}

export function toComment(snap: DocumentSnapshot<DocumentData>, entryId: string): DiaryComment | null {
  if (!snap.exists()) return null;
  const d = snap.data({ serverTimestamps: "estimate" });
  if (typeof d.author !== "string" || typeof d.text !== "string") return null;
  return { id: snap.id, author: d.author, entryOwner: str(d.entryOwner), entryId, text: d.text.slice(0, DIARY_LIMITS.comment), createdAt: ts(d.createdAt) };
}

export function toSharedFeed(snap: DocumentSnapshot<DocumentData>): SharedFeed | null {
  if (!snap.exists()) return null;
  const d = snap.data();
  return { version: 1, events: cleanFeedEvents(d.events), updatedAt: ts(d.updatedAt) };
}

export function toSharedIndex(snap: DocumentSnapshot<DocumentData>): SharedIndex | null {
  if (!snap.exists()) return null;
  const d = snap.data();
  return {
    version: 1,
    movies: d.movies && typeof d.movies === "object" ? d.movies : {},
    lists: d.lists && typeof d.lists === "object" ? d.lists : {},
    updatedAt: ts(d.updatedAt),
  };
}

export function toFriendRequest(snap: DocumentSnapshot<DocumentData>): FriendRequest | null {
  if (!snap.exists()) return null;
  const d = snap.data();
  if (typeof d.from !== "string" || typeof d.to !== "string") return null;
  return { id: snap.id, from: d.from, to: d.to, createdAt: ts(d.createdAt) };
}

/** An Editor's Choice list (draft or published); the content is re-cleaned on read. */
export function toEditorialList(snap: DocumentSnapshot<DocumentData>): EditorialList | null {
  if (!snap.exists()) return null;
  const d = snap.data();
  const content = cleanContent(d);
  const rank = intOrNull(d.rank);
  return {
    ...content,
    title: content.title || "Untitled list",
    slug: snap.id,
    filmCount: countFilms(content),
    rank: rank === null ? EDITORIAL_LIMITS.rank : Math.min(EDITORIAL_LIMITS.rank, Math.max(0, rank)),
    createdAt: ts(d.createdAt),
    updatedAt: ts(d.updatedAt),
    publishedAt: ts(d.publishedAt),
  };
}

export function toProgramme(snap: DocumentSnapshot<DocumentData>): Programme | null {
  if (!snap.exists()) return null;
  const d = snap.data();
  return { ...cleanProgramme(d), createdAt: ts(d.createdAt), updatedAt: ts(d.updatedAt), publishedAt: ts(d.publishedAt) };
}

export function toFriendship(snap: DocumentSnapshot<DocumentData>): Friendship | null {
  if (!snap.exists()) return null;
  const d = snap.data();
  const members = strList(d.members);
  if (members.length !== 2) return null;
  return {
    id: snap.id,
    members: [members[0], members[1]],
    requestedBy: str(d.requestedBy),
    createdAt: ts(d.createdAt),
  };
}

const REPORT_KINDS: ReportKind[] = ["comment", "review", "person"];

export function toReport(snap: DocumentSnapshot<DocumentData>): Report | null {
  if (!snap.exists()) return null;
  const d = snap.data({ serverTimestamps: "estimate" });
  if (!REPORT_KINDS.includes(d.kind) || !REPORT_REASONS.includes(d.reason)) return null;
  if (typeof d.reporter !== "string" || typeof d.subject !== "string") return null;
  return {
    id: snap.id,
    reporter: d.reporter,
    kind: d.kind,
    subject: d.subject,
    path: strOrNull(d.path),
    text: str(d.text),
    reason: d.reason,
    note: strOrNull(d.note),
    createdAt: ts(d.createdAt),
    status: d.status === "handled" ? "handled" : "open",
  };
}
