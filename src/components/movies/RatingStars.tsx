import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { useTheme } from "@/src/context/ThemeContext";
import { fonts } from "@/src/theme/fonts";

/** Compact TMDB review score badge (0–10), shown on posters. */
export function ScoreBadge({ score }: { score: number }) {
  const { colors } = useTheme();
  if (!score) return null;
  return (
    <View style={styles.badge} accessibilityLabel={`TMDB score ${score.toFixed(1)} out of 10`}>
      <MaterialIcons name="star" size={10} color={colors.star} />
      <AppText style={styles.badgeText} color="#F6F0E4">
        {score.toFixed(1)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 2,
    backgroundColor: "rgba(14,13,11,0.8)",
  },
  badgeText: { fontSize: 11, lineHeight: 13, fontFamily: fonts.mono },
});
