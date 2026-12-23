/**
 * Cards or grid: films one at a time to swipe, or all of them in a grid.
 * Discover has it, and so does a list sent by link.
 */
import MaterialIcons from "@/src/components/ui/icons";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useTheme } from "@/src/context/ThemeContext";
import { radius } from "@/src/theme/colors";

/** The two ways to show films. */
export type FilmView = "cards" | "grid";

export type ViewSwitchChoice = { focus?: () => void };

const VIEWS: { value: FilmView; icon: React.ComponentProps<typeof MaterialIcons>["name"]; label: string }[] = [
  { value: "cards", icon: "style", label: "Swipe cards" },
  { value: "grid", icon: "grid-view", label: "Grid" },
];

/** Cards or grid. `choices` collects the choices' elements, to focus one. */
export function ViewSwitch({
  value,
  onChange,
  choices,
}: {
  value: FilmView;
  onChange: (view: FilmView) => void;
  choices: React.MutableRefObject<Partial<Record<FilmView, ViewSwitchChoice | null>>>;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.viewSwitch, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
      accessibilityRole="radiogroup"
      accessibilityLabel="Show films as"
      testID="discover-view"
    >
      {VIEWS.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            ref={(element: ViewSwitchChoice | null) => {
              choices.current[option.value] = element;
            }}
            accessibilityRole="radio"
            aria-checked={active}
            accessibilityLabel={option.label}
            onPress={() => onChange(option.value)}
            testID={`discover-view-${option.value}`}
            style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.viewOption,
              { backgroundColor: active ? colors.primary : hovered ? colors.primarySoft : "transparent" },
            ]}
          >
            <MaterialIcons name={option.icon} size={20} color={active ? colors.primaryText : colors.textMuted} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  viewSwitch: { flexDirection: "row", borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, padding: 3, gap: 2 },
  viewOption: { width: 38, height: 34, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
});
