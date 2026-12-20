import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React, { useState } from "react";
import { Pressable, StyleSheet, View, type AccessibilityActionEvent } from "react-native";
import { AppText, type AppTextProps } from "@/src/components/ui/AppText";
import { useTheme } from "@/src/context/ThemeContext";
import { isRating, MAX_RATING, MIN_RATING, ratingNumber, ratingWords, starText } from "@/src/lib/ratings";

type IconName = "star" | "star-half" | "star-border";

function iconFor(star: number, value: number | null): IconName {
  if (value === null || value < star - 0.5) return "star-border";
  return value >= star ? "star" : "star-half";
}

/**
 * Half-star rating, as on Letterboxd: the left half of a star gives half a
 * star, the right half the whole one. Tapping the current rating clears it.
 * Hovering (with a mouse) previews a rating before it's chosen.
 */
export function HalfStarRating({
  value,
  onChange,
  size = 28,
  disabled,
  testIDPrefix = "rate",
}: {
  value: number | null;
  onChange?: (value: number | null) => void;
  size?: number;
  disabled?: boolean;
  testIDPrefix?: string;
}) {
  const { colors } = useTheme();
  const [hover, setHover] = useState<number | null>(null);
  const current = isRating(value) ? value : null;
  const shown = hover ?? current;
  const label = current === null ? "Not rated" : `Rated ${ratingNumber(current)} of 5`;

  if (!onChange) {
    return (
      <View style={styles.row} accessibilityRole="image" accessibilityLabel={label}>
        {[1, 2, 3, 4, 5].map((star) => (
          <MaterialIcons key={star} name={iconFor(star, current)} size={size} color={current !== null && star - 0.5 <= current ? colors.star : colors.textMuted} />
        ))}
      </View>
    );
  }

  const step = (event: AccessibilityActionEvent) => {
    if (disabled) return;
    const base = current ?? 0;
    if (event.nativeEvent.actionName === "increment") onChange(Math.min(MAX_RATING, base + 0.5));
    if (event.nativeEvent.actionName === "decrement") onChange(base - 0.5 >= MIN_RATING ? base - 0.5 : null);
  };

  return (
    <View
      style={styles.row}
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={step}
      onPointerLeave={() => setHover(null)}
      testID={`${testIDPrefix}-stars`}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const lit = shown !== null && star - 0.5 <= shown;
        return (
          <View key={star} style={{ width: size, height: size }}>
            <MaterialIcons
              name={iconFor(star, shown)}
              size={size}
              color={lit ? (hover !== null ? colors.primary : colors.star) : colors.textMuted}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.halves}>
              {[star - 0.5, star].map((v) => (
                <Pressable
                  key={v}
                  testID={`${testIDPrefix}-${v}`}
                  accessibilityRole="button"
                  accessibilityLabel={current === v ? "Clear rating" : `Rate ${ratingWords(v)}`}
                  disabled={disabled}
                  hitSlop={{ top: 6, bottom: 6 }}
                  onHoverIn={() => setHover(v)}
                  onHoverOut={() => setHover((h) => (h === v ? null : h))}
                  onPress={() => {
                    setHover(null);
                    onChange(current === v ? null : v);
                  }}
                  style={styles.half}
                />
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** A rating as stars in text ("★★★½"), in the star color. */
export function StarText({ rating, style, ...rest }: { rating: number | null | undefined } & Omit<AppTextProps, "children">) {
  const { colors } = useTheme();
  if (!isRating(rating)) return null;
  return (
    <AppText accessibilityLabel={ratingWords(rating)} color={colors.star} style={[styles.starText, style]} {...rest}>
      {starText(rating)}
    </AppText>
  );
}

/** The heart: shows (and, with `onToggle`, sets) whether a film is liked. */
export function LikeHeart({
  liked,
  onToggle,
  size = 26,
  disabled,
  testID,
  label,
}: {
  liked: boolean;
  onToggle?: () => void;
  size?: number;
  disabled?: boolean;
  testID?: string;
  label?: string;
}) {
  const { colors } = useTheme();
  const icon = <MaterialIcons name={liked ? "favorite" : "favorite-border"} size={size} color={liked ? colors.danger : colors.textMuted} />;
  if (!onToggle) return <View accessibilityLabel={liked ? "Liked" : undefined}>{icon}</View>;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      aria-checked={liked}
      accessibilityLabel={label ?? "Like"}
      disabled={disabled}
      hitSlop={6}
      onPress={onToggle}
      style={({ pressed }) => ({ opacity: disabled ? 0.5 : pressed ? 0.7 : 1 })}
    >
      {icon}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 2 },
  halves: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, flexDirection: "row" },
  half: { flex: 1 },
  starText: { letterSpacing: 1 },
});
