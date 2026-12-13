/**
 * The lens row on Discover: curated one-tap filter presets, numbered like a
 * festival programme. Also shown in the programme editor's preview.
 */
import { MaterialIcons } from "@expo/vector-icons";
import React, { useCallback, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Skeleton } from "@/src/components/ui/States";
import { useTheme } from "@/src/context/ThemeContext";
import { useFinePointer } from "@/src/hooks/usePointer";
import { lensNumber } from "@/src/lib/programme";
import { radius, spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";
import { shadow } from "@/src/theme/shadow";
import type { Lens } from "@/src/types/movies";

const LENS_WIDTH = 178;
const LENS_GAP = 10;
/**
 * Every lens is as tall as the tallest can be (border, padding, eyebrow, two
 * lines of title and two of blurb), so the row's height is known before the
 * lenses arrive.
 */
const LENS_HEIGHT = 2 + 24 + 14 + 4 + 2 * 26 + 4 + 2 * 16;

/**
 * Curated one-tap presets ("lenses"), styled like a festival programme. The
 * row scrolls sideways; with a mouse (no swipe), arrows at its ends scroll
 * it a page at a time. Until the lenses arrive, empty ones hold their place,
 * so the films below don't jump when they do.
 */
export function LensRow({ lenses, loading, active, onSelect }: { lenses: Lens[]; loading: boolean; active: string | null; onSelect: (lens: Lens) => void }) {
  const { colors } = useTheme();
  const finePointer = useFinePointer();
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Where the row is scrolled to, how wide it shows and how wide its lenses are.
  const [view, setView] = useState({ x: 0, width: 0, content: 0 });
  const measure = useCallback(
    (patch: Partial<typeof view>) =>
      setView((current) => {
        const next = { ...current, ...patch };
        return next.x === current.x && next.width === current.width && next.content === current.content ? current : next;
      }),
    [],
  );
  if (loading) {
    return (
      <View style={{ gap: spacing.sm, marginTop: spacing.sm }} testID="lenses-loading" aria-hidden>
        <AppText variant="eyebrow">Lenses</AppText>
        <View style={styles.lensPlaceholders}>
          {Array.from({ length: 8 }, (_, i) => (
            <View key={i} style={[styles.lens, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <Skeleton height={10} width={48} />
              <Skeleton height={18} width="80%" style={{ marginTop: 6 }} />
              <Skeleton height={10} width="65%" style={{ marginTop: 10 }} />
            </View>
          ))}
        </View>
      </View>
    );
  }
  if (!lenses.length) return null;
  const maxX = Math.max(0, view.content - view.width);
  const canGoBack = view.x > 1;
  const canGoForward = maxX - view.x > 1;
  /** A page of lenses at a time, keeping the last one in view for context. */
  const scrollBy = (direction: -1 | 1) => {
    const step = Math.max(LENS_WIDTH + LENS_GAP, view.width - (LENS_WIDTH + LENS_GAP));
    scrollRef.current?.scrollTo({ x: Math.min(maxX, Math.max(0, view.x + direction * step)), animated: true });
  };
  return (
    <View style={{ gap: spacing.sm, marginTop: spacing.sm }} testID="lens-row">
      <AppText variant="eyebrow">Lenses</AppText>
      <View>
        {finePointer && canGoBack ? <ScrollArrow direction="back" onPress={() => scrollBy(-1)} /> : null}
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: LENS_GAP, paddingVertical: 2 }}
          onScroll={(e) => measure({ x: e.nativeEvent.contentOffset.x })}
          scrollEventThrottle={32}
          onLayout={(e) => measure({ width: e.nativeEvent.layout.width })}
          onContentSizeChange={(width) => measure({ content: width })}
          testID="lenses"
        >
          {lenses.map((lens, i) => {
            const on = lens.id === active;
            return (
              <Pressable
                key={lens.id}
                testID={`lens-${lens.id}`}
                accessibilityRole="button"
                aria-selected={on}
                accessibilityLabel={`${lens.title}: ${lens.blurb}`}
                onPress={() => onSelect(lens)}
                style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => [
                  styles.lens,
                  {
                    borderColor: on ? colors.primary : colors.border,
                    backgroundColor: on ? colors.primarySoft : hovered ? colors.surfaceAlt : colors.surface,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <AppText variant="eyebrow" color={on ? colors.primary : colors.textMuted}>
                  {lensNumber(i)}
                </AppText>
                <AppText style={[styles.lensTitle, { color: colors.textStrong }]} numberOfLines={2}>
                  {lens.title}
                </AppText>
                <AppText variant="caption" numberOfLines={2}>
                  {lens.blurb}
                </AppText>
              </Pressable>
            );
          })}
        </ScrollView>
        {finePointer && canGoForward ? <ScrollArrow direction="forward" onPress={() => scrollBy(1)} /> : null}
      </View>
    </View>
  );
}

/** A round button over one end of a sideways row that scrolls it. */
function ScrollArrow({ direction, onPress }: { direction: "back" | "forward"; onPress: () => void }) {
  const { colors } = useTheme();
  const back = direction === "back";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={back ? "Scroll back to earlier lenses" : "Scroll to more lenses"}
      onPress={onPress}
      testID={back ? "lenses-back" : "lenses-forward"}
      style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => [
        styles.scrollArrow,
        back ? { left: -10 } : { right: -10 },
        { backgroundColor: hovered ? colors.surfaceAlt : colors.surface, borderColor: colors.border, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <MaterialIcons name={back ? "chevron-left" : "chevron-right"} size={26} color={colors.textStrong} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  lens: { width: LENS_WIDTH, minHeight: LENS_HEIGHT, padding: 12, borderWidth: 1, borderRadius: radius.md, gap: 4 },
  // Same height as the real row (a ScrollView with this padding).
  lensPlaceholders: { flexDirection: "row", gap: LENS_GAP, paddingVertical: 2, overflow: "hidden" },
  lensTitle: { fontFamily: fonts.display, fontSize: 22, lineHeight: 26 },
  scrollArrow: {
    position: "absolute",
    top: "50%",
    marginTop: -20,
    zIndex: 1,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    ...shadow("md"),
  },
});
