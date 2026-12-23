/**
 * Friends, friend requests and what friends share: each friend's shared
 * index (lists, and optionally what they watched and rated) and their recent
 * activity (users/{uid}/shared/feed), from which the feed is made. Never
 * their private data; Firestore rules enforce that server-side.
 */
import { onSnapshot, query, where } from "@/src/lib/firestore";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  acceptFriendRequest,
  cancelFriendRequest,
  declineFriendRequest,
  removeFriend as removeFriendOp,
  sendFriendRequest,
} from "@/src/data/friends";
import { getProfileCached } from "@/src/data/profile";
import { blockPerson, subscribeBlocked, unblockPerson } from "@/src/data/safety";
import { refs, toFriendRequest, toFriendship, toSharedFeed, toSharedIndex } from "@/src/data/refs";
import type { FeedEvent, FriendRequest, Friendship, Profile, SharedIndex } from "@/src/data/types";
import { errorCode, friendlyError } from "@/src/lib/errors";
import { getFirebase } from "@/src/lib/firebase";
import { useAuth } from "./AuthContext";

export type Relationship = "self" | "friend" | "incoming" | "outgoing" | "none";

export interface FriendInfo {
  uid: string;
  profile: Profile | null;
  since: Friendship["createdAt"];
  index: SharedIndex | null;
  indexLoaded: boolean;
  /** Their recent shared activity, newest first. */
  feed: FeedEvent[];
  /** Loaded, or refused (before the rules with the feed are published). */
  feedLoaded: boolean;
}

export interface RequestInfo {
  uid: string;
  profile: Profile | null;
  createdAt: FriendRequest["createdAt"];
}

export interface FriendSave {
  friend: FriendInfo;
  listNames: string[];
  watched: boolean;
  rating: number | null;
}

interface SocialValue {
  ready: boolean;
  error: string | null;
  friends: FriendInfo[];
  incoming: RequestInfo[];
  outgoing: RequestInfo[];
  relationship: (uid: string) => Relationship;
  friend: (uid: string) => FriendInfo | undefined;
  sendRequest: (uid: string) => Promise<"sent" | "accepted">;
  cancelRequest: (uid: string) => Promise<void>;
  acceptRequest: (uid: string) => Promise<void>;
  declineRequest: (uid: string) => Promise<void>;
  removeFriend: (uid: string) => Promise<void>;
  friendsWhoSaved: (movieId: number) => FriendSave[];
  /**
   * Friends who may have logged a film: it's in their recent activity, or
   * they've shared that they watched or rated it.
   */
  friendsWhoSaw: (movieId: number) => FriendInfo[];
  /** People I've blocked (empty until loaded, and while the block rules aren't published). */
  blocked: ReadonlySet<string>;
  isBlocked: (uid: string) => boolean;
  /** Whether `blocked` has loaded (or can't be, until the block rules are published). */
  blocksLoaded: boolean;
  /** Blocks them and ends the friendship; their comments on my entries go. */
  block: (uid: string) => Promise<void>;
  unblock: (uid: string) => Promise<void>;
}

const SocialContext = createContext<SocialValue | null>(null);

const NO_EVENTS: FeedEvent[] = [];
const NO_BLOCKED: ReadonlySet<string> = new Set();

const REMOVED = Symbol("removed");
const BATCH_MS = 50;

/**
 * A record of per-friend values whose changes are applied together, at most
 * every 50 ms. With many friends their snapshots and profiles arrive one by
 * one, and each change on its own would redraw everything that shows friends.
 */
function useBatchedRecord<T>() {
  const [record, setRecord] = useState<Record<string, T>>({});
  const queued = useRef(new Map<string, T | typeof REMOVED>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(() => {
    timer.current = null;
    const changes = queued.current;
    queued.current = new Map();
    if (!changes.size) return;
    setRecord((current) => {
      const next = { ...current };
      for (const [id, value] of changes) {
        if (value === REMOVED) delete next[id];
        else next[id] = value;
      }
      return next;
    });
  }, []);
  const queue = useCallback(
    (id: string, value: T | typeof REMOVED) => {
      queued.current.set(id, value);
      timer.current ??= setTimeout(flush, BATCH_MS);
    },
    [flush],
  );
  const put = useCallback((id: string, value: T) => queue(id, value), [queue]);
  const remove = useCallback((id: string) => queue(id, REMOVED), [queue]);
  const reset = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    queued.current = new Map();
    setRecord({});
  }, []);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return { record, put, remove, reset };
}

export function SocialProvider({ children }: { children: React.ReactNode }) {
  const { user, accountReady } = useAuth();
  const uid = user?.uid ?? null;
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [incomingRaw, setIncomingRaw] = useState<FriendRequest[]>([]);
  const [outgoingRaw, setOutgoingRaw] = useState<FriendRequest[]>([]);
  const [loaded, setLoaded] = useState({ friends: false, incoming: false, outgoing: false });
  const { record: profiles, put: putProfile, reset: resetProfiles } = useBatchedRecord<Profile | null>();
  const { record: indexes, put: putIndex, remove: removeIndex, reset: resetIndexes } = useBatchedRecord<SharedIndex | null>();
  const { record: feeds, put: putFeed, remove: removeFeed, reset: resetFeeds } = useBatchedRecord<FeedEvent[]>();
  const [blockedUids, setBlockedUids] = useState<string[]>([]);
  const [blocksLoaded, setBlocksLoaded] = useState(false);
  // Counts up to listen to the blocked list again after its listener stopped.
  const [blocksListen, setBlocksListen] = useState(0);
  const blocksStopped = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const indexSubs = useRef(new Map<string, () => void>());
  // Profiles asked for this session (they arrive in batches, see above).
  const profilesAsked = useRef(new Set<string>());

  useEffect(() => {
    setFriendships([]);
    setIncomingRaw([]);
    setOutgoingRaw([]);
    setLoaded({ friends: false, incoming: false, outgoing: false });
    resetProfiles();
    resetIndexes();
    resetFeeds();
    profilesAsked.current = new Set();
    setError(null);
    if (!uid || !accountReady) return;
    const { db } = getFirebase();
    const onError = (e: unknown) => setError(friendlyError(e, "We couldn't load your friends."));
    const unsubs = [
      onSnapshot(
        query(refs.friendships(db), where("members", "array-contains", uid)),
        (snap) => {
          setFriendships(snap.docs.map(toFriendship).filter((f): f is Friendship => f !== null));
          setLoaded((s) => ({ ...s, friends: true }));
        },
        onError,
      ),
      onSnapshot(
        query(refs.friendRequests(db), where("to", "==", uid)),
        (snap) => {
          setIncomingRaw(snap.docs.map(toFriendRequest).filter((r): r is FriendRequest => r !== null));
          setLoaded((s) => ({ ...s, incoming: true }));
        },
        onError,
      ),
      onSnapshot(
        query(refs.friendRequests(db), where("from", "==", uid)),
        (snap) => {
          setOutgoingRaw(snap.docs.map(toFriendRequest).filter((r): r is FriendRequest => r !== null));
          setLoaded((s) => ({ ...s, outgoing: true }));
        },
        onError,
      ),
    ];
    const subs = indexSubs.current;
    return () => {
      unsubs.forEach((u) => u());
      subs.forEach((u) => u());
      subs.clear();
    };
  }, [uid, accountReady, resetProfiles, resetIndexes, resetFeeds]);

  // Blocks are their own listener: before the rules with blocks are
  // published reading them is refused, and that just means nobody is blocked.
  // A refused listener stops, so it listens again once a block or an unblock
  // goes through (which only works after the publish), keeping the list it had.
  useEffect(() => {
    setBlockedUids([]);
    setBlocksLoaded(false);
  }, [uid, accountReady]);
  useEffect(() => {
    if (!uid || !accountReady) return;
    blocksStopped.current = false;
    const { db } = getFirebase();
    return subscribeBlocked(
      db,
      uid,
      (uids) => {
        setBlockedUids(uids);
        setBlocksLoaded(true);
      },
      (e) => {
        blocksStopped.current = true;
        setBlocksLoaded(true);
        if (errorCode(e) !== "permission-denied") setError(friendlyError(e, "We couldn't load your friends."));
      },
    );
  }, [uid, accountReady, blocksListen]);
  const listenToBlocksAgain = useCallback(() => {
    if (blocksStopped.current) setBlocksListen((n) => n + 1);
  }, []);

  const blocked = useMemo<ReadonlySet<string>>(() => (blockedUids.length ? new Set(blockedUids) : NO_BLOCKED), [blockedUids]);

  const friendIds = useMemo(
    () => friendships.map((f) => (f.members[0] === uid ? f.members[1] : f.members[0])).filter(Boolean),
    [friendships, uid],
  );

  // Load profiles for friends and request counterparts.
  useEffect(() => {
    if (!uid) return;
    const { db } = getFirebase();
    const asked = profilesAsked.current;
    const wanted = new Set([...friendIds, ...incomingRaw.map((r) => r.from), ...outgoingRaw.map((r) => r.to)]);
    for (const id of wanted) {
      if (asked.has(id)) continue;
      asked.add(id);
      getProfileCached(db, id)
        .then((profile) => profilesAsked.current === asked && putProfile(id, profile))
        .catch(() => profilesAsked.current === asked && putProfile(id, null));
    }
  }, [uid, friendIds, incomingRaw, outgoingRaw, putProfile]);

  // Live listeners for current friends' shared index and recent activity.
  useEffect(() => {
    if (!uid) return;
    const { db } = getFirebase();
    const subs = indexSubs.current;
    const wanted = new Set(friendIds);
    for (const [id, unsub] of subs) {
      if (!wanted.has(id)) {
        unsub();
        subs.delete(id);
        removeIndex(id);
        removeFeed(id);
      }
    }
    for (const id of wanted) {
      if (subs.has(id)) continue;
      const unsubIndex = onSnapshot(
        refs.sharedIndex(db, id),
        (snap) => putIndex(id, toSharedIndex(snap)),
        () => putIndex(id, null),
      );
      const unsubFeed = onSnapshot(
        refs.sharedFeed(db, id),
        (snap) => putFeed(id, toSharedFeed(snap)?.events ?? []),
        () => putFeed(id, []),
      );
      subs.set(id, () => {
        unsubIndex();
        unsubFeed();
      });
    }
  }, [uid, friendIds, putIndex, removeIndex, putFeed, removeFeed]);

  const friends = useMemo<FriendInfo[]>(
    () =>
      friendships
        .map((f) => {
          const other = f.members[0] === uid ? f.members[1] : f.members[0];
          return {
            uid: other,
            profile: profiles[other] ?? null,
            since: f.createdAt,
            index: indexes[other] ?? null,
            indexLoaded: other in indexes,
            feed: feeds[other] ?? NO_EVENTS,
            feedLoaded: other in feeds,
          };
        })
        .sort((a, b) => (a.profile?.displayName ?? "").localeCompare(b.profile?.displayName ?? "")),
    [friendships, profiles, indexes, feeds, uid],
  );

  const incoming = useMemo(
    () => incomingRaw.map((r) => ({ uid: r.from, profile: profiles[r.from] ?? null, createdAt: r.createdAt })),
    [incomingRaw, profiles],
  );
  const outgoing = useMemo(
    () => outgoingRaw.map((r) => ({ uid: r.to, profile: profiles[r.to] ?? null, createdAt: r.createdAt })),
    [outgoingRaw, profiles],
  );

  const relationship = useCallback(
    (other: string): Relationship => {
      if (other === uid) return "self";
      if (friendIds.includes(other)) return "friend";
      if (incomingRaw.some((r) => r.from === other)) return "incoming";
      if (outgoingRaw.some((r) => r.to === other)) return "outgoing";
      return "none";
    },
    [uid, friendIds, incomingRaw, outgoingRaw],
  );

  const requireUid = useCallback(() => {
    if (!uid) throw new Error("Sign in to manage friends.");
    return uid;
  }, [uid]);

  const value = useMemo<SocialValue>(
    () => ({
      ready: Boolean(uid && loaded.friends && loaded.incoming && loaded.outgoing),
      error,
      friends,
      incoming,
      outgoing,
      relationship,
      friend: (other) => friends.find((f) => f.uid === other),
      sendRequest: (other) => sendFriendRequest(getFirebase().db, requireUid(), other),
      cancelRequest: (other) => cancelFriendRequest(getFirebase().db, requireUid(), other),
      acceptRequest: (other) => acceptFriendRequest(getFirebase().db, requireUid(), other),
      declineRequest: (other) => declineFriendRequest(getFirebase().db, requireUid(), other),
      removeFriend: (other) => removeFriendOp(getFirebase().db, requireUid(), other),
      blocked,
      isBlocked: (other) => blocked.has(other),
      blocksLoaded,
      block: async (other) => {
        await blockPerson(getFirebase().db, requireUid(), other);
        listenToBlocksAgain();
      },
      unblock: async (other) => {
        await unblockPerson(getFirebase().db, requireUid(), other);
        listenToBlocksAgain();
      },
      friendsWhoSaved: (movieId) => {
        const out: FriendSave[] = [];
        for (const friend of friends) {
          const movie = friend.index?.movies?.[String(movieId)];
          if (!movie) continue;
          const listNames = (movie.l ?? []).map((id) => friend.index?.lists?.[id]?.n).filter((n): n is string => Boolean(n));
          out.push({ friend, listNames, watched: movie.w === true, rating: typeof movie.r === "number" ? movie.r : null });
        }
        return out;
      },
      friendsWhoSaw: (movieId) =>
        friends.filter((friend) => {
          if (friend.feed.some((e) => e.movieId === movieId && e.type === "log")) return true;
          const movie = friend.index?.movies?.[String(movieId)];
          return Boolean(movie && (movie.w === true || typeof movie.r === "number"));
        }),
    }),
    [uid, loaded, error, friends, incoming, outgoing, relationship, blocked, blocksLoaded, requireUid, listenToBlocksAgain],
  );

  return <SocialContext.Provider value={value}>{children}</SocialContext.Provider>;
}

export function useSocial(): SocialValue {
  const value = useContext(SocialContext);
  if (!value) throw new Error("useSocial must be used inside SocialProvider");
  return value;
}
