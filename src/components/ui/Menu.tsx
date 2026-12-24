import MaterialIcons from "@/src/components/ui/icons";
import React, { useCallback, useEffect, useRef } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useTheme } from "@/src/context/ThemeContext";
import { radius, spacing } from "@/src/theme/colors";
import { AppText } from "./AppText";
import type { IconName } from "./Button";
import { Sheet, type SheetKeyEvent } from "./Sheet";

/** The ARIA role. */
const MENU = "menu"; // icon-scan-ignore: the role, not an icon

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

/** Where each key moves the focus to, among `count` items, from the one at `at` (-1: none, as on the title). */
const MOVES: Record<string, (at: number, count: number) => number> = {
  ArrowDown: (at, count) => (at + 1) % count,
  ArrowUp: (at, count) => (at <= 0 ? count : at) - 1,
  Home: () => 0,
  End: (_, count) => count - 1,
};

/**
 * On the web, as a menu does: Down and Up move the focus between the items,
 * round at the ends (from the title, Down goes to the first and Up to the
 * last); Home and End go to the first and the last.
 */
function moveFocus(event: SheetKeyEvent) {
  const move = MOVES[event.key];
  if (!move) return;
  const items = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]'));
  if (!items.length) return;
  event.preventDefault();
  items[move(items.indexOf(document.activeElement as HTMLElement), items.length)].focus();
}

/**
 * A list of actions or choices as a Sheet (so Back, Escape and a click outside
 * close it, and focus moves into it): rows 48 high, each closing the menu
 * before it runs. On the web the arrow keys, Home and End move between the
 * items, and Enter or Space picks one.
 *
 * On the web a picked item runs once the menu has finished closing, so a sheet
 * it opens takes the focus from the menu's button and gives it back there when
 * it closes. Run at once, the closing menu would hold the focus while it fades,
 * and then hand it to the new sheet's title, wherever it had been moved.
 */
export function Menu({ visible, onClose, title, items, testID }: { visible: boolean; onClose: () => void; title: string; items: MenuItem[]; testID?: string }) {
  // On the web: the item picked, to run when the menu has closed. (If the menu
  // goes away before then, with its page, the pick goes with it.)
  const picked = useRef<MenuItem | null>(null);
  const runPicked = useCallback(() => {
    const item = picked.current;
    picked.current = null;
    item?.onPress();
  }, []);
  // Opened again before it finished closing (a click goes through the fading
  // menu), it's never dismissed: run the pick now, not at the next close.
  useEffect(() => {
    if (visible) runPicked();
  }, [visible, runPicked]);
  return (
    <Sheet visible={visible} onClose={onClose} title={title} testID={testID} maxWidth={400} onKeyDown={moveFocus} onDismiss={Platform.OS === "web" ? runPicked : undefined}>
      <View {...({ role: MENU } as object)} aria-label={title} style={styles.menu}>
        {items.map((item) => (
          <MenuRow
            key={item.key}
            item={item}
            onPick={() => {
              onClose();
              if (Platform.OS === "web") picked.current = item;
              else item.onPress();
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
      // react-native-web presses on Enter, but on Space only for buttons: a menu item is picked with Space too (once per press).
      {...(Platform.OS === "web"
        ? ({
            onKeyDown: (e: { key: string; repeat?: boolean; preventDefault: () => void }) => {
              if (e.key !== " ") return;
              e.preventDefault();
              if (!e.repeat) onPick();
            },
          } as object)
        : null)}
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
