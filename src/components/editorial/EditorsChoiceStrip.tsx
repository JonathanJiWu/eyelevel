/**
 * Editor's Choice on Discover's cards view: a slim row of lists (three across on wide
 * screens, two on narrower ones, stacked on phones): the ones the Discover
 * programme features, then the first lists on the shelf; and a link to all of
 * them. It is the same height loading or loaded, so nothing below it moves
 * when the lists arrive.
 */
import MaterialIcons from "@/src/components/ui/icons";
import { useRouter } from "expo-router";
import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { SectionHeader } from "@/src/components/ui/Layout";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { Skeleton } from "@/src/components/ui/States";
import { useTheme } from "@/src/context/ThemeContext";
import type { EditorialList } from "@/src/data/types";
import { useEditorsChoice } from "@/src/hooks/useEditorial";
import { usePublishedProgramme } from "@/src/hooks/useProgramme";
import { useResponsive } from "@/src/hooks/useResponsive";
import { featuredLists } from "@/src/lib/programme";
import { radius, spacing } from "@/src/theme/colors";
import { ListCover, listMeta } from "./parts";

/** The heading row is as tall as its link: a 44 px target. */
const HEAD_HEIGHT = 44;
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
  const router = useRouter();
  const count = isWide ? 3 : 2;
  const lists = featuredLists(shelf, picks, count);
  // Side by side, or on a phone one above the other at full width.
  const size: ViewStyle = isPhone ? { width: "100%" } : { flex: 1, minWidth: 0 };
  return (
    <View style={styles.strip} testID="editors-choice-strip">
      <View style={styles.head}>
        <SectionHeader
          title="Editor’s Choice"
          action={
            <LinkPressable href="/editors-choice" onPress={() => router.push("/editors-choice")} testID="editors-choice-all" style={styles.all}>
              {({ hovered }: Hover) => (
                <>
                  <AppText variant="label" color={hovered ? colors.textStrong : colors.primary}>
                    {ready ? `All ${shelf.length} lists` : "All lists"}
                  </AppText>
                  <MaterialIcons name="arrow-forward" size={14} color={hovered ? colors.textStrong : colors.primary} />
                </>
              )}
            </LinkPressable>
          }
        />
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
            <Skeleton key={i} height={PICK_HEIGHT} style={[size, { borderRadius: radius.lg }]} />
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
  strip: { marginTop: spacing.sm },
  // The heading row's own bottom margin is the gap above the picks.
  head: { height: HEAD_HEIGHT + spacing.md, justifyContent: "flex-start" },
  all: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.xs },
  picks: { flexDirection: "row", gap: spacing.md },
  stacked: { flexDirection: "column", gap: spacing.sm },
  pick: { height: PICK_HEIGHT, flexDirection: "row", alignItems: "stretch", borderWidth: 1, borderRadius: radius.lg, overflow: "hidden" },
  thumb: { width: 96 },
  text: { flex: 1, minWidth: 0, justifyContent: "center", gap: 2, paddingHorizontal: spacing.md },
});
