/**
 * Watch together on Discover: one slim row that leads to it. It is the same
 * height for everyone, signed in or not, from the first paint, so the films
 * below never move when the page learns who is looking.
 */
import { MaterialIcons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { useTheme } from "@/src/context/ThemeContext";
import { useResponsive } from "@/src/hooks/useResponsive";
import { useTabNavigation } from "@/src/lib/navigation";
import { radius, spacing } from "@/src/theme/colors";

export const TOGETHER_BANNER_HEIGHT = 60;

type Hover = { hovered?: boolean; pressed: boolean };

export function TogetherBanner() {
  const { colors } = useTheme();
  const { isPhone } = useResponsive();
  const { showTab } = useTabNavigation();
  return (
    <LinkPressable
      href="/together"
      onPress={() => showTab("/together")}
      accessibilityLabel="Watch together: find the films you and your friends all want to watch"
      testID="together-banner"
      style={({ hovered, pressed }: Hover) => [
        styles.banner,
        { backgroundColor: colors.primarySoft, borderColor: hovered ? colors.primary : colors.border, opacity: pressed ? 0.9 : 1 },
      ]}
    >
      {({ hovered }: Hover) => (
        <>
          <View style={[styles.icon, { backgroundColor: colors.primary }]}>
            <MaterialIcons name="join-inner" size={20} color={colors.primaryText} />
          </View>
          <View style={styles.text}>
            <AppText variant="eyebrow" color={colors.primary} numberOfLines={1}>
              Watch together
            </AppText>
            <AppText variant="label" numberOfLines={1}>
              {isPhone ? "Find the films you’ll all want to watch" : "Pick a friend, or a few, and find the films you all want to watch"}
            </AppText>
          </View>
          <MaterialIcons name="arrow-forward" size={20} color={hovered ? colors.primary : colors.textMuted} />
        </>
      )}
    </LinkPressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    height: TOGETHER_BANNER_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    marginTop: spacing.sm,
  },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, minWidth: 0, gap: 2 },
});
