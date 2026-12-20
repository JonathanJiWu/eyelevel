/**
 * What a round found: the films everyone liked (and one picked for tonight),
 * those that could still match while others swipe, and, in groups of three
 * or more, those everyone but one person liked.
 */
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { LiveText } from "@/src/components/ui/LiveText";
import { Button } from "@/src/components/ui/Button";
import { useAuth } from "@/src/context/AuthContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useSaveMovie } from "@/src/context/SaveMovieContext";
import { useTheme } from "@/src/context/ThemeContext";
import type { Round } from "@/src/data/swipes";
import { snapshotFromMovie } from "@/src/data/library";
import { completeSnapshot } from "@/src/hooks/useTogether";
import { tmdbImage } from "@/src/lib/images";
import { pickOne, roundResult, swipedCount, type FilmVerdict, type RoundFilm, type Swiper } from "@/src/lib/swipe";
import { formatRuntime } from "@/src/lib/text";
import { namesLabel } from "@/src/lib/together";
import { radius, spacing } from "@/src/theme/colors";

interface Props {
  round: Round;
  swipers: Swiper[];
  myId: string | null;
  width: number;
  onTenMore: () => void;
  tenMoreBusy: boolean;
  onNewRound: () => void;
}

export function RoundResults({ round, swipers, myId, width, onTenMore, tenMoreBusy, onNewRound }: Props) {
  const { colors } = useTheme();
  const result = useMemo(() => roundResult(round.films, swipers), [round.films, swipers]);
  const [picked, setPicked] = useState<RoundFilm | null>(null);
  const filmIds = round.films.map((f) => f.id);
  const group = swipers.length;
  const matches = result.everyone.map((v) => v.film);
  const stillSwiping = swipers.filter((s) => s.id !== myId && swipedCount(s, filmIds) < filmIds.length);
  const nameOf = (s: Swiper) => (s.id === myId ? "You" : s.name);
  const columns = width >= 520 ? 4 : 3;
  const tile = Math.floor((width - spacing.md * (columns - 1)) / columns);

  const heading =
    group < 2
      ? "You're done. Now get someone else swiping."
      : matches.length
        ? `${matches.length} ${matches.length === 1 ? "film" : "films"} ${group === 2 ? "you both" : "you all"} want to watch`
        : result.finished
          ? "No film everyone liked this time"
          : "No match yet";
  const subheading =
    group < 2
      ? "Send them the link or show them the code. Your matches appear here as they swipe."
      : stillSwiping.length
        ? `Still swiping: ${namesLabel(stillSwiping.map((s) => `${s.name} (${swipedCount(s, filmIds)}/${filmIds.length})`))}`
        : matches.length
          ? "Everyone's done."
          : "Try ten more films, or start a new round with something different.";

  return (
    <View style={{ gap: spacing.lg }} testID="round-results">
      <View style={{ gap: 4 }}>
        <LiveText variant="eyebrow" color={colors.primary}>
          {matches.length ? "It's a match" : "Results"}
        </LiveText>
        <LiveText variant="title" accessibilityRole="header" testID="round-results-heading">
          {heading}
        </LiveText>
        <LiveText variant="muted" testID="round-results-status">
          {subheading}
        </LiveText>
      </View>

      {matches.length ? (
        <>
          {matches.length > 1 || picked ? (
            <View style={styles.row}>
              <Button title={picked ? "Pick again" : "Pick one for us"} icon="casino" onPress={() => setPicked(pickOne(matches.filter((f) => f.id !== picked?.id)) ?? picked)} testID="round-pick" />
            </View>
          ) : null}
          {picked ? <Pick film={picked} /> : null}
          <FilmGrid films={matches} tile={tile} testID="round-matches" />
        </>
      ) : null}

      {result.possible.length ? (
        <Section title="Could still match" note={(v) => `Waiting for ${namesLabel(v.waitingOn.map(nameOf))}`} verdicts={result.possible} tile={tile} testID="round-possible" />
      ) : null}
      {result.almost.length ? (
        <Section title="Almost" note={(v) => `Everyone but ${v.passedBy.map(nameOf).join(", ")}`} verdicts={result.almost} tile={tile} testID="round-almost" />
      ) : null}

      <View style={styles.row}>
        <Button title={round.next ? "Go to the next ten" : "Ten more films"} icon="style" variant={matches.length ? "outline" : "primary"} loading={tenMoreBusy} onPress={onTenMore} testID="round-ten-more" />
        <Button title="New round" icon="refresh" variant="ghost" onPress={onNewRound} testID="round-new" />
      </View>
    </View>
  );
}

function Pick({ film }: { film: RoundFilm }) {
  const { colors } = useTheme();
  const router = useRouter();
  const poster = tmdbImage(film.posterPath, "w185");
  return (
    <View style={[styles.pick, { backgroundColor: colors.primarySoft, borderColor: colors.primary }]} testID="round-picked">
      {poster ? <Image source={{ uri: poster }} style={styles.pickPoster} accessibilityIgnoresInvertColors /> : null}
      <View style={{ flex: 1, gap: 4 }}>
        <AppText variant="eyebrow" color={colors.primary}>
          Tonight&apos;s pick
        </AppText>
        <AppText variant="heading" numberOfLines={2}>
          {film.title}
        </AppText>
        <AppText variant="caption">{[film.year, formatRuntime(film.runtime)].filter(Boolean).join(" · ")}</AppText>
        <View style={styles.row}>
          <Button title="Open film" size="sm" icon="movie" onPress={() => router.push({ pathname: "/movie/[id]", params: { id: String(film.id) } })} testID="round-picked-open" />
        </View>
      </View>
    </View>
  );
}

function Section({ title, note, verdicts, tile, testID }: { title: string; note: (v: FilmVerdict) => string; verdicts: FilmVerdict[]; tile: number; testID: string }) {
  return (
    <View style={{ gap: spacing.sm }} testID={testID}>
      <AppText variant="heading">{title}</AppText>
      <FilmGrid films={verdicts.map((v) => v.film)} tile={tile} notes={verdicts.map(note)} />
    </View>
  );
}

type Hover = { hovered?: boolean; pressed: boolean };

function FilmGrid({ films, tile, notes, testID }: { films: RoundFilm[]; tile: number; notes?: string[]; testID?: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  const { user } = useAuth();
  const library = useLibrary();
  const { quickSave, savingId } = useSaveMovie();
  return (
    <View style={styles.grid} testID={testID}>
      {films.map((film, i) => {
        const poster = tmdbImage(film.posterPath, "w342");
        const saved = library.isSaved(film.id);
        return (
          <View key={film.id} style={{ width: tile, gap: 4 }} testID={`round-film-${film.id}`}>
            <Pressable
              onPress={() => router.push({ pathname: "/movie/[id]", params: { id: String(film.id) } })}
              accessibilityRole="link"
              accessibilityLabel={film.title}
              style={({ hovered, pressed }: Hover) => [
                styles.tile,
                { height: tile * 1.5, backgroundColor: colors.posterFallback, borderColor: hovered ? colors.primary : colors.border, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors /> : null}
            </Pressable>
            <AppText variant="label" numberOfLines={2}>
              {film.title}
            </AppText>
            {notes ? (
              <LiveText variant="caption" numberOfLines={2}>
                {notes[i]}
              </LiveText>
            ) : null}
            {user ? (
              <Button
                title={saved ? "Saved" : "Save"}
                accessibilityLabel={saved ? `${film.title} is in your lists` : `Add ${film.title} to your watchlist`}
                size="sm"
                variant={saved ? "ghost" : "outline"}
                icon={saved ? "bookmark-added" : "bookmark-add"}
                disabled={saved}
                loading={savingId === film.id}
                onPress={async () =>
                  quickSave(
                    // A round's card holds genre names, not ids, and no release date or language: look the film up first, as every other save does.
                    await completeSnapshot(
                      snapshotFromMovie({ id: film.id, title: film.title, posterPath: film.posterPath, releaseDate: null, year: film.year, genreIds: [], voteAverage: film.voteAverage ?? 0, originalLanguage: null }),
                    ),
                  )
                }
                testID={`round-save-${film.id}`}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, alignItems: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  tile: { borderRadius: radius.md, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth },
  pick: { flexDirection: "row", gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1 },
  pickPoster: { width: 72, height: 108, borderRadius: radius.md },
});
