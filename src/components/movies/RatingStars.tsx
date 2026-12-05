import { MaterialIcons } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { useTheme } from "@/src/context/ThemeContext";
import { fonts } from "@/src/theme/fonts";

/** 1–5 star rating. Tap the current rating again to clear it. */
export function RatingStars({
  value,
  onChange,
  size = 26,
  disabled,
}: {
  value: number | null;
  onChange?: (value: number | null) => void;
  size?: number;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.row} accessibilityRole={onChange ? "adjustable" : "image"} accessibilityLabel={value ? `Rated ${value} of 5` : "Not rated"}>
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = value !== null && star <= value;
        const icon = <MaterialIcons name={filled ? "star" : "star-border"} size={size} color={filled ? colors.star : colors.textMuted} />;
        if (!onChange) return <View key={star}>{icon}</View>;
        return (
          <Pressable
            key={star}
            testID={`rate-${star}`}
            accessibilityRole="button"
            accessibilityLabel={value === star ? `Clear rating` : `Rate ${star} star${star > 1 ? "s" : ""}`}
            disabled={disabled}
            hitSlop={4}
            onPress={() => onChange(value === star ? null : star)}
          >
            {icon}
          </Pressable>
        );
      })}
    </View>
  );
}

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
  row: { flexDirection: "row", gap: 2 },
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
