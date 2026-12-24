import MaterialIcons from "@/src/components/ui/icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Poster } from "@/src/components/movies/Poster";
import { AppText } from "@/src/components/ui/AppText";
import { Avatar } from "@/src/components/ui/Avatar";
import { LinkPressable, TextLink } from "@/src/components/ui/LinkPressable";
import { useSocial } from "@/src/context/SocialContext";
import { useTheme } from "@/src/context/ThemeContext";
import type { DiaryEntry, Profile } from "@/src/data/types";
import { withoutBlocked } from "@/src/lib/blocking";
import { dayLabel, parseIsoDay, reviewExcerpt } from "@/src/lib/diary";
import { radius, spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";
import { StarText } from "./Stars";

export const entryHref = (uid: string, id: string) => `/log/${encodeURIComponent(uid)}/${encodeURIComponent(id)}`;
export const userHref = (uid: string) => `/user/${encodeURIComponent(uid)}`;
export const movieHref = (movieId: number) => `/movie/${movieId}`;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The heart, rewatch and review marks after a log's rating. */
export function EntryMarks({ entry, size = 15 }: { entry: Pick<DiaryEntry, "liked" | "rewatch" | "review">; size?: number }) {
  const { colors } = useTheme();
  return (
    <View style={styles.marks}>
      {entry.liked ? <MaterialIcons name="favorite" size={size} color={colors.danger} accessibilityLabel="Liked" /> : null}
      {entry.rewatch ? <MaterialIcons name="replay" size={size} color={colors.textMuted} accessibilityLabel="Rewatch" /> : null}
      {entry.review.trim() ? <MaterialIcons name="notes" size={size} color={colors.textMuted} accessibilityLabel="Has a review" /> : null}
    </View>
  );
}

/**
 * One line of a diary, Letterboxd style: the day, the film, its rating and
 * marks. `film={false}` leaves the film out (on the film's own page) and
 * shows the full date instead.
 */
export function DiaryRow({ entry, film = true, testID }: { entry: DiaryEntry; film?: boolean; testID?: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  const day = parseIsoDay(entry.watchedOn);
  const open = () => router.push({ pathname: "/log/[uid]/[id]", params: { uid: entry.uid, id: entry.id } });
  return (
    <LinkPressable
      href={entryHref(entry.uid, entry.id)}
      onPress={open}
      accessibilityLabel={`${entry.title}, watched ${dayLabel(entry.watchedOn)}`}
      testID={testID ?? `diary-row-${entry.id}`}
      style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => [
        styles.row,
        { borderBottomColor: colors.border, backgroundColor: hovered || pressed ? colors.surfaceAlt : "transparent" },
      ]}
    >
      {film ? (
        <>
          <View style={styles.day}>
            <AppText style={[styles.dayNumber, { color: colors.textStrong }]}>{day ? day.getDate() : "?"}</AppText>
            <AppText variant="caption">{day ? WEEKDAYS[day.getDay()] : ""}</AppText>
          </View>
          <View style={{ width: 40 }}>
            <Poster path={entry.posterPath} title={entry.title} size="w92" />
          </View>
        </>
      ) : null}
      <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
        {film ? (
          <AppText variant="subtitle" numberOfLines={1}>
            {entry.title}
            {entry.year ? <AppText variant="caption"> {entry.year}</AppText> : null}
          </AppText>
        ) : (
          <AppText variant="label">{dayLabel(entry.watchedOn)}</AppText>
        )}
        <View style={styles.meta}>
          {entry.rating ? <StarText rating={entry.rating} /> : null}
          <EntryMarks entry={entry} />
          {entry.visibility === "private" ? <MaterialIcons name="lock-outline" size={14} color={colors.textMuted} accessibilityLabel="Only you" /> : null}
        </View>
        {!film && entry.review.trim() ? (
          <AppText variant="muted" numberOfLines={3}>
            {entry.spoilers ? "Contains spoilers." : reviewExcerpt(entry.review, 220)}
          </AppText>
        ) : null}
      </View>
      <MaterialIcons name="chevron-right" size={20} color={colors.textMuted} />
    </LinkPressable>
  );
}

/** A review's text; spoilers stay hidden until asked for. */
export function ReviewText({ entry, excerpt }: { entry: Pick<DiaryEntry, "review" | "spoilers">; excerpt?: number }) {
  const { colors } = useTheme();
  const [shown, setShown] = useState(false);
  if (!entry.review.trim()) return null;
  if (entry.spoilers && !shown) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => setShown(true)}
        testID="show-spoilers"
        style={[styles.spoiler, { borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
      >
        <MaterialIcons name="visibility-off" size={16} color={colors.textMuted} />
        <AppText variant="muted" style={{ flex: 1 }}>
          This review contains spoilers.
        </AppText>
        <AppText variant="label" color={colors.primary}>
          Show
        </AppText>
      </Pressable>
    );
  }
  const text = excerpt ? reviewExcerpt(entry.review, excerpt) : entry.review;
  return (
    <View style={{ gap: 12 }}>
      {text.split(/\n{2,}/).map((paragraph, i) => (
        <AppText key={i} style={styles.review}>
          {paragraph}
        </AppText>
      ))}
    </View>
  );
}

/**
 * A log with its review, by someone: for a film's page and feeds. The
 * name opens their profile; "Read more" and the date open the entry.
 */
export function ReviewCard({
  entry,
  author,
  film,
  testID,
}: {
  entry: DiaryEntry;
  author: Pick<Profile, "displayName" | "avatarColor"> | null;
  /** Shows the film (in feeds); a film's own page leaves it out. */
  film?: boolean;
  testID?: string;
}) {
  const { colors } = useTheme();
  const { blocked } = useSocial();
  const router = useRouter();
  const name = author?.displayName ?? "Someone";
  const open = () => router.push({ pathname: "/log/[uid]/[id]", params: { uid: entry.uid, id: entry.id } });
  // People I've blocked aren't counted, as they aren't in the entry's "Liked by".
  const likes = withoutBlocked(Object.keys(entry.likes), (liker) => liker, blocked).length;
  const long = entry.review.length > 400;
  return (
    <View style={[styles.card, { borderColor: colors.border }]} testID={testID ?? `review-${entry.id}`}>
      {film ? (
        <LinkPressable href={entryHref(entry.uid, entry.id)} onPress={open} style={{ width: 56 }} accessibilityLabel={entry.title}>
          <Poster path={entry.posterPath} title={entry.title} size="w154" />
        </LinkPressable>
      ) : null}
      <View style={{ flex: 1, gap: 8, minWidth: 0 }}>
        <View style={styles.byline}>
          <Avatar name={name} color={author?.avatarColor} size={22} />
          <AppText variant="muted" style={{ flexShrink: 1 }}>
            {entry.review.trim() ? "Review by " : "Watched by "}
            <AppText variant="label">
              <TextLink href={userHref(entry.uid)} onPress={() => router.push({ pathname: "/user/[uid]", params: { uid: entry.uid } })}>
                {name}
              </TextLink>
            </AppText>
          </AppText>
          {entry.rating ? <StarText rating={entry.rating} /> : null}
          <EntryMarks entry={{ ...entry, review: "" }} />
        </View>
        {film ? (
          <AppText variant="heading" numberOfLines={2}>
            <TextLink href={entryHref(entry.uid, entry.id)} onPress={open} style={{ textDecorationLine: "none" }}>
              {entry.title}
            </TextLink>
            {entry.year ? <AppText variant="caption"> {entry.year}</AppText> : null}
          </AppText>
        ) : null}
        <AppText variant="caption">
          <TextLink href={entryHref(entry.uid, entry.id)} onPress={open} testID={`open-entry-${entry.id}`}>
            {entry.rewatch ? "Rewatched" : "Watched"} {dayLabel(entry.watchedOn)}
          </TextLink>
        </AppText>
        <ReviewText entry={entry} excerpt={long ? 400 : undefined} />
        <View style={styles.meta}>
          {long && !entry.spoilers ? (
            <AppText variant="label">
              <TextLink href={entryHref(entry.uid, entry.id)} onPress={open}>
                Read more
              </TextLink>
            </AppText>
          ) : null}
          {likes ? (
            <View style={styles.marks}>
              <MaterialIcons name="favorite" size={13} color={colors.textMuted} />
              <AppText variant="caption">{likes === 1 ? "1 like" : `${likes} likes`}</AppText>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
  },
  day: { width: 34, alignItems: "center" },
  dayNumber: { fontFamily: fonts.display, fontSize: 24, lineHeight: 26 },
  meta: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  marks: { flexDirection: "row", alignItems: "center", gap: 4 },
  spoiler: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  review: { fontSize: 16, lineHeight: 25 },
  card: { flexDirection: "row", gap: spacing.md, paddingVertical: spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
  byline: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
});
