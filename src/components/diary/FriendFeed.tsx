import MaterialIcons from "@/src/components/ui/icons";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Poster } from "@/src/components/movies/Poster";
import { AppText } from "@/src/components/ui/AppText";
import { Avatar } from "@/src/components/ui/Avatar";
import { Button } from "@/src/components/ui/Button";
import { LinkPressable, TextLink } from "@/src/components/ui/LinkPressable";
import { EmptyState, LoadingState } from "@/src/components/ui/States";
import { useSocial, type FriendInfo } from "@/src/context/SocialContext";
import { useTheme } from "@/src/context/ThemeContext";
import type { FeedEvent } from "@/src/data/types";
import { feedDay, groupListedRuns, mergeFeeds, timeAgo, type FeedItem, type FeedRow as FeedRowData } from "@/src/lib/feed";
import { radius, spacing } from "@/src/theme/colors";
import { entryHref, movieHref, userHref } from "./EntryViews";
import { StarText } from "./Stars";
import { useNow } from "@/src/hooks/useNow";

const PAGE = 40;

/** What friends have been watching, newest first, by day. */
export function FriendFeed({ onFindFriends }: { onFindFriends: () => void }) {
  const social = useSocial();
  const [shown, setShown] = useState(PAGE);
  const items = useMemo(() => mergeFeeds(social.friends.map((f) => ({ uid: f.uid, events: f.feed }))), [social.friends]);
  const loading = social.friends.some((f) => !f.feedLoaded) && items.length === 0;

  const now = useNow();
  const days = useMemo(() => {
    const groups: { day: string; rows: FeedRowData[] }[] = [];
    for (const row of groupListedRuns(items.slice(0, shown), now)) {
      const at = row.kind === "listed" ? row.events[0].at : row.item.event.at;
      const day = feedDay(at, now);
      const last = groups[groups.length - 1];
      if (last && last.day === day) last.rows.push(row);
      else groups.push({ day, rows: [row] });
    }
    return groups;
  }, [items, shown, now]);

  if (!social.friends.length) {
    return (
      <EmptyState
        icon="dynamic-feed"
        title="Your feed is quiet"
        message="Add friends to see what they watch, rate and review, as it happens."
        actionLabel="Find friends"
        onAction={onFindFriends}
        testID="feed-no-friends"
      />
    );
  }
  if (loading) return <LoadingState label="Loading activity…" />;
  if (!items.length) {
    return (
      <EmptyState
        icon="dynamic-feed"
        title="Nothing yet"
        message="When your friends log, rate, like or list films, it shows up here."
        testID="feed-empty"
      />
    );
  }
  return (
    <View style={{ gap: spacing.lg }} testID="friend-feed">
      {days.map((group) => (
        <View key={group.day} style={{ gap: 4 }}>
          <AppText variant="eyebrow" style={{ marginBottom: 4 }}>
            {group.day}
          </AppText>
          {group.rows.map((row) =>
            row.kind === "listed" ? (
              <ListedRun key={`${row.uid}/${row.events[0].id}`} row={row} friend={social.friend(row.uid)} />
            ) : (
              <FeedRow key={`${row.item.uid}/${row.item.event.id}`} item={row.item} friend={social.friend(row.item.uid)} />
            ),
          )}
        </View>
      ))}
      {items.length > shown ? <Button title="Show more" variant="secondary" onPress={() => setShown((n) => n + PAGE)} testID="feed-more" style={{ alignSelf: "center" }} /> : null}
    </View>
  );
}

function verb(event: FeedEvent): string {
  switch (event.type) {
    case "log":
      return event.review ? "reviewed" : event.rewatch ? "rewatched" : "watched";
    case "watched":
      return "watched";
    case "rated":
      return "rated";
    case "liked":
      return "liked";
    case "listed":
      return "added";
    case "imported":
      return "imported";
  }
}

/** A friend's run of adds to one list, as one item: "Sam added 3 films to Favourites", with the films' posters. */
function ListedRun({ row, friend }: { row: Extract<FeedRowData, { kind: "listed" }>; friend: FriendInfo | undefined }) {
  const { colors } = useTheme();
  const router = useRouter();
  const { uid, listId, listName, events } = row;
  const name = friend?.profile?.displayName ?? "A friend";
  const listHref = `/shared/${encodeURIComponent(uid)}/${encodeURIComponent(listId)}`;
  return (
    <View style={[styles.row, { borderBottomColor: colors.border }]} testID="feed-listed-run">
      <Avatar name={name} color={friend?.profile?.avatarColor} size={30} />
      <View style={{ flex: 1, gap: spacing.sm, minWidth: 0 }}>
        <AppText variant="muted" color={colors.text}>
          <AppText variant="label">
            <TextLink hoverUnderline href={userHref(uid)} onPress={() => router.push({ pathname: "/user/[uid]", params: { uid } })}>
              {name}
            </TextLink>
          </AppText>
          {` added ${events.length} films to `}
          <AppText variant="label">
            <TextLink hoverUnderline href={listHref} onPress={() => router.push({ pathname: "/shared/[uid]/[listId]", params: { uid, listId } })}>
              {listName}
            </TextLink>
          </AppText>
        </AppText>
        <View style={styles.posters}>
          {events.slice(0, 5).map((event) =>
            event.movieId ? (
              <LinkPressable
                key={event.id}
                href={movieHref(event.movieId)}
                onPress={() => router.push({ pathname: "/movie/[id]", params: { id: String(event.movieId) } })}
                style={{ width: 44 }}
                accessibilityLabel={event.title ?? "a film"}
              >
                <Poster path={event.posterPath} title={event.title ?? "a film"} size="w92" />
              </LinkPressable>
            ) : null,
          )}
        </View>
        <AppText variant="caption">{timeAgo(events[0].at)}</AppText>
      </View>
    </View>
  );
}

function FeedRow({ item, friend }: { item: FeedItem; friend: FriendInfo | undefined }) {
  const { colors } = useTheme();
  const router = useRouter();
  const { uid, event } = item;
  const name = friend?.profile?.displayName ?? "A friend";
  const openUser = () => router.push({ pathname: "/user/[uid]", params: { uid } });
  const openFilm = () => event.movieId && router.push({ pathname: "/movie/[id]", params: { id: String(event.movieId) } });
  const openEntry = () => event.entryId && router.push({ pathname: "/log/[uid]/[id]", params: { uid, id: event.entryId } });
  const entry = event.type === "log" && event.entryId ? entryHref(uid, event.entryId) : null;
  const title = event.title ?? "a film";

  return (
    <View style={[styles.row, { borderBottomColor: colors.border }]} testID={`feed-${event.type}-${event.movieId ?? event.id}`}>
      <Avatar name={name} color={friend?.profile?.avatarColor} size={30} />
      <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
        <AppText variant="muted" color={colors.text}>
          <AppText variant="label">
            <TextLink hoverUnderline href={userHref(uid)} onPress={openUser}>
              {name}
            </TextLink>
          </AppText>{" "}
          {verb(event)}{" "}
          {event.type === "imported" ? (
            `${event.count ?? 0} film${event.count === 1 ? "" : "s"} from ${event.source === "imdb" ? "IMDb" : "Letterboxd"}`
          ) : (
            <AppText variant="label">
              <TextLink hoverUnderline href={entry ?? movieHref(event.movieId ?? 0)} onPress={entry ? openEntry : openFilm}>
                {title}
              </TextLink>
            </AppText>
          )}
          {event.type === "listed" && event.listName ? (
            <>
              {" to "}
              <AppText variant="label">
                <TextLink
                  hoverUnderline
                  href={`/shared/${encodeURIComponent(uid)}/${encodeURIComponent(event.listId ?? "")}`}
                  onPress={() => router.push({ pathname: "/shared/[uid]/[listId]", params: { uid, listId: event.listId ?? "" } })}
                >
                  {event.listName}
                </TextLink>
              </AppText>
            </>
          ) : null}
        </AppText>
        {event.type === "log" || event.type === "rated" ? (
          <View style={styles.marks}>
            {event.rating ? <StarText rating={event.rating} /> : null}
            {event.liked ? <MaterialIcons name="favorite" size={14} color={colors.danger} accessibilityLabel="Liked" /> : null}
            {event.type === "log" && event.rewatch ? <MaterialIcons name="replay" size={14} color={colors.textMuted} accessibilityLabel="Rewatch" /> : null}
          </View>
        ) : null}
        {event.type === "log" && event.review ? (
          <AppText variant="muted" numberOfLines={4} style={{ fontStyle: event.spoilers ? "italic" : "normal" }}>
            {event.spoilers ? "This review contains spoilers." : event.review}
          </AppText>
        ) : null}
        <AppText variant="caption">
          {timeAgo(event.at)}
          {entry ? (
            <>
              {" · "}
              <TextLink href={entry} onPress={openEntry} testID={`feed-open-${event.entryId}`}>
                {event.review ? "Read and reply" : "Reply"}
              </TextLink>
            </>
          ) : null}
        </AppText>
      </View>
      {event.movieId ? (
        <LinkPressable href={entry ?? movieHref(event.movieId)} onPress={entry ? openEntry : openFilm} style={{ width: 44 }} accessibilityLabel={title}>
          <Poster path={event.posterPath} title={title} size="w92" />
        </LinkPressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderRadius: radius.sm },
  posters: { flexDirection: "row", gap: spacing.sm },
  marks: { flexDirection: "row", alignItems: "center", gap: 8 },
});
