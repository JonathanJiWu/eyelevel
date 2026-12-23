import React from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { AboutBlock } from "@/src/components/About";
import { BARS_SCROLL_THROTTLE, useHideBarsOnScroll } from "@/src/components/AutoHideBars";
import { AppText } from "@/src/components/ui/AppText";
import { PageTitle } from "@/src/components/ui/Layout";
import { useTheme } from "@/src/context/ThemeContext";
import { spacing } from "@/src/theme/colors";

/** Only allow in-app paths as post-auth redirects (prevents open redirects). */
export function safeRedirect(value: unknown): string {
  if (typeof value !== "string") return "/";
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("://")) return "/";
  if (["/login", "/register", "/forgot-password"].some((p) => value.startsWith(p))) return "/";
  return value;
}

/** Sign in, Create account and Reset password: the form, then About (privacy, the community rules, the appearance). */
export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  const hideBarsOnScroll = useHideBarsOnScroll();
  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        onScroll={hideBarsOnScroll}
        scrollEventThrottle={hideBarsOnScroll ? BARS_SCROLL_THROTTLE : undefined}
      >
        <View style={styles.column}>
          <View style={styles.form} testID="auth-form">
            <View style={{ gap: spacing.xs }}>
              <PageTitle>{title}</PageTitle>
              {subtitle ? <AppText variant="muted">{subtitle}</AppText> : null}
            </View>
            {children}
          </View>
          <View style={styles.about}>
            <AboutBlock />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, justifyContent: "center", padding: spacing.lg },
  column: {
    width: "100%",
    maxWidth: 440,
    alignSelf: "center",
    gap: spacing.lg,
  },
  form: { gap: spacing.md },
  // With the column's gap, a section's 24 below the form.
  about: { marginTop: spacing.sm },
});
