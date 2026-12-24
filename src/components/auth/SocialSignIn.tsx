import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { SignUpAgreement } from "@/src/components/safety/RulesAgreement";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { googleWebClientId, signInProviders, type SignInProvider } from "@/src/config/env";
import { useAuth } from "@/src/context/AuthContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useTheme } from "@/src/context/ThemeContext";
import { connectedMessage, PROVIDER_LABELS } from "@/src/lib/authProviders";
import { friendlyError } from "@/src/lib/errors";
import { spacing } from "@/src/theme/colors";

/**
 * "Continue with Google / GitHub / Facebook" for the sign-in and sign-up pages
 * (on the web, which ones comes from EXPO_PUBLIC_SIGN_IN_PROVIDERS; in the
 * apps, Google once EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID is set). Signing in
 * creates the eyelevel account on first use, then returns to `redirect`, so the
 * buttons say that creating an account agrees to the community rules. The
 * page keeps its own form in step through `onBusyChange` and shows errors from
 * `onError`.
 */
export function SocialSignIn({
  redirect,
  disabled,
  findable,
  showAgreement = true,
  onBusyChange,
  onError,
}: {
  redirect: string;
  disabled?: boolean;
  /** The sign-up page's "Let friends find me", for an account the sign-in creates. */
  findable?: boolean;
  /** False where the page says it already, once for its own form and these buttons (sign-up). */
  showAgreement?: boolean;
  onBusyChange: (busy: boolean) => void;
  onError: (message: string | null) => void;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const { toast } = useFeedback();
  const { configured, signInWithProvider } = useAuth();
  const [busy, setBusy] = useState<SignInProvider | null>(null);
  // The apps offer Google (with Google's own sign-in screen) once it's set up for them.
  // The Android app has Google's own sign-in (iOS would need its own client, not set up).
  const providers: SignInProvider[] = Platform.OS === "web" ? signInProviders : Platform.OS === "android" && googleWebClientId ? ["google"] : [];
  if (!providers.length) return null;

  const start = async (provider: SignInProvider) => {
    setBusy(provider);
    onBusyChange(true);
    onError(null);
    try {
      const { linked } = await signInWithProvider(provider, findable === undefined ? undefined : { findable });
      if (linked) toast(connectedMessage(linked));
      router.dismissTo(redirect as never);
    } catch (e) {
      onError(friendlyError(e, `${PROVIDER_LABELS[provider]} sign-in failed.`));
      setBusy(null);
      onBusyChange(false);
    }
  };

  return (
    <View style={{ gap: spacing.sm }} testID="social-sign-in">
      <View style={styles.divider} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={[styles.rule, { backgroundColor: colors.border }]} />
        <AppText variant="caption">or</AppText>
        <View style={[styles.rule, { backgroundColor: colors.border }]} />
      </View>
      {providers.map((provider) => (
        <Button
          key={provider}
          title={`Continue with ${PROVIDER_LABELS[provider]}`}
          variant="secondary"
          onPress={() => start(provider)}
          loading={busy === provider}
          disabled={!configured || disabled || busy !== null}
          fullWidth
          testID={`${provider}-sign-in`}
        />
      ))}
      {showAgreement ? <SignUpAgreement /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  divider: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
});
