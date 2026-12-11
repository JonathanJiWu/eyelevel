import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Platform } from "react-native";
import { Button } from "@/src/components/ui/Button";
import { googleSignInEnabled } from "@/src/config/env";
import { useAuth } from "@/src/context/AuthContext";
import { friendlyError } from "@/src/lib/errors";

/**
 * "Continue with Google" for the sign-in and sign-up pages (web only). Signs in
 * with a Google account, which creates the eyelevel account on first use, then
 * returns to `redirect`. The page keeps its own form state in step through
 * `onBusyChange` and shows errors from `onError`.
 */
export function ContinueWithGoogle({
  redirect,
  disabled,
  onBusyChange,
  onError,
}: {
  redirect: string;
  disabled?: boolean;
  onBusyChange: (busy: boolean) => void;
  onError: (message: string | null) => void;
}) {
  const router = useRouter();
  const { configured, signInWithGoogle } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!googleSignInEnabled || Platform.OS !== "web") return null;

  const start = async () => {
    setBusy(true);
    onBusyChange(true);
    onError(null);
    try {
      await signInWithGoogle();
      router.dismissTo(redirect as never);
    } catch (e) {
      onError(friendlyError(e, "Google sign-in failed."));
      setBusy(false);
      onBusyChange(false);
    }
  };

  return (
    <Button
      title="Continue with Google"
      icon="login"
      variant="outline"
      onPress={start}
      loading={busy}
      disabled={!configured || disabled || busy}
      fullWidth
      testID="google-sign-in"
    />
  );
}
