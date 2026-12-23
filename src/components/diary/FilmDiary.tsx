import React, { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { Button } from "@/src/components/ui/Button";
import { SectionHeader } from "@/src/components/ui/Layout";
import { useAuth } from "@/src/context/AuthContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useSocial } from "@/src/context/SocialContext";
import { fetchLogsForMovie, subscribeMyLogsForMovie } from "@/src/data/diary";
import type { DiaryEntry } from "@/src/data/types";
import { compareEntries } from "@/src/lib/diary";
import { getFirebase } from "@/src/lib/firebase";
import { DiaryRow, ReviewCard } from "./EntryViews";

const FRIEND_REVIEWS_SHOWN = 6;

/** On a film's page: your own logs of it, under "Your diary". */
export function MyFilmLogs({ movieId }: { movieId: number }) {
  const { user } = useAuth();
  const library = useLibrary();
  const uid = user?.uid ?? null;
  const blocked = library.feedStatus === "blocked";
  const [mine, setMine] = useState<DiaryEntry[]>([]);

  useEffect(() => {
    setMine([]);
    if (!uid || blocked) return;
    return subscribeMyLogsForMovie(
      getFirebase().db,
      uid,
      movieId,
      (entries) => setMine([...entries].sort(compareEntries)),
      () => setMine([]),
    );
  }, [uid, movieId, blocked]);

  if (!mine.length) return null;
  return (
    <View testID="my-film-logs">
      <SectionHeader title="Your diary" subtitle={mine.length === 1 ? "1 log" : `${mine.length} logs`} />
      {mine.map((entry) => (
        <DiaryRow key={entry.id} entry={entry} film={false} />
      ))}
    </View>
  );
}

/**
 * On a film's page: your friends' logs and reviews of it (asking only the
 * friends whose shared activity says they've seen it). With `heading`, it
 * brings its own "Friends" heading, for when nothing above it has one.
 */
export function FriendReviews({ movieId, heading }: { movieId: number; heading?: boolean }) {
  const { user } = useAuth();
  const library = useLibrary();
  const social = useSocial();
  const uid = user?.uid ?? null;
  const blocked = library.feedStatus === "blocked";
  const [friendLogs, setFriendLogs] = useState<DiaryEntry[]>([]);
  const [showAll, setShowAll] = useState(false);

  const candidates = useMemo(
    () =>
      social
        .friendsWhoSaw(movieId)
        .map((f) => f.uid)
        .sort()
        .join(","),
    [social, movieId],
  );
  useEffect(() => {
    setFriendLogs([]);
    if (!uid || blocked || !candidates) return;
    let cancelled = false;
    const { db } = getFirebase();
    Promise.all(candidates.split(",").map((friend) => fetchLogsForMovie(db, friend, movieId, true).catch(() => [] as DiaryEntry[]))).then((lists) => {
      if (!cancelled) setFriendLogs(lists.flat().sort(compareEntries));
    });
    return () => {
      cancelled = true;
    };
  }, [uid, blocked, candidates, movieId]);

  // Reviews first, then plain logs; each newest first.
  const friendsSorted = useMemo(
    () => [...friendLogs.filter((e) => e.review.trim()), ...friendLogs.filter((e) => !e.review.trim())],
    [friendLogs],
  );
  const shown = showAll ? friendsSorted : friendsSorted.slice(0, FRIEND_REVIEWS_SHOWN);

  if (!friendLogs.length) return null;
  return (
    <View testID="friend-reviews">
      {heading ? <SectionHeader title="Friends" /> : null}
      {shown.map((entry) => (
        <ReviewCard key={`${entry.uid}/${entry.id}`} entry={entry} author={social.friend(entry.uid)?.profile ?? null} />
      ))}
      {friendsSorted.length > shown.length ? (
        <Button title={`Show all ${friendsSorted.length}`} variant="quiet" onPress={() => setShowAll(true)} style={{ alignSelf: "flex-start" }} />
      ) : null}
    </View>
  );
}
