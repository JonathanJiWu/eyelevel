/**
 * Checks on the signed-in account that come before anything else:
 *
 * - Confirm your email: until the address is confirmed this covers the app,
 *   and nothing is set up or saved (see `needsConfirmation` in AuthContext).
 * - What was removed: ways to sign in added before the address was confirmed
 *   (removeEarlierSignIns in AuthContext), and a new password.
 *
 * The app stays mounted underneath, so people carry on where they were.
 */
import React, { useCallback, useEffect, useState } from "react";
import { AppState, Modal, Platform, ScrollView, StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Card } from "@/src/components/ui/Layout";
import { Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { useAuth, type SignInCheck, type SignInMethod } from "@/src/context/AuthContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useTheme } from "@/src/context/ThemeContext";
import { errorCode, friendlyError } from "@/src/lib/errors";
import { validatePassword } from "@/src/lib/validation";
import { spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";

export function AccountChecks() {
  const { needsConfirmation, signInCheck } = useAuth();
  if (needsConfirmation) return <ConfirmEmail />;
  if (signInCheck) return <RemovedSignIns check={signInCheck} />;
  return null;
}

/** A full-screen panel over the app, in the style of the sign-in pages. */
function Panel({ title, testID, children }: { title: string; testID: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <Modal visible transparent animationType="none" onRequestClose={() => undefined}>
      {/* Opaque, so nothing of the app shows through. */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.column} testID={testID} accessibilityViewIsModal {...({ role: "dialog", "aria-modal": true, "aria-label": title } as object)}>
            <AppText style={[styles.brand, { color: colors.textStrong }]}>
              eye<AppText style={[styles.brand, { color: colors.primary }]}>level</AppText>
            </AppText>
            <Card style={{ gap: spacing.md }}>
              <AppText variant="display" accessibilityRole="header">
                {title}
              </AppText>
              {children}
            </Card>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const RESEND_WAIT_MS = 60_000;
const CHECK_EVERY_MS = 5_000;
const STOP_CHECKING_AFTER_MS = 15 * 60_000;

function ConfirmEmail() {
  const { user, confirmationSent, checkConfirmation, resendVerification, signOut } = useAuth();
  const { toast } = useFeedback();
  const [checking, setChecking] = useState(false);
  const [notYet, setNotYet] = useState(false);
  const [sending, setSending] = useState(false);
  const [justSent, setJustSent] = useState(false);
  const email = user?.email ?? null;
  // Signing up with a password sends the link; for an account made with GitHub
  // or Facebook it's sent on request.
  const sent = confirmationSent || Boolean(user?.providerData.some((p) => p.providerId === "password"));

  // Checks by itself every few seconds, and when people come back from their email.
  useEffect(() => {
    const quietly = () => void checkConfirmation().catch(() => false);
    const every = setInterval(quietly, CHECK_EVERY_MS);
    const stop = setTimeout(() => clearInterval(every), STOP_CHECKING_AFTER_MS);
    let unlisten = () => {};
    if (Platform.OS === "web" && typeof document !== "undefined") {
      const onVisible = () => {
        if (document.visibilityState === "visible") quietly();
      };
      document.addEventListener("visibilitychange", onVisible);
      window.addEventListener("focus", quietly);
      unlisten = () => {
        document.removeEventListener("visibilitychange", onVisible);
        window.removeEventListener("focus", quietly);
      };
    } else {
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") quietly();
      });
      unlisten = () => subscription.remove();
    }
    return () => {
      clearInterval(every);
      clearTimeout(stop);
      unlisten();
    };
  }, [checkConfirmation]);

  const check = useCallback(async () => {
    setChecking(true);
    setNotYet(false);
    try {
      if (!(await checkConfirmation())) setNotYet(true);
    } catch (e) {
      toast(friendlyError(e, "We couldn't check. Please try again."), { type: "error" });
    } finally {
      setChecking(false);
    }
  }, [checkConfirmation, toast]);

  const send = useCallback(async () => {
    setSending(true);
    try {
      await resendVerification();
      setJustSent(true);
      setTimeout(() => setJustSent(false), RESEND_WAIT_MS);
      toast("Sent. It can take a minute to arrive; check your spam folder too.");
    } catch (e) {
      toast(friendlyError(e, "We couldn't send the link. Please try again."), { type: "error" });
    } finally {
      setSending(false);
    }
  }, [resendVerification, toast]);

  if (!email) {
    return (
      <Panel title="Sign in another way" testID="confirm-email">
        <AppText>This account has no email address to confirm, so it can&apos;t be used on eyelevel. Sign in with your email address or Google instead.</AppText>
        <Button title="Sign out" variant="secondary" onPress={() => void signOut()} testID="confirm-email-sign-out" />
      </Panel>
    );
  }

  return (
    <Panel title="Confirm your email" testID="confirm-email">
      {sent ? (
        <AppText>
          We sent a link to <AppText style={{ fontFamily: fonts.sansSemiBold }}>{email}</AppText>. Open it, then come back here.
        </AppText>
      ) : (
        <AppText>
          To start using eyelevel, confirm your email address: <AppText style={{ fontFamily: fonts.sansSemiBold }}>{email}</AppText>. We&apos;ll send you a link.
        </AppText>
      )}
      <AppText variant="muted">Until then nothing is saved. It makes sure no one else can use your email address on eyelevel.</AppText>
      {notYet ? (
        <Notice tone="warning" testID="confirm-email-not-yet">
          Not confirmed yet. Open the link in the email from eyelevel (it may be in spam), then try again.
        </Notice>
      ) : null}
      <View style={styles.actions}>
        {sent ? (
          <>
            <Button title="I've confirmed it" loading={checking} onPress={check} testID="confirm-email-check" />
            <Button
              title={justSent ? "Sent" : "Send the link again"}
              variant="secondary"
              loading={sending}
              disabled={justSent}
              onPress={send}
              testID="confirm-email-resend"
            />
          </>
        ) : (
          <Button title="Send me the link" loading={sending} onPress={send} testID="confirm-email-send" />
        )}
      </View>
      <Button title="Use a different account" variant="ghost" size="sm" style={{ alignSelf: "flex-start" }} onPress={() => void signOut()} testID="confirm-email-sign-out" />
    </Panel>
  );
}

const methodName = (method: SignInMethod) => (method.detail ? `${method.label} (${method.detail})` : method.label);
const inSentence = (name: string, index: number) => (index > 0 && name.startsWith("A ") ? `a${name.slice(1)}` : name);

function listOf(names: string[]): string {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function RemovedSignIns({ check }: { check: SignInCheck }) {
  const { setNewPassword, finishSignInCheck, signOut } = useAuth();
  const { toast } = useFeedback();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [current, setCurrent] = useState("");
  const [askCurrent, setAskCurrent] = useState(false);
  const [errors, setErrors] = useState<{ password?: string | null; confirm?: string | null; current?: string | null; form?: string | null }>({});
  const [saving, setSaving] = useState(false);
  const one = check.removed.length === 1;
  const names = check.removed.map(methodName).map(inSentence);

  const save = async () => {
    const next = { password: validatePassword(password), confirm: password === confirm ? null : "Passwords don't match.", current: askCurrent && !current ? "Enter your current password." : null };
    setErrors(next);
    if (next.password || next.confirm || next.current) return;
    setSaving(true);
    try {
      await setNewPassword(password, askCurrent ? current : undefined);
      toast("Password changed. This account is signed out everywhere else.");
    } catch (e) {
      const code = errorCode(e);
      if (code === "auth/requires-recent-login") {
        setAskCurrent(true);
        setErrors({ form: "For your security, enter your current password too." });
      } else if (code === "auth/wrong-password" || code === "auth/invalid-credential") {
        setErrors({ current: "That's not your current password." });
      } else if (code === "auth/weak-password" || code === "auth/password-does-not-meet-requirements") {
        setErrors({ password: friendlyError(e) });
      } else {
        setErrors({ form: friendlyError(e, "We couldn't change your password. Please try again.") });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel title={one ? `We removed ${check.removed[0].label === "A password" ? "a password" : check.removed[0].label}` : "We removed some ways to sign in"} testID="removed-sign-ins">
      <AppText>
        {listOf(names)} could also sign in to this account. {one ? "It was" : "They were"} added before you confirmed your email address, so it may not have been
        you. {one ? "It can't" : "They can't"} sign in any more. If it was you, you can connect {one ? "it" : "them"} again.
      </AppText>
      {check.newPassword ? (
        <>
          <AppText variant="muted">Choose a new password. That signs this account out on every other device.</AppText>
          {errors.form ? <Notice tone="danger">{errors.form}</Notice> : null}
          {askCurrent ? (
            <TextField label="Current password" value={current} onChangeText={setCurrent} password autoComplete="current-password" error={errors.current} testID="removed-current-password" />
          ) : null}
          <TextField
            label="New password"
            value={password}
            onChangeText={setPassword}
            password
            autoComplete="new-password"
            error={errors.password}
            helper="At least 8 characters, including a letter and a number."
            testID="removed-new-password"
          />
          <TextField label="Confirm new password" value={confirm} onChangeText={setConfirm} password autoComplete="new-password" error={errors.confirm} testID="removed-confirm-password" onSubmitEditing={save} />
          <View style={styles.actions}>
            <Button title="Save new password" loading={saving} onPress={save} testID="removed-save-password" />
            <Button title="Sign out" variant="secondary" onPress={() => void signOut()} testID="removed-sign-out" />
          </View>
        </>
      ) : (
        <Button title="OK" onPress={finishSignInCheck} testID="removed-ok" style={{ alignSelf: "flex-start" }} />
      )}
    </Panel>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, justifyContent: "center", padding: spacing.lg },
  column: { width: "100%", maxWidth: 480, alignSelf: "center", gap: spacing.lg },
  brand: { fontFamily: fonts.displayItalic, fontSize: 40, lineHeight: 44, textAlign: "center", letterSpacing: -0.5 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
