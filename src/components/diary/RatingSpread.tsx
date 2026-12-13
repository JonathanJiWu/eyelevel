import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { useTheme } from "@/src/context/ThemeContext";
import { ratingSpread } from "@/src/lib/diary";
import { ratingNumber, ratingWords, RATING_STEPS } from "@/src/lib/ratings";

/** One series, one color: the star amber, a step deeper in dark mode so the columns sit inside the readable band. */
const BAR = { light: "#B5761C", dark: "#C98A2B" };

/**
 * How someone rates films, as on Letterboxd: a column for each rating from
 * ½ to 5 stars. The ends are labelled; hovering, focusing or tapping a
 * column reads out its count, and screen readers get every count.
 */
export function RatingSpread({ ratings, label, height = 52 }: { ratings: readonly (number | null | undefined)[]; label: string; height?: number }) {
  const { colors, isDark } = useTheme();
  const counts = useMemo(() => ratingSpread(ratings), [ratings]);
  const total = counts.reduce((sum, n) => sum + n, 0);
  const max = Math.max(1, ...counts);
  const average = total ? counts.reduce((sum, n, i) => sum + n * RATING_STEPS[i], 0) / total : null;
  const [active, setActive] = useState<number | null>(null);

  if (!total) {
    return (
      <View testID="rating-spread">
        <AppText variant="label">{label}</AppText>
        <AppText variant="caption">No ratings yet</AppText>
      </View>
    );
  }
  const films = (n: number) => `${n.toLocaleString()} film${n === 1 ? "" : "s"}`;
  const readout = active === null ? `${films(total)} · average ${ratingNumber(Math.round(average! * 10) / 10)}` : `${films(counts[active])} · ${ratingWords(RATING_STEPS[active])}`;
  return (
    <View
      testID="rating-spread"
      accessibilityRole="summary"
      accessibilityLabel={`${label}: ${counts.map((n, i) => `${ratingWords(RATING_STEPS[i])}, ${n}`).join("; ")}`}
    >
      <View style={styles.head}>
        <AppText variant="label">{label}</AppText>
        <AppText variant="caption" testID="rating-spread-readout">
          {readout}
        </AppText>
      </View>
      <View style={[styles.plot, { height, borderBottomColor: colors.border }]} onPointerLeave={() => setActive(null)}>
        {counts.map((n, i) => (
          <Pressable
            key={i}
            accessibilityLabel={`${ratingWords(RATING_STEPS[i])}: ${films(n)}`}
            onHoverIn={() => setActive(i)}
            onFocus={() => setActive(i)}
            onBlur={() => setActive((a) => (a === i ? null : a))}
            onPress={() => setActive((a) => (a === i ? null : i))}
            style={styles.slot}
            testID={`rating-spread-${RATING_STEPS[i]}`}
          >
            {n ? (
              <View
                style={[
                  styles.bar,
                  {
                    height: Math.max(2, (n / max) * height),
                    backgroundColor: isDark ? BAR.dark : BAR.light,
                    opacity: active === null || active === i ? 1 : 0.45,
                  },
                ]}
              />
            ) : null}
          </Pressable>
        ))}
      </View>
      <View style={styles.ends}>
        <AppText variant="caption">½★</AppText>
        <AppText variant="caption">★★★★★</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 6, flexWrap: "wrap" },
  plot: { flexDirection: "row", alignItems: "flex-end", gap: 2, borderBottomWidth: StyleSheet.hairlineWidth },
  slot: { flex: 1, height: "100%", justifyContent: "flex-end", alignItems: "center" },
  // Thin columns (24px at most) with a 4px rounded top, square on the baseline.
  bar: { width: "100%", maxWidth: 24, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  ends: { flexDirection: "row", justifyContent: "space-between", marginTop: 3 },
});
