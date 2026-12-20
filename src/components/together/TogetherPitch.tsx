import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useRouter } from "expo-router";
import React from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { useTheme } from "@/src/context/ThemeContext";
import { radius, spacing } from "@/src/theme/colors";

type IconName = React.ComponentProps<typeof MaterialIcons>["name"];

const STEPS: { icon: IconName; title: string; text: string }[] = [
  {
    icon: "person-add",
    title: "Add your friends",
    text: "Send an invite link, find them in your phone's contacts or on GitHub, or search by name.",
  },
  {
    icon: "join-inner",
    title: "See what you all want",
    text: "Your watchlists line up: the films you all want, the ones some of you want, and what only one of you has found.",
  },
  {
    icon: "tune",
    title: "Narrow it down, or let us pick",
    text: "Filter by mood, length, decade, director or what's on your streaming services, then pick one at random — or find new films none of you has seen.",
  },
];

/** What Watch together does, for people who aren't signed in. */
export function TogetherPitch() {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <View style={{ gap: spacing.xl }} testID="together-pitch">
      <View style={{ gap: spacing.sm }}>
        <AppText variant="eyebrow" color={colors.primary}>
          Watch together
        </AppText>
        <AppText variant="display" accessibilityRole="header">
          Find the film you’ll all want to watch.
        </AppText>
        <AppText variant="body" style={{ maxWidth: 640 }}>
          Add your friends and eyelevel lines up your watchlists — two of you or a whole group — so “what should we watch?” takes seconds, not the
          whole evening.
        </AppText>
      </View>
      <View style={styles.steps}>
        {STEPS.map((step, i) => (
          <View key={step.title} style={[styles.step, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={[styles.icon, { backgroundColor: colors.primarySoft }]}>
              <MaterialIcons name={step.icon} size={22} color={colors.primary} />
            </View>
            <AppText variant="caption">{`0${i + 1}`}</AppText>
            <AppText variant="heading">{step.title}</AppText>
            <AppText variant="muted">{step.text}</AppText>
          </View>
        ))}
      </View>
      <View style={styles.actions}>
        <Button title="Create a free account" onPress={() => router.push({ pathname: "/register", params: { redirect: "/together" } })} testID="together-sign-up" />
        <Button title="Sign in" variant="secondary" onPress={() => router.push({ pathname: "/login", params: { redirect: "/together" } })} testID="together-sign-in" />
        <Button title="Browse films first" variant="ghost" onPress={() => router.navigate("/")} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  steps: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  step: { flexGrow: 1, flexBasis: 240, gap: 6, padding: spacing.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, alignItems: "center" },
});
