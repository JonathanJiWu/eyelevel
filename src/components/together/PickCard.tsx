import React from "react";
import { StyleSheet, View } from "react-native";
import { Poster } from "@/src/components/movies/Poster";
import { StreamingBadge } from "@/src/components/movies/StreamingBadge";
import { AppText } from "@/src/components/ui/AppText";
import { Button, IconButton } from "@/src/components/ui/Button";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { useTheme } from "@/src/context/ThemeContext";
import { formatRuntime } from "@/src/lib/text";
import type { GroupFilm } from "@/src/lib/together";
import { radius, spacing } from "@/src/theme/colors";
import type { FilmFacts, WatchAvailability } from "@/src/types/movies";

/** Tonight's pick for the group: the film, why, where to watch it, and another go. */
export function PickCard({
  film,
  facts,
  offers,
  services,
  who,
  saved,
  saving,
  onOpen,
  onSave,
  onAgain,
  onClose,
  canPickAgain,
}: {
  film: GroupFilm;
  facts: FilmFacts | null | undefined;
  offers: WatchAvailability | null | undefined;
  services: number[];
  /** e.g. "You and Ana want it". */
  who: string;
  saved: boolean;
  saving: boolean;
  onOpen: () => void;
  onSave: () => void;
  onAgain: () => void;
  onClose: () => void;
  canPickAgain: boolean;
}) {
  const { colors } = useTheme();
  const details = [film.year, formatRuntime(facts?.runtime), facts?.voteAverage ? `★ ${facts.voteAverage.toFixed(1)} TMDB` : null].filter(Boolean).join(" · ");
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.primary }]} testID="together-pick" accessibilityLiveRegion="polite">
      <LinkPressable href={`/movie/${film.id}`} accessibilityLabel={film.title} onPress={onOpen} style={styles.poster}>
        <Poster path={film.posterPath} title={film.title} />
      </LinkPressable>
      <View style={styles.body}>
        <View style={styles.top}>
          <AppText variant="eyebrow" color={colors.primary} style={{ flex: 1 }}>
            Tonight’s pick
          </AppText>
          <IconButton icon="close" label="Close the pick" onPress={onClose} size={20} testID="pick-close" />
        </View>
        <AppText variant="title" numberOfLines={2} testID="pick-title">
          {film.title}
        </AppText>
        {details ? <AppText variant="caption">{details}</AppText> : null}
        <AppText variant="muted">{who}</AppText>
        {services.length ? <StreamingBadge offers={offers} services={services} /> : null}
        <View style={styles.actions}>
          <Button title="Open film" size="sm" icon="movie" onPress={onOpen} testID="pick-open" />
          {!saved ? <Button title="Add to watchlist" size="sm" variant="secondary" icon="bookmark-add" loading={saving} onPress={onSave} testID="pick-save" /> : null}
          {canPickAgain ? <Button title="Pick again" size="sm" variant="ghost" icon="casino" onPress={onAgain} testID="pick-again" /> : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", gap: spacing.lg, padding: spacing.lg, borderRadius: radius.lg, borderWidth: 1 },
  poster: { width: 110 },
  body: { flex: 1, gap: 6, minWidth: 0 },
  top: { flexDirection: "row", alignItems: "center" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.sm },
});
