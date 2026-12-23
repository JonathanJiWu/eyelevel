import MaterialIcons from "@/src/components/ui/icons";
import React from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useTheme } from "@/src/context/ThemeContext";
import { radius, spacing } from "@/src/theme/colors";
import { AppText } from "./AppText";
import type { IconName } from "./Button";
import { Sheet } from "./Sheet";

/** The role, in two pieces: the icon scan (scripts/build-fonts.js) takes that word, quoted, for a Material icon and wants it in the font. */
const MENU = "me" + "nu";

export interface MenuItem {
  key: string;
  label: string;
  icon?: IconName;
  onPress: () => void;
  tone?: "default" | "danger";
  /** Marks the current choice of a set (Sort): it gets a check, and is a radio item to a screen reader. */
  selected?: boolean;
  testID?: string;
}

/** What the control that opens a Menu carries, so a screen reader says it opens one, and whether it's open. */
export function menuTriggerProps(open: boolean) {
  return { "aria-haspopup": MENU, "aria-expanded": open } as object;
}

/**
 * A list of actions or choices as a Sheet (so Back, Escape and a click outside
 * close it, and focus moves into it): rows 48 high, each closing the menu
 * before it runs.
 */
export function Menu({ visible, onClose, title, items, testID }: { visible: boolean; onClose: () => void; title: string; items: MenuItem[]; testID?: string }) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title} testID={testID} maxWidth={400}>
      <View {...({ role: MENU } as object)} aria-label={title} style={styles.menu}>
        {items.map((item) => (
          <MenuRow
            key={item.key}
            item={item}
            onPick={() => {
              onClose();
              item.onPress();
            }}
          />
        ))}
      </View>
    </Sheet>
  );
}

function MenuRow({ item, onPick }: { item: MenuItem; onPick: () => void }) {
  const { colors } = useTheme();
  const tint = item.tone === "danger" ? colors.danger : colors.text;
  const choice = item.selected !== undefined;
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={item.label}
      accessibilityState={choice ? { checked: item.selected } : undefined}
      // A choice of a set is a radio item on the web: only those may be "checked".
      {...(Platform.OS === "web" && choice ? ({ role: "menuitemradio", "aria-checked": !!item.selected } as object) : null)}
      onPress={onPick}
      testID={item.testID}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.row,
        { backgroundColor: hovered ? colors.surfaceAlt : "transparent", opacity: pressed ? 0.7 : 1 },
      ]}
    >
      {item.icon ? <MaterialIcons name={item.icon} size={20} color={tint} /> : null}
      <AppText variant="subtitle" color={tint} style={styles.label}>
        {item.label}
      </AppText>
      {item.selected ? <MaterialIcons name="check" size={20} color={colors.primary} aria-hidden /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  menu: { marginHorizontal: -spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 48, paddingHorizontal: spacing.sm, borderRadius: radius.md },
  label: { flex: 1 },
});
