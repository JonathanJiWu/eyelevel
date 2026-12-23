/** Recent activity: the last 5 lines of your log, and Show all for the rest. */
import { limit, onSnapshot, orderBy, query } from "@/src/lib/firestore";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Card, SectionHeader } from "@/src/components/ui/Layout";
import { TextLink } from "@/src/components/ui/LinkPressable";
import { Notice } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { refs, toActivity } from "@/src/data/refs";
import type { Activity } from "@/src/data/types";
import { friendlyError } from "@/src/lib/errors";
import { getFirebase } from "@/src/lib/firebase";
import { starText } from "@/src/lib/ratings";
import { spacing } from "@/src/theme/colors";

const SHOWN = 5;

/** One line of the activity log, with the movie and the list (while it exists) as links. */
function ActivityText({ activity: a }: { activity: Activity }) {
  const router = useRouter();
  const library = useLibrary();
  const movieId = a.movieId;
  const movie = movieId ? (
    <TextLink href={`/movie/${movieId}`} onPress={() => router.push({ pathname: "/movie/[id]", params: { id: String(movieId) } })}>
      {a.title ?? "a movie"}
    </TextLink>
  ) : (
    (a.title ?? "a movie")
  );
  const listId = a.listId;
  const listLink = (fallback: string) =>
    listId && library.lists.some((l) => l.id === listId) ? (
      <TextLink href={`/list/${encodeURIComponent(listId)}`} onPress={() => router.push({ pathname: "/list/[id]", params: { id: listId } })}>
        {a.listName ?? fallback}
      </TextLink>
    ) : (
      (a.listName ?? fallback)
    );
  switch (a.type) {
    case "added":
      return <>Added {movie} to {listLink("a list")}</>;
    case "removed":
      return <>Removed {movie} from {listLink("a list")}</>;
    case "rated":
      return <>Rated {movie} {starText(a.rating)}</>;
    case "unrated":
      return <>Cleared your rating for {movie}</>;
    case "watched":
      return <>Watched {movie}</>;
    case "unwatched":
      return <>Marked {movie} as not watched</>;
    case "liked":
      return <>Liked {movie}</>;
    case "unliked":
      return <>Stopped liking {movie}</>;
    case "logged":
      return (
        <>
          Logged {movie}
          {a.rating ? ` ${starText(a.rating)}` : ""}
        </>
      );
    case "imported":
      return <>Imported {a.count === 1 ? "1 film" : `${a.count ?? 0} films`}{a.title ? ` from ${a.title}` : ""}</>;
    case "list_created":
      return <>Created the list {listLink("")}</>;
    case "list_updated":
      return <>Updated the list {listLink("")}</>;
    case "list_deleted":
      return <>Deleted the list {a.listName ?? ""}</>;
    case "friend_added":
      return <>Made a new friend</>;
  }
}

export function ActivitySection() {
  const { user } = useAuth();
  const [items, setItems] = useState<Activity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (!user) return;
    const q = query(refs.activity(getFirebase().db, user.uid), orderBy("createdAt", "desc"), limit(15));
    return onSnapshot(
      q,
      (snap) => setItems(snap.docs.map(toActivity).filter((a): a is Activity => a !== null)),
      (e) => setError(friendlyError(e, "Couldn't load your activity.")),
    );
  }, [user]);
  const shown = all ? items : items?.slice(0, SHOWN);
  return (
    <View testID="activity">
      <SectionHeader title="Recent activity" subtitle="Only you can see this." />
      <Card>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {items === null && !error ? <AppText variant="muted">Loading…</AppText> : null}
        {items?.length === 0 ? <AppText variant="muted">Nothing yet — start by saving a movie.</AppText> : null}
        {shown?.map((a) => (
          <View key={a.id} style={styles.activityRow} testID="activity-item">
            <AppText style={{ flex: 1 }}>
              <ActivityText activity={a} />
            </AppText>
            <AppText variant="caption">{a.createdAt ? a.createdAt.toDate().toLocaleDateString() : "just now"}</AppText>
          </View>
        ))}
        {!all && items && items.length > SHOWN ? (
          <Button title="Show all" variant="quiet" onPress={() => setAll(true)} style={{ alignSelf: "flex-start", marginTop: spacing.sm }} testID="activity-show-all" />
        ) : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  activityRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 6 },
});
