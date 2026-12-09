/** Small pieces shared by the Editor's Choice shelf, list pages and editor. */
import { LinearGradient } from "expo-linear-gradient";
import React, { useMemo } from "react";
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Poster } from "@/src/components/movies/Poster";
import { AppText } from "@/src/components/ui/AppText";
import { useLibrary } from "@/src/context/LibraryContext";
import { useTheme } from "@/src/context/ThemeContext";
import type { EditorialContent } from "@/src/data/types";
import { allFilms, countFilms, coverFilm, hasChapters, periodSpan, type ListStatus } from "@/src/lib/editorial";
import { tmdbImage, type BackdropSize } from "@/src/lib/images";
import { radius } from "@/src/theme/colors";

/** "69 films · 7 chapters · 1918–1950s". */
export function listMeta(list: Pick<EditorialContent, "sections">): string {
  const films = countFilms(list);
  const chapters = hasChapters(list) ? list.sections.length : 0;
  return [`${films} ${films === 1 ? "film" : "films"}`, chapters > 1 ? `${chapters} chapters` : null, periodSpan(list)].filter(Boolean).join(" · ");
}

/** How many of a list's films the signed-in viewer has marked as watched. */
export function useSeenCount(list: Pick<EditorialContent, "sections">): number {
  const library = useLibrary();
  return useMemo(() => {
    const watched = new Set(library.library.filter((e) => e.watched).map((e) => e.movieId));
    return allFilms(list).filter((f) => watched.has(f.movieId)).length;
  }, [list, library.library]);
}

export function SeenProgress({ seen, total, testID }: { seen: number; total: number; testID?: string }) {
  const { colors } = useTheme();
  const share = total ? Math.min(1, seen / total) : 0;
  return (
    <View
      style={{ gap: 6 }}
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityLabel={`Seen ${seen} of ${total}`}
      {...({ "aria-valuemin": 0, "aria-valuemax": total, "aria-valuenow": seen } as object)}
    >
      <AppText variant="caption" color={seen ? colors.text : colors.textMuted}>
        {seen === total && total > 0 ? `All ${total} seen` : seen ? `Seen ${seen} of ${total}` : `None of the ${total} seen yet`}
      </AppText>
      <View style={[styles.track, { backgroundColor: colors.surfaceAlt }]}>
        <View style={[styles.fill, { width: `${Math.round(share * 100)}%`, backgroundColor: colors.primary }]} />
      </View>
    </View>
  );
}

const STATUS: Record<ListStatus, { label: string; tone: "muted" | "success" | "warning" }> = {
  draft: { label: "Draft", tone: "muted" },
  published: { label: "Published", tone: "success" },
  changed: { label: "Unpublished changes", tone: "warning" },
};

/** Draft / Published / Unpublished changes, for the editor portal. */
export function StatusPill({ status, testID }: { status: ListStatus; testID?: string }) {
  const { colors } = useTheme();
  const { label, tone } = STATUS[status];
  const color = tone === "success" ? colors.success : tone === "warning" ? colors.warning : colors.textMuted;
  const background = tone === "success" ? colors.successSoft : tone === "warning" ? colors.primarySoft : colors.surfaceAlt;
  return (
    <View style={[styles.pill, { backgroundColor: background }]} testID={testID}>
      <AppText variant="caption" color={color} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

/**
 * The list's cover: its cover film's backdrop, fading into `fadeTo` (a theme
 * color) at the bottom or the left edge. Falls back to a strip of posters.
 */
export function ListCover({
  list,
  size = "w780",
  fade = "bottom",
  fadeTo,
  style,
}: {
  list: Pick<EditorialContent, "sections" | "coverMovieId">;
  size?: BackdropSize;
  fade?: "bottom" | "left" | "none";
  fadeTo: string;
  style?: StyleProp<ViewStyle>;
}) {
  const cover = coverFilm(list);
  const uri = tmdbImage(cover?.backdropPath, size);
  const posters = useMemo(() => allFilms(list).slice(0, 5), [list]);
  return (
    <View style={[styles.cover, style]}>
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors accessibilityLabel={cover ? `${cover.title} still` : undefined} />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.posterStrip]}>
          {posters.map((f) => (
            <View key={f.movieId} style={{ flex: 1 }}>
              <Poster path={f.posterPath} title={f.title} size="w185" rounded={false} fill />
            </View>
          ))}
        </View>
      )}
      {fade !== "none" ? (
        <LinearGradient
          colors={fade === "bottom" ? [`${fadeTo}00`, `${fadeTo}00`, `${fadeTo}E6`, fadeTo] : [fadeTo, `${fadeTo}F2`, `${fadeTo}66`, `${fadeTo}00`]}
          locations={fade === "bottom" ? [0, 0.45, 0.88, 1] : [0, 0.3, 0.7, 1]}
          start={{ x: 0, y: 0 }}
          end={fade === "bottom" ? { x: 0, y: 1 } : { x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.sm, alignSelf: "flex-start" },
  track: { height: 4, borderRadius: radius.pill, overflow: "hidden" },
  fill: { height: 4, borderRadius: radius.pill },
  cover: { overflow: "hidden" },
  posterStrip: { flexDirection: "row" },
});
