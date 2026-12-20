/**
 * Who's in a round, and how far each person has got. The person who started
 * it can take out someone who hasn't finished (onRemove), say someone who
 * left: matches only count once everyone in the round has swiped.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { LiveText } from "@/src/components/ui/LiveText";
import { useTheme } from "@/src/context/ThemeContext";
import { firstLetter, swipedCount, type Swiper } from "@/src/lib/swipe";
import { radius, spacing } from "@/src/theme/colors";

export function RoundPeople({
  swipers,
  filmIds,
  myId,
  onRemove,
}: {
  swipers: Swiper[];
  filmIds: number[];
  myId: string | null;
  onRemove?: (person: Swiper) => void;
}) {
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
                {firstLetter(s.name)}
              </AppText>
            </View>
            <AppText variant="label" numberOfLines={1} style={{ maxWidth: 110 }}>
              {s.id === myId ? "You" : s.name}
            </AppText>
            {finished ? (
              <MaterialIcons name="check-circle" size={16} color={colors.success} accessibilityLabel="done" />
            ) : (
              <LiveText variant="caption" accessibilityLabel={`${done} of ${filmIds.length} swiped`}>
                {`${done}/${filmIds.length}`}
              </LiveText>
            )}
            {onRemove && !finished && s.id !== myId ? (
              <Pressable
                onPress={() => onRemove(s)}
                accessibilityRole="button"
                accessibilityLabel={`Take ${s.name} out of this round`}
                hitSlop={8}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, marginLeft: 2 })}
                testID={`round-remove-${s.name}`}
              >
                <MaterialIcons name="close" size={16} color={colors.textMuted} />
              </Pressable>
            ) : null}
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
