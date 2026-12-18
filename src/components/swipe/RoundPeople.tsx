/** Who's in a round, and how far each person has got. */
import { MaterialIcons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { useTheme } from "@/src/context/ThemeContext";
import { swipedCount, type Swiper } from "@/src/lib/swipe";
import { radius, spacing } from "@/src/theme/colors";

export function RoundPeople({ swipers, filmIds, myId }: { swipers: Swiper[]; filmIds: number[]; myId: string | null }) {
  const { colors } = useTheme();
  // You first, then everyone else in the order they joined (as listed).
  const people = [...swipers].sort((a, b) => (a.id === myId ? -1 : b.id === myId ? 1 : 0));
  return (
    <View style={styles.row} testID="round-people" accessibilityLabel={`${people.length} ${people.length === 1 ? "person" : "people"} in this round`}>
      {people.map((s) => {
        const done = swipedCount(s, filmIds);
        const finished = done === filmIds.length;
        return (
          <View key={s.id} style={[styles.person, { backgroundColor: colors.surface, borderColor: colors.border }]} testID={`round-person-${s.id === myId ? "me" : s.name}`}>
            <View style={[styles.avatar, { backgroundColor: s.color }]}>
              <AppText variant="label" color="#FFFFFF">
                {(s.name[0] ?? "?").toUpperCase()}
              </AppText>
            </View>
            <AppText variant="label" numberOfLines={1} style={{ maxWidth: 110 }}>
              {s.id === myId ? "You" : s.name}
            </AppText>
            {finished ? (
              <MaterialIcons name="check-circle" size={16} color={colors.success} accessibilityLabel="done" />
            ) : (
              <AppText variant="caption" accessibilityLabel={`${done} of ${filmIds.length} swiped`}>
                {done}/{filmIds.length}
              </AppText>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  person: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 4, paddingLeft: 4, paddingRight: 10, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  avatar: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
