/**
 * Editor's Choice on Discover: a slim row of lists (three across on wide
 * screens, two on narrower ones, stacked on phones): the ones the Discover
 * programme features, then the first lists on the shelf; and a link to all of
 * them. It is the same height loading or loaded, so nothing below it moves
 * when the lists arrive.
 */
import { MaterialIcons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { Skeleton } from "@/src/components/ui/States";
import { useTheme } from "@/src/context/ThemeContext";
import type { EditorialList } from "@/src/data/types";
import { useEditorsChoice } from "@/src/hooks/useEditorial";
import { usePublishedProgramme } from "@/src/hooks/useProgramme";
import { useResponsive } from "@/src/hooks/useResponsive";
import { useTabNavigation } from "@/src/lib/navigation";
import { featuredLists } from "@/src/lib/programme";
import { radius, spacing } from "@/src/theme/colors";
import { ListCover, listMeta } from "./parts";

const HEAD_HEIGHT = 20;
const PICK_HEIGHT = 64;

type Hover = { hovered?: boolean; pressed: boolean };

export function EditorsChoiceStrip() {
  const shelf = useEditorsChoice();
  const programme = usePublishedProgramme();
  const { hydrated } = useTheme();
  // Like the films below, the picks wait for the real window size (Discover
  // rebuilds its list when that changes the number of columns).
  return <EditorsChoiceRow ready={shelf.ready && hydrated} shelf={shelf.lists} picks={programme.programme?.picks ?? NO_PICKS} />;
}

const NO_PICKS: string[] = [];

/**
 * The row itself: the lists the programme features, then the top of the
 * `shelf`. Also shown in the programme editor's preview.
 */
export function EditorsChoiceRow({ ready, shelf, picks }: { ready: boolean; shelf: readonly EditorialList[]; picks: readonly string[] }) {
  const { isPhone, isWide } = useResponsive();
  const { colors } = useTheme();
  const { showTab } = useTabNavigation();
  const count = isWide ? 3 : 2;
  const lists = featuredLists(shelf, picks, count);
  // Side by side, or on a phone one above the other at full width.
  const size: ViewStyle = isPhone ? { width: "100%" } : { flex: 1, minWidth: 0 };
  return (
    <View style={styles.strip} testID="editors-choice-strip">
      <View style={styles.head}>
        <View style={styles.label}>
          <MaterialIcons name="workspace-premium" size={14} color={colors.textMuted} />
          <AppText variant="eyebrow">Editor’s Choice</AppText>
        </View>
        <LinkPressable href="/editors-choice" onPress={() => showTab("/editors-choice")} hitSlop={8} testID="editors-choice-all" style={styles.all}>
          {({ hovered }: Hover) => (
            <>
              <AppText variant="caption" color={hovered ? colors.primary : colors.textMuted}>
                {ready ? `All ${shelf.length} lists` : "All lists"}
              </AppText>
              <MaterialIcons name="arrow-forward" size={14} color={hovered ? colors.primary : colors.textMuted} />
            </>
          )}
        </LinkPressable>
      </View>
      {ready ? (
        <View style={[styles.picks, isPhone && styles.stacked]} testID="editors-choice-picks">
          {lists.map((list) => (
            <Pick key={list.slug} list={list} style={size} />
          ))}
        </View>
      ) : (
        <View style={[styles.picks, isPhone && styles.stacked]} testID="editors-choice-loading" aria-hidden>
          {Array.from({ length: count }, (_, i) => (
            <Skeleton key={i} height={PICK_HEIGHT} style={[size, { borderRadius: radius.md }]} />
          ))}
        </View>
      )}
    </View>
  );
}

function Pick({ list, style }: { list: EditorialList; style: StyleProp<ViewStyle> }) {
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <LinkPressable
      testID={`editors-choice-pick-${list.slug}`}
      href={`/editors-choice/${encodeURIComponent(list.slug)}`}
      accessibilityLabel={`${list.title}. ${listMeta(list)}`}
      onPress={() => router.push({ pathname: "/editors-choice/[slug]", params: { slug: list.slug } })}
      style={({ hovered, pressed }: Hover) => [
        styles.pick,
        style,
        { backgroundColor: colors.surface, borderColor: hovered ? colors.primary : colors.border, opacity: pressed ? 0.9 : 1 },
      ]}
    >
      <ListCover list={list} size="w300" fade="none" fadeTo={colors.surface} style={styles.thumb} />
      <View style={styles.text}>
        <AppText variant="label" numberOfLines={2}>
          {list.title}
        </AppText>
        <AppText variant="caption" numberOfLines={1}>
          {listMeta(list)}
        </AppText>
      </View>
    </LinkPressable>
  );
}

const styles = StyleSheet.create({
  strip: { gap: spacing.sm, marginTop: spacing.sm },
  head: { height: HEAD_HEIGHT, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md },
  label: { flexDirection: "row", alignItems: "center", gap: 6 },
  all: { flexDirection: "row", alignItems: "center", gap: 4 },
  picks: { flexDirection: "row", gap: spacing.md },
  stacked: { flexDirection: "column", gap: spacing.sm },
  pick: { height: PICK_HEIGHT, flexDirection: "row", alignItems: "stretch", borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, overflow: "hidden" },
  thumb: { width: 96 },
  text: { flex: 1, minWidth: 0, justifyContent: "center", gap: 2, paddingHorizontal: spacing.md },
});
