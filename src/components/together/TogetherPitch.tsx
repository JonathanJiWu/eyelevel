import MaterialIcons from "@/src/components/ui/icons";
import { useRouter } from "expo-router";
import React from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { PageTitle } from "@/src/components/ui/Layout";
import { useTheme } from "@/src/context/ThemeContext";
import { spacing } from "@/src/theme/colors";

type IconName = React.ComponentProps<typeof MaterialIcons>["name"];

const LINES: { icon: IconName; title: string; text: string }[] = [
  {
    icon: "person-add",
    title: "Add your friends",
    text: "Send an invite link, find them in your contacts or on GitHub, or search by name.",
  },
  {
    icon: "join-inner",
    title: "See what you all want",
    text: "Your watchlists line up: what you all want, what some want, what only one found.",
  },
  {
    icon: "tune",
    title: "Narrow it down, or let us pick",
    text: "Filter by mood, length or service, then pick one at random.",
  },
];

/** What Watch together does, for people who aren't signed in: three short lines, no boxes. */
export function TogetherPitch() {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <View style={{ gap: spacing.xl }} testID="together-pitch">
      <View style={{ gap: spacing.sm }}>
        <PageTitle>Find the film you’ll all want to watch.</PageTitle>
        <AppText variant="body" style={{ maxWidth: 640 }}>
          Add your friends and eyelevel lines up your watchlists, so “what should we watch?” takes seconds.
        </AppText>
      </View>
      <View style={{ gap: spacing.lg }}>
        {LINES.map((line, i) => (
          <View key={line.title} style={styles.line} testID={`together-line-${i}`}>
            <MaterialIcons name={line.icon} size={24} color={colors.primary} style={styles.icon} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="heading">{line.title}</AppText>
              <AppText variant="muted">{line.text}</AppText>
            </View>
          </View>
        ))}
      </View>
      <View style={styles.actions}>
        <Button
          title="Create a free account"
          onPress={() =>
            router.push({
              pathname: "/register",
              params: { redirect: "/together" },
            })
          }
          testID="together-sign-up"
        />
        <Button
          title="Sign in"
          variant="secondary"
          onPress={() =>
            router.push({
              pathname: "/login",
              params: { redirect: "/together" },
            })
          }
          testID="together-sign-in"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  icon: { marginTop: 2 },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    alignItems: "center",
  },
});
