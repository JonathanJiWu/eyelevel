import MaterialIcons from "@/src/components/ui/icons";
import React, { useCallback, useEffect, useRef } from "react";
import { Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { useTheme } from "@/src/context/ThemeContext";
import { over } from "@/src/theme/blend";
import { radius, spacing, type Palette } from "@/src/theme/colors";
import { AppText } from "./AppText";
import type { IconName } from "./Button";
import { useFrozenLook } from "./FrozenLook";
import { legacyChipLook } from "./legacyLook";
import { LinkPressable } from "./LinkPressable";

export interface ChipProps {
  label: string;
  selected?: boolean;
  /** "exclude": a filter that removes matches (shown struck through). */
  tone?: "default" | "exclude";
  onPress?: () => void;
  onRemove?: () => void;
  icon?: IconName;
  disabled?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  /** Makes the chip a link to this address (with onPress): a real link on the web. */
  href?: string;
}

/**
 * What a chosen chip or segment is filled with: primarySoft as it shows over a
 * surface, so its primary text keeps 4.5:1 on the page as well as in a sheet.
 */
const chosenFill = (colors: Palette) => over(colors.primarySoft, colors.surface);

/** A chip: 44 high with an edge that can be seen; chosen, it's tinted and in primary. */
function chipLook(colors: Palette, { selected, excluded }: { selected?: boolean; excluded: boolean }) {
  const fill = chosenFill(colors);
  return {
    style: styles.chip,
    fg: excluded ? colors.danger : selected ? colors.primary : colors.text,
    background: (hovered?: boolean) => (excluded ? colors.dangerSoft : selected ? fill : hovered ? colors.surfaceAlt : "transparent"),
    border: excluded ? colors.danger : selected ? colors.primary : colors.borderStrong,
    iconSize: 16,
  };
}

export function Chip({ label, selected, tone = "default", onPress, onRemove, icon, disabled, testID, accessibilityLabel, href }: ChipProps) {
  const { colors } = useTheme();
  const frozen = useFrozenLook();
  const excluded = tone === "exclude";
  const look = frozen ? legacyChipLook(colors, { selected, excluded }) : chipLook(colors, { selected, excluded });
  // A chosen option leads with a check instead of its own icon. (A filter's chip, with its ×, isn't an option to choose.)
  const leading = excluded ? "remove" : selected && !onRemove && !frozen ? "check" : icon;
  const style = ({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
    look.style,
    {
      backgroundColor: look.background(hovered),
      borderColor: look.border,
      opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
    },
  ];
  const content = (
    <>
      {leading ? <MaterialIcons name={leading} size={look.iconSize} color={look.fg} /> : null}
      <AppText variant="label" color={look.fg} style={excluded ? styles.struck : undefined}>
        {label}
      </AppText>
      {onRemove ? <MaterialIcons name="close" size={look.iconSize} color={look.fg} /> : null}
    </>
  );
  if (href && onPress && !disabled) {
    return (
      <LinkPressable testID={testID} href={href} onPress={onPress} accessibilityLabel={accessibilityLabel ?? label} style={style}>
        {content}
      </LinkPressable>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole={onRemove ? "button" : "checkbox"}
      aria-checked={onRemove ? undefined : excluded ? "mixed" : !!selected}
      aria-disabled={!!disabled}
      accessibilityLabel={accessibilityLabel ?? (onRemove ? `Remove filter ${label}` : excluded ? `${label}, excluded` : label)}
      disabled={disabled || (!onPress && !onRemove)}
      onPress={onPress ?? onRemove}
      style={style}
    >
      {content}
    </Pressable>
  );
}

export function ChipRow({ children }: { children: React.ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

export interface SegmentedProps<T extends string> {
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (value: T) => void;
  testID?: string;
  /** Scroll sideways, rather than wrap onto another line, when the options don't fit. */
  scrollable?: boolean;
}

/** One choice of several, as chips side by side: the chosen one is tinted, in primary, with a check. */
export function Segmented<T extends string>({ value, options, onChange, testID, scrollable }: SegmentedProps<T>) {
  const { colors } = useTheme();
  const fill = chosenFill(colors);
  const scroller = useRef<ScrollViewInstance>(null);
  const offsets = useRef(new Map<string, number>());
  // Keeps the chosen option in sight (with a peek at the one before it).
  const reveal = useCallback((x: number | undefined, animated: boolean) => {
    if (x !== undefined) scroller.current?.scrollTo({ x: Math.max(0, x - 24), animated });
  }, []);
  useEffect(() => {
    if (scrollable) reveal(offsets.current.get(value), true);
  }, [scrollable, value, reveal]);
  const segments = options.map((option) => {
    const active = option.value === value;
    const fg = active ? colors.primary : colors.text;
    return (
      <Pressable
        key={option.value}
        accessibilityRole="tab"
        aria-selected={active}
        onPress={() => onChange(option.value)}
        onLayout={
          scrollable
            ? (e) => {
                offsets.current.set(option.value, e.nativeEvent.layout.x);
                if (active) reveal(e.nativeEvent.layout.x, false);
              }
            : undefined
        }
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
          styles.segment,
          { backgroundColor: active ? fill : hovered ? colors.surfaceAlt : "transparent", borderColor: active ? colors.primary : colors.borderStrong },
        ]}
      >
        {/* The icon font draws the check as a character: hidden, so the tab is named by its label (aria-selected says it's chosen). */}
        {active ? <MaterialIcons name="check" size={16} color={fg} aria-hidden /> : null}
        <AppText variant="label" color={fg} numberOfLines={1}>
          {option.label}
          {option.count !== undefined ? ` (${option.count})` : ""}
        </AppText>
      </Pressable>
    );
  });
  if (scrollable) {
    return (
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        testID={testID}
        accessibilityRole="tablist"
        style={styles.segmentedScroll}
        contentContainerStyle={styles.segmentedTrack}
      >
        {segments}
      </ScrollView>
    );
  }
  return (
    <View testID={testID} accessibilityRole="tablist" style={styles.segmented}>
      {segments}
    </View>
  );
}

const styles = StyleSheet.create({
  // 44 high at least: the box is the touch target (the web ignores hitSlop).
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  struck: { textDecorationLine: "line-through" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  segmented: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  segmentedScroll: { flexGrow: 0 },
  // Room above and below for the focus ring, which the scroller would cut off.
  segmentedTrack: { flexGrow: 1, gap: spacing.sm, paddingVertical: spacing.xs },
  segment: {
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
  },
});
