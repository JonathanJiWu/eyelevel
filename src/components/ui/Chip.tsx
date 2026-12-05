import { MaterialIcons } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useTheme } from "@/src/context/ThemeContext";
import { radius } from "@/src/theme/colors";
import { AppText } from "./AppText";
import type { IconName } from "./Button";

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
}

export function Chip({ label, selected, tone = "default", onPress, onRemove, icon, disabled, testID, accessibilityLabel }: ChipProps) {
  const { colors } = useTheme();
  const excluded = tone === "exclude";
  const fg = excluded ? colors.danger : selected ? colors.primaryText : colors.text;
  return (
    <Pressable
      testID={testID}
      accessibilityRole={onRemove ? "button" : "checkbox"}
      aria-checked={onRemove ? undefined : excluded ? "mixed" : !!selected}
      aria-disabled={!!disabled}
      accessibilityLabel={accessibilityLabel ?? (onRemove ? `Remove filter ${label}` : excluded ? `${label}, excluded` : label)}
      disabled={disabled || (!onPress && !onRemove)}
      onPress={onPress ?? onRemove}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.chip,
        {
          backgroundColor: excluded ? colors.dangerSoft : selected ? colors.primary : hovered ? colors.surfaceAlt : "transparent",
          borderColor: excluded ? colors.danger : selected ? colors.primary : colors.border,
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {excluded ? <MaterialIcons name="remove" size={14} color={fg} /> : icon ? <MaterialIcons name={icon} size={14} color={fg} /> : null}
      <AppText variant="label" color={fg} style={excluded ? styles.struck : undefined}>
        {label}
      </AppText>
      {onRemove ? <MaterialIcons name="close" size={14} color={fg} /> : null}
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
}

export function Segmented<T extends string>({ value, options, onChange, testID }: SegmentedProps<T>) {
  const { colors } = useTheme();
  return (
    <View testID={testID} accessibilityRole="tablist" style={[styles.segmented, { backgroundColor: colors.surfaceAlt }]}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            aria-selected={active}
            onPress={() => onChange(option.value)}
            style={[styles.segment, active && { backgroundColor: colors.primary }]}
          >
            <AppText variant="label" color={active ? colors.primaryText : colors.text} numberOfLines={1}>
              {option.label}
              {option.count !== undefined ? ` (${option.count})` : ""}
            </AppText>
          </Pressable>
        );
      })}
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
  segment: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
  },
});
