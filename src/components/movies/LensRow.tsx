/**
 * The lens row on Discover: curated one-tap filter presets, numbered like a
 * festival programme. Also shown in the programme editor's preview.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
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

/** A compact lens: one line, as tall as this. */
const PILL_HEIGHT = 36;

/**
 * Curated one-tap presets ("lenses"), styled like a festival programme. The
 * row scrolls sideways; with a mouse (no swipe), arrows at its ends scroll
 * it a page at a time. Until the lenses arrive, empty ones hold their place,
 * so the films below don't jump when they do. Compact, over Discover's
 * cards, each lens is a one-line pill (its blurb is read out, not shown).
 */
export function LensRow({
  lenses,
  loading,
  active,
  onSelect,
  compact = false,
}: {
  lenses: Lens[];
  loading: boolean;
  active: string | null;
  onSelect: (lens: Lens) => void;
  compact?: boolean;
}) {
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
  if (loading && compact) {
    return (
      <View style={[styles.lensPlaceholders, { marginTop: spacing.sm }]} testID="lenses-loading" aria-hidden>
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} width={i % 2 ? 128 : 104} height={PILL_HEIGHT} style={{ borderRadius: radius.pill }} />
        ))}
      </View>
    );
  }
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
    const unit = compact ? 140 : LENS_WIDTH + LENS_GAP;
    const step = Math.max(unit, view.width - unit);
    scrollRef.current?.scrollTo({ x: Math.min(maxX, Math.max(0, view.x + direction * step)), animated: true });
  };
  return (
    <View style={{ gap: spacing.sm, marginTop: spacing.sm }} testID="lens-row">
      {compact ? null : <AppText variant="eyebrow">Lenses</AppText>}
      <View>
        {finePointer && canGoBack ? <ScrollArrow direction="back" onPress={() => scrollBy(-1)} compact={compact} /> : null}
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
                  compact ? styles.pill : styles.lens,
                  {
                    borderColor: on ? colors.primary : colors.border,
                    backgroundColor: on ? colors.primarySoft : hovered ? colors.surfaceAlt : colors.surface,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                {compact ? (
                  <AppText variant="label" color={on ? colors.primary : colors.textStrong} numberOfLines={1}>
                    {lens.title}
                  </AppText>
                ) : (
                  <>
                    <AppText variant="eyebrow" color={on ? colors.primary : colors.textMuted}>
                      {lensNumber(i)}
                    </AppText>
                    <AppText style={[styles.lensTitle, { color: colors.textStrong }]} numberOfLines={2}>
                      {lens.title}
                    </AppText>
                    <AppText variant="caption" numberOfLines={2}>
                      {lens.blurb}
                    </AppText>
                  </>
                )}
              </Pressable>
            );
          })}
        </ScrollView>
        {finePointer && canGoForward ? <ScrollArrow direction="forward" onPress={() => scrollBy(1)} compact={compact} /> : null}
      </View>
    </View>
  );
}

/** A round button over one end of a sideways row that scrolls it. */
function ScrollArrow({ direction, onPress, compact = false }: { direction: "back" | "forward"; onPress: () => void; compact?: boolean }) {
  const { colors } = useTheme();
  const back = direction === "back";
  const size = compact ? 32 : 40;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={back ? "Scroll back to earlier lenses" : "Scroll to more lenses"}
      onPress={onPress}
      testID={back ? "lenses-back" : "lenses-forward"}
      style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => [
        styles.scrollArrow,
        { width: size, height: size, borderRadius: size / 2, marginTop: -size / 2 },
        back ? { left: -10 } : { right: -10 },
        { backgroundColor: hovered ? colors.surfaceAlt : colors.surface, borderColor: colors.border, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <MaterialIcons name={back ? "chevron-left" : "chevron-right"} size={compact ? 22 : 26} color={colors.textStrong} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  lens: { width: LENS_WIDTH, minHeight: LENS_HEIGHT, padding: 12, borderWidth: 1, borderRadius: radius.md, gap: 4 },
  // Same height as the real row (a ScrollView with this padding).
  lensPlaceholders: { flexDirection: "row", gap: LENS_GAP, paddingVertical: 2, overflow: "hidden" },
  lensTitle: { fontFamily: fonts.display, fontSize: 22, lineHeight: 26 },
  pill: { height: PILL_HEIGHT, paddingHorizontal: 14, borderWidth: 1, borderRadius: radius.pill, justifyContent: "center" },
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
