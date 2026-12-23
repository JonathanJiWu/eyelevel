import MaterialIcons from "@/src/components/ui/icons";
import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { useSaveMovie } from "@/src/context/SaveMovieContext";
import { useTheme } from "@/src/context/ThemeContext";
import type { MovieSnapshot } from "@/src/data/types";
import type { ListSummary } from "@/src/context/LibraryContext";
import { radius, spacing } from "@/src/theme/colors";

/**
 * The save button's main part is this wide, whatever it says. A fixed number,
 * not one measured from the label, which differs between machines' fonts: it
 * holds "Add to watchlist" with room to spare, and a long list name is cut
 * short inside it. So the chevron and the buttons after it never move when
 * your lists load and the words change.
 */
export const SAVE_BUTTON_WIDTH = 210;

/** What the main part reads: the action while the film is on no list, else where it is. */
export function saveLabel(lists: Pick<ListSummary, "name">[]) {
  if (!lists.length) return "Add to watchlist";
  return lists.length === 1 ? `In ${lists[0].name}` : `In ${lists.length} lists`;
}

/**
 * One control in two parts. The main part adds the film to your watchlist, or,
 * once it is on a list, names the list and opens the picker. The chevron opens
 * the picker, saved or not. Main (48 high) while unsaved, Secondary (44) after.
 */
export function SaveButton({
  lists,
  onQuickSave,
  onOpenPicker,
  loading,
  snapshot,
}: {
  snapshot: MovieSnapshot;
  lists: ListSummary[];
  onQuickSave: () => void;
  onOpenPicker: () => void;
  loading: boolean;
}) {
  const { colors } = useTheme();
  const { pickerMovieId } = useSaveMovie();
  const saved = lists.length > 0;
  const label = saveLabel(lists);
  const fg = saved ? colors.textStrong : colors.primaryText;
  return (
    <View style={styles.row}>
      <Pressable
        testID="save-movie"
        accessibilityRole="button"
        aria-busy={loading}
        disabled={loading}
        onPress={saved ? onOpenPicker : onQuickSave}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          styles.main,
          saved ? { height: 44, borderWidth: 1, borderColor: colors.borderStrong } : { height: 48, backgroundColor: colors.primary },
          { opacity: loading ? 0.55 : pressed ? 0.85 : hovered ? 0.92 : 1 },
        ]}
      >
        {loading ? (
          <ActivityIndicator size="small" color={fg} />
        ) : (
          <>
            <MaterialIcons name={saved ? "bookmark-added" : "bookmark-add"} size={18} color={fg} />
            <AppText variant="subtitle" color={fg} numberOfLines={1} style={[styles.label, { fontSize: saved ? 15 : 16 }]}>
              {label}
            </AppText>
          </>
        )}
      </Pressable>
      <Pressable
        testID="choose-lists"
        accessibilityRole="button"
        accessibilityLabel="Choose lists"
        aria-haspopup="dialog"
        aria-expanded={pickerMovieId === snapshot.movieId}
        onPress={onOpenPicker}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          styles.chevron,
          { borderColor: colors.borderStrong, backgroundColor: hovered ? colors.primarySoft : "transparent", opacity: pressed ? 0.7 : 1 },
        ]}
      >
        {/* "Expand less" turned over: the font has no down chevron. */}
        <MaterialIcons name="expand-less" size={22} color={colors.text} style={{ transform: [{ rotate: "180deg" }] }} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  // 48 high in both states, so the row under it doesn't move when Main turns Secondary.
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, height: 48 },
  main: {
    width: SAVE_BUTTON_WIDTH,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
  },
  label: { flexShrink: 1 },
  chevron: { width: 44, height: 44, borderWidth: 1, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
});
