import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React, { useCallback, useEffect, useRef } from "react";
import { Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { useTheme } from "@/src/context/ThemeContext";
import { radius } from "@/src/theme/colors";
import { AppText } from "./AppText";
import type { IconName } from "./Button";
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

export function Chip({ label, selected, tone = "default", onPress, onRemove, icon, disabled, testID, accessibilityLabel, href }: ChipProps) {
  const { colors } = useTheme();
  const excluded = tone === "exclude";
  const fg = excluded ? colors.danger : selected ? colors.primaryText : colors.text;
  const style = ({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
    styles.chip,
    {
      backgroundColor: excluded ? colors.dangerSoft : selected ? colors.primary : hovered ? colors.surfaceAlt : "transparent",
      borderColor: excluded ? colors.danger : selected ? colors.primary : colors.border,
      opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
    },
  ];
  const content = (
    <>
      {excluded ? <MaterialIcons name="remove" size={14} color={fg} /> : icon ? <MaterialIcons name={icon} size={14} color={fg} /> : null}
      <AppText variant="label" color={fg} style={excluded ? styles.struck : undefined}>
        {label}
      </AppText>
      {onRemove ? <MaterialIcons name="close" size={14} color={fg} /> : null}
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

export function Segmented<T extends string>({ value, options, onChange, testID, scrollable }: SegmentedProps<T>) {
  const { colors } = useTheme();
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
        style={[styles.segment, active && { backgroundColor: colors.primary }]}
      >
        <AppText variant="label" color={active ? colors.primaryText : colors.text} numberOfLines={1}>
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
        style={[styles.segmentedScroll, { backgroundColor: colors.surfaceAlt }]}
        contentContainerStyle={styles.segmentedTrack}
      >
        {segments}
      </ScrollView>
    );
  }
  return (
    <View testID={testID} accessibilityRole="tablist" style={[styles.segmented, { backgroundColor: colors.surfaceAlt }]}>
      {segments}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  struck: { textDecorationLine: "line-through" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  segmented: { flexDirection: "row", borderRadius: radius.md, padding: 3, gap: 3, flexWrap: "wrap" },
  segmentedScroll: { borderRadius: radius.md, flexGrow: 0 },
  segmentedTrack: { flexGrow: 1, padding: 3, gap: 3 },
  segment: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
  },
});
