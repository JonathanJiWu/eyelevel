/**
 * The scrolling way through a sent list: its films as a grid of posters, each
 * with Skip and Keep. A film stays in its place once decided, showing the
 * choice, which can be changed until you finish. A poster opens its film.
 */
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Poster } from "@/src/components/movies/Poster";
import { AppText } from "@/src/components/ui/AppText";
import MaterialIcons from "@/src/components/ui/icons";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { useTheme } from "@/src/context/ThemeContext";
import type { RoundFilm } from "@/src/lib/swipe";
import { radius } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";

const GAP = 12;
const MIN_TILE = 140;
const MAX_COLUMNS = 6;

interface Props {
  films: RoundFilm[];
  /** Each decided film's choice: true kept, false skipped. */
  decided: Record<number, boolean>;
  onDecide: (film: RoundFilm, keep: boolean) => void;
}

export function PickGrid({ films, decided, onDecide }: Props) {
  // As many columns as fit the room it has.
  const [width, setWidth] = useState(0);
  const columns = Math.max(2, Math.min(MAX_COLUMNS, Math.floor((width + GAP) / (MIN_TILE + GAP))));
  const tile = Math.floor((width - GAP * (columns - 1)) / columns);
  return (
    <View style={styles.grid} onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))} testID="pick-grid">
      {width > 0 ? films.map((film) => <Tile key={film.id} film={film} width={tile} decision={decided[film.id]} onDecide={onDecide} />) : null}
    </View>
  );
}

function Tile({ film, width, decision, onDecide }: { film: RoundFilm; width: number; decision: boolean | undefined; onDecide: Props["onDecide"] }) {
  const router = useRouter();
  const { colors } = useTheme();
  const name = `${film.title}${film.year ? `, ${film.year}` : ""}`;
  return (
    <View style={{ width, gap: 8 }} testID={`pick-film-${film.id}`}>
      <LinkPressable
        href={`/movie/${film.id}`}
        onPress={() => router.push({ pathname: "/movie/[id]", params: { id: String(film.id) } })}
        accessibilityLabel={name}
        // A skipped film fades back.
        style={({ pressed }: { pressed: boolean }) => ({ opacity: decision === false ? 0.4 : pressed ? 0.85 : 1 })}
      >
        <Poster path={film.posterPath} title={film.title} />
        <AppText numberOfLines={2} style={[styles.title, { color: colors.textStrong }]}>
          {film.title}
        </AppText>
        <AppText variant="caption">{film.year ?? "—"}</AppText>
      </LinkPressable>
      <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel={name} testID={`pick-choice-${film.id}`}>
        <Choice film={film} keep={false} selected={decision === false} onDecide={onDecide} />
        <Choice film={film} keep selected={decision === true} onDecide={onDecide} />
      </View>
    </View>
  );
}

/** One half of a film's two-way choice: Skip on the left, Keep on the right, sharing an edge, 44 high. */
function Choice({ film, keep, selected, onDecide }: { film: RoundFilm; keep: boolean; selected: boolean; onDecide: Props["onDecide"] }) {
  const { colors } = useTheme();
  const tint = keep ? colors.success : colors.danger;
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={selected}
      accessibilityLabel={keep ? "Keep" : "Skip"}
      onPress={() => onDecide(film, keep)}
      testID={`pick-${keep ? "keep" : "skip"}-${film.id}`}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.choice,
        keep ? styles.keep : styles.skip,
        {
          backgroundColor: selected ? (keep ? colors.successSoft : colors.dangerSoft) : hovered ? colors.surfaceAlt : "transparent",
          borderColor: selected ? tint : colors.borderStrong,
          // The chosen half draws over the shared edge.
          zIndex: selected ? 1 : 0,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <MaterialIcons name={keep ? "check" : "close"} size={16} color={selected ? tint : colors.textMuted} />
      <AppText variant="label" color={selected ? tint : colors.text}>
        {keep ? "Keep" : "Skip"}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  title: { marginTop: 8, fontFamily: fonts.display, fontSize: 17, lineHeight: 20 },
  // At the foot of the tile, so a row's choices line up whatever the titles' lengths.
  choices: { flexDirection: "row", marginTop: "auto" },
  choice: { flex: 1, height: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, borderWidth: 1 },
  skip: { borderTopLeftRadius: radius.md, borderBottomLeftRadius: radius.md },
  keep: { marginLeft: -1, borderTopRightRadius: radius.md, borderBottomRightRadius: radius.md }, // spacing-ok: Keep and Skip share one edge
});
