import MaterialIcons from "@/src/components/ui/icons";
import React, { useState } from "react";
import { Platform, Pressable, StyleSheet, View, type AccessibilityActionEvent, type GestureResponderEvent } from "react-native";
import { AppText, type AppTextProps } from "@/src/components/ui/AppText";
import { useTheme } from "@/src/context/ThemeContext";
import { isRating, MAX_RATING, MIN_RATING, ratingNumber, ratingWords, starText } from "@/src/lib/ratings";

type IconName = "star" | "star-half" | "star-border";

function iconFor(star: number, value: number | null): IconName {
  if (value === null || value < star - 0.5) return "star-border";
  return value >= star ? "star" : "star-half";
}

/** The room between stars. */
const GAP = 4;
/** A rating's control is at least this high: its box is the target (the web ignores hitSlop). */
const TARGET = 44;

/** The rating a press `x` pixels from the row's left edge gives: the left half of a star half of it, the right half (and the room after it) all of it. */
function ratingAt(x: number, size: number): number {
  const slot = Math.min(4, Math.max(0, Math.floor(x / (size + GAP))));
  return slot + (x - slot * (size + GAP) < size / 2 ? 0.5 : 1);
}

/**
 * Where a pointer is from the row's left edge: a click's or a mouse's on the
 * web, a touch's in the app (the stars inside take no touches). None for a
 * key: react-native-web presses on Enter with the browser's own key event,
 * which has no nativeEvent.
 */
function pointerX(event: GestureResponderEvent | { nativeEvent?: unknown; currentTarget: unknown }): number | null {
  const native = event.nativeEvent as { clientX?: number; locationX?: number } | undefined;
  if (!native) return null;
  if (Platform.OS === "web") {
    return typeof native.clientX === "number" ? native.clientX - (event.currentTarget as HTMLElement).getBoundingClientRect().left : null;
  }
  return typeof native.locationX === "number" ? native.locationX : null;
}

/**
 * Half-star rating, as on Letterboxd: the left half of a star gives half a
 * star, the right half the whole one. Tapping the current rating clears it.
 * Hovering (with a mouse) previews a rating before it's chosen.
 *
 * The row of stars is one control, at least 44 high, so all of it is the
 * target: a slider to a screen reader, named `name` (the label over it), its
 * value the stars ("4½ stars", "No rating"). Swipe up or down in the app; the
 * arrow keys, Home and End on the web, where going below half a star clears
 * it. Enter does nothing, and neither does a screen reader's double-tap on
 * the web (a click with detail 0, at the middle): only where you press picks
 * stars. Each half of a star keeps a test id (`rate-4.5`), with no role of
 * its own.
 */
export function HalfStarRating({
  value,
  onChange,
  size = 28,
  disabled,
  testIDPrefix = "rate",
  name = "Your rating",
}: {
  value: number | null;
  onChange?: (value: number | null) => void;
  size?: number;
  disabled?: boolean;
  testIDPrefix?: string;
  /** The slider's name: the label over it. */
  name?: string;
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

  const up = () => onChange(Math.min(MAX_RATING, (current ?? 0) + 0.5));
  const down = () => onChange((current ?? 0) - 0.5 >= MIN_RATING ? (current ?? 0) - 0.5 : null);
  const step = (event: AccessibilityActionEvent) => {
    if (disabled) return;
    if (event.nativeEvent.actionName === "increment") up();
    if (event.nativeEvent.actionName === "decrement") down();
  };
  const keys: Record<string, () => void> = { ArrowRight: up, ArrowUp: up, ArrowLeft: down, ArrowDown: down, Home: () => onChange(MIN_RATING), End: () => onChange(MAX_RATING) };
  // Its value, apart from its name: "4½ stars", "No rating".
  const valueText = ratingWords(current);

  return (
    <Pressable
      accessibilityRole="adjustable"
      accessibilityLabel={name}
      accessibilityValue={{ min: 0, max: MAX_RATING, now: current ?? 0, text: valueText }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={step}
      disabled={disabled}
      onPress={(event) => {
        // On the web a screen reader's double-tap is a click with detail 0, at the middle: it isn't a choice of stars.
        if (Platform.OS === "web" && (event.nativeEvent as { detail?: number } | undefined)?.detail === 0) return;
        // Nor is Enter (no pointer): a slider takes the arrow keys.
        const x = pointerX(event);
        if (x === null) return;
        const v = ratingAt(x, size);
        setHover(null);
        onChange(current === v ? null : v);
      }}
      {...(Platform.OS === "web"
        ? ({
            // react-native-web reads these, not accessibilityValue.
            "aria-valuemin": 0,
            "aria-valuemax": MAX_RATING,
            "aria-valuenow": current ?? 0,
            "aria-valuetext": valueText,
            onPointerMove: (event: { nativeEvent: unknown; currentTarget: unknown }) => {
              const x = pointerX(event);
              if (!disabled && x !== null) setHover(ratingAt(x, size));
            },
            onPointerLeave: () => setHover(null),
            onKeyDown: (event: { key: string; preventDefault: () => void }) => {
              const move = keys[event.key];
              if (!move || disabled) return;
              event.preventDefault();
              move();
            },
          } as object)
        : null)}
      style={[styles.control, { width: 5 * size + 4 * GAP, opacity: disabled ? 0.55 : 1 }]}
      testID={`${testIDPrefix}-stars`}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const lit = shown !== null && star - 0.5 <= shown;
        return (
          <View key={star} style={styles.inert}>
            <MaterialIcons name={iconFor(star, shown)} size={size} color={lit ? (hover !== null ? colors.primary : colors.star) : colors.textMuted} />
          </View>
        );
      })}
      {/* Where each half of a star is, for the tests (the row itself takes the press). */}
      <View style={[styles.halves, { pointerEvents: Platform.OS === "web" ? "box-none" : "none" }]}>
        {[0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((v) => (
          <View key={v} testID={`${testIDPrefix}-${v}`} style={{ width: v % 1 ? size / 2 : size / 2 + (v < MAX_RATING ? GAP : 0) }} />
        ))}
      </View>
    </Pressable>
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
  // At least 44 × 44 around the heart: the box is the target (the web ignores hitSlop).
  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      aria-checked={liked}
      accessibilityLabel={label ?? "Like"}
      disabled={disabled}
      onPress={onToggle}
      style={({ pressed }) => [styles.heart, { minWidth: Math.max(TARGET, size), minHeight: Math.max(TARGET, size), opacity: disabled ? 0.5 : pressed ? 0.7 : 1 }]}
    >
      {icon}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: GAP },
  control: { flexDirection: "row", alignItems: "center", gap: GAP, minHeight: TARGET },
  halves: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, flexDirection: "row" },
  heart: { alignItems: "center", justifyContent: "center" },
  inert: { pointerEvents: "none" },
  starText: { letterSpacing: 1 },
});
