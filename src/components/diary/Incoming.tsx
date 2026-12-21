import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Avatar } from "@/src/components/ui/Avatar";
import { TextLink } from "@/src/components/ui/LinkPressable";
import { EmptyState, LoadingState, Notice } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useSocial } from "@/src/context/SocialContext";
import { useTheme } from "@/src/context/ThemeContext";
import { getEntry, subscribeIncomingComments, subscribeLikedEntries } from "@/src/data/diary";
import type { DiaryComment, DiaryEntry } from "@/src/data/types";
import { useProfiles } from "@/src/hooks/useProfiles";
import { withoutBlocked } from "@/src/lib/blocking";
import { timeAgo } from "@/src/lib/feed";
import { getFirebase } from "@/src/lib/firebase";
import { spacing } from "@/src/theme/colors";
import { entryHref, userHref } from "./EntryViews";
import { useNow } from "@/src/hooks/useNow";

type Item =
  | { kind: "like"; at: number; who: string; entry: Pick<DiaryEntry, "id" | "title"> }
  | { kind: "comment"; at: number; who: string; entryId: string; text: string };

/** Likes and comments on your logs, newest first. */
export function Incoming() {
  const { user } = useAuth();
  const library = useLibrary();
  const social = useSocial();
  const router = useRouter();
  const { colors } = useTheme();
  const me = user?.uid ?? null;
  const [comments, setComments] = useState<DiaryComment[] | null>(null);
  const [liked, setLiked] = useState<DiaryEntry[] | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const blocked = library.feedStatus === "blocked";

  useEffect(() => {
    if (!me || blocked) return;
    const { db } = getFirebase();
    const unsubs = [
      subscribeIncomingComments(db, me, 30, setComments, () => {
        setComments([]);
        setFailed(true);
      }),
      subscribeLikedEntries(db, me, 20, setLiked, () => {
        setLiked([]);
        setFailed(true);
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, [me, blocked]);

  // The films the comments are about (each of your entries read once).
  const missing = useMemo(
    () => Array.from(new Set((comments ?? []).map((c) => c.entryId).filter((id) => !(id in titles) && !(liked ?? []).some((e) => e.id === id)))),
    [comments, liked, titles],
  );
  useEffect(() => {
    if (!me || !missing.length) return;
    let cancelled = false;
    const { db } = getFirebase();
    Promise.all(missing.map((id) => getEntry(db, me, id).catch(() => null))).then((entries) => {
      if (cancelled) return;
      setTitles((current) => {
        const next = { ...current };
        missing.forEach((id, i) => (next[id] = entries[i]?.title ?? "a deleted log"));
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [me, missing]);

  const now = useNow();
  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const entry of liked ?? []) {
      for (const [who, at] of Object.entries(entry.likes)) if (who !== me) out.push({ kind: "like", at, who, entry });
    }
    for (const c of comments ?? []) out.push({ kind: "comment", at: c.createdAt?.toMillis() ?? now, who: c.author, entryId: c.entryId, text: c.text });
    return withoutBlocked(out, (i) => i.who, social.blocked)
      .sort((a, b) => b.at - a.at)
      .slice(0, 50);
  }, [liked, comments, me, now, social.blocked]);
  const people = useProfiles(items.map((i) => i.who));

  if (blocked) return <Notice>Likes and comments aren’t available yet. Please check back later.</Notice>;
  if (comments === null || liked === null) return <LoadingState label="Loading…" />;
  if (!items.length) {
    return (
      <View style={{ gap: spacing.md }}>
        {failed ? <Notice tone="warning">Some of this couldn’t be loaded. Please try again later.</Notice> : null}
        <EmptyState icon="forum" title="No likes or comments yet" message="When friends like or comment on the films you log, you’ll see it here." testID="incoming-empty" />
      </View>
    );
  }
  const titleOf = (entryId: string) => (liked ?? []).find((e) => e.id === entryId)?.title ?? titles[entryId] ?? "your log";
  return (
    <View testID="incoming">
      {items.map((item) => {
        const person = people[item.who];
        const name = person?.displayName ?? "Someone";
        const entryId = item.kind === "like" ? item.entry.id : item.entryId;
        const title = item.kind === "like" ? item.entry.title : titleOf(item.entryId);
        const open = () => me && router.push({ pathname: "/log/[uid]/[id]", params: { uid: me, id: entryId } });
        return (
          <View key={`${item.kind}-${item.who}-${entryId}-${item.at}`} style={[styles.row, { borderBottomColor: colors.border }]} testID={`incoming-${item.kind}`}>
            <Avatar name={name} color={person?.avatarColor} size={30} />
            <View style={{ flex: 1, gap: 3 }}>
              <AppText variant="muted" color={colors.text}>
                <AppText variant="label">
                  <TextLink href={userHref(item.who)} onPress={() => router.push({ pathname: "/user/[uid]", params: { uid: item.who } })}>
                    {name}
                  </TextLink>
                </AppText>
                {item.kind === "like" ? " liked your log of " : " commented on your log of "}
                <AppText variant="label">
                  <TextLink href={me ? entryHref(me, entryId) : "#"} onPress={open}>
                    {title}
                  </TextLink>
                </AppText>
              </AppText>
              {item.kind === "comment" ? (
                <AppText numberOfLines={3} style={{ fontStyle: "italic" }}>
                  “{item.text}”
                </AppText>
              ) : null}
              <AppText variant="caption">{timeAgo(item.at)}</AppText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth },
});
