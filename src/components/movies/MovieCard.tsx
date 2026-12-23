import MaterialIcons from "@/src/components/ui/icons";
import React, { memo } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { useTheme } from "@/src/context/ThemeContext";
import { radius } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";
import { Poster } from "./Poster";
import { ScoreBadge } from "./RatingStars";

export interface CardMovie {
  id: number;
  title: string;
  posterPath: string | null;
  year: number | null;
  voteAverage?: number;
}

export interface MovieCardProps {
  movie: CardMovie;
  width: number;
  onPress: () => void;
  saved?: boolean;
  busy?: boolean;
  onQuickAdd?: () => void;
  /** Optional line under the title, e.g. "Saved by 3 friends". */
  footnote?: string;
  /** Shown after the year, e.g. a running time: "2010 · 2h 28m". */
  detail?: string;
  /** More under the footnote, e.g. where it streams. */
  extra?: React.ReactNode;
  badge?: React.ReactNode;
}

function MovieCardBase({ movie, width, onPress, saved, busy, onQuickAdd, footnote, detail, extra, badge }: MovieCardProps) {
  const { colors } = useTheme();
  return (
    <View style={{ width }} testID={`movie-card-${movie.id}`}>
      <LinkPressable
        href={`/movie/${movie.id}`}
        accessibilityLabel={`${movie.title}${movie.year ? `, ${movie.year}` : ""}`}
        onPress={onPress}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          { opacity: pressed ? 0.85 : 1, transform: [{ scale: hovered ? 1.02 : 1 }] },
        ]}
      >
        <View>
          <Poster path={movie.posterPath} title={movie.title} />
          <View style={[styles.topRow, { pointerEvents: "none" }]}>
            {movie.voteAverage ? <ScoreBadge score={movie.voteAverage} /> : <View />}
          </View>
          {badge ? <View style={styles.bottomLeft}>{badge}</View> : null}
        </View>
        <AppText numberOfLines={2} style={[styles.title, { color: colors.textStrong }]}>
          {movie.title}
        </AppText>
        <AppText variant="caption">
          {movie.year ?? "—"}
          {detail ? ` · ${detail}` : ""}
        </AppText>
        {footnote ? (
          <AppText variant="muted" numberOfLines={1}>
            {footnote}
          </AppText>
        ) : null}
        {extra}
      </LinkPressable>
      {onQuickAdd ? (
        <Pressable
          testID={`quick-add-${movie.id}`}
          accessibilityRole="button"
          accessibilityLabel={saved ? `${movie.title} is in your lists. Edit lists` : `Add ${movie.title} to watchlist`}
          onPress={onQuickAdd}
          disabled={busy}
          style={styles.quickAdd}
        >
          <View style={[styles.quickAddFace, { backgroundColor: saved ? colors.primary : "rgba(14,13,11,0.72)" }]}>
            {busy ? (
              <ActivityIndicator size="small" color={saved ? colors.primaryText : "#F6F0E4"} />
            ) : (
              <MaterialIcons name={saved ? "bookmark-added" : "bookmark-add"} size={20} color={saved ? colors.primaryText : "#F6F0E4"} />
            )}
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

export const MovieCard = memo(MovieCardBase);

const styles = StyleSheet.create({
  topRow: { position: "absolute", top: 6, left: 6, right: 44, flexDirection: "row" },
  bottomLeft: { position: "absolute", bottom: 6, left: 6 },
  title: { marginTop: 8, fontFamily: fonts.display, fontSize: 18, lineHeight: 21 },
  // A 44 × 44 target (the web ignores hitSlop) round the 34 px button, which stays 6 px in from the poster's corner.
  quickAdd: {
    position: "absolute",
    top: 1,
    right: 1,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  quickAddFace: { width: 34, height: 34, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
});
