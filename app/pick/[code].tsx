import { useLocalSearchParams } from "expo-router";
import type { Metadata } from "expo-server";
import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SendStatus } from "@/src/components/send/SendStatus";
import { AppText } from "@/src/components/ui/AppText";
import { EmptyState, ErrorState, LoadingState } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { subscribeSend } from "@/src/data/sends";
import type { Send } from "@/src/data/types";
import { errorCode, friendlyError } from "@/src/lib/errors";
import { canUseFirebase, withFirebase } from "@/src/lib/firebase";
import { PICK_METADATA } from "@/src/lib/pageMetadata";
import { spacing } from "@/src/theme/colors";

/**
 * What a send's link shows when it's shared in a chat app. Every send has the
 * same page, built with the site, so it says what a send is, not whose.
 */
export function generateMetadata(): Metadata {
  return PICK_METADATA;
}

type State = { status: "loading" } | { status: "ready"; send: Send } | { status: "unavailable" } | { status: "error"; message: string };

/**
 * A list sent by link (/pick/<code>). Its sender sees who is going through it
 * and can stop sharing. A link that's stopped, expired, unknown, or closed to
 * you reads the same: "This link isn't available".
 */
export default function PickScreen() {
  const params = useLocalSearchParams<{ code: string }>();
  const code = typeof params.code === "string" ? params.code.toUpperCase() : "";
  const { user, initializing } = useAuth();
  const uid = user?.uid ?? null;
  const [state, setState] = useState<State>({ status: "loading" });

  // Wait for the sign-in to be restored: what you may read depends on who you are.
  useEffect(() => {
    if (initializing) return;
    setState({ status: "loading" });
    if (!code) {
      setState({ status: "unavailable" });
      return;
    }
    if (!canUseFirebase()) {
      setState({ status: "error", message: "Sent lists need the app's database, which isn't set up here." });
      return;
    }
    const failed = (e: unknown) => setState({ status: "error", message: friendlyError(e, "We couldn't open this link.") });
    return withFirebase(
      ({ db }) =>
        subscribeSend(
          db,
          code,
          (send) => setState(send ? { status: "ready", send } : { status: "unavailable" }),
          // The rules refuse a send that's stopped, expired, unknown or blocked alike.
          (e) => (errorCode(e) === "permission-denied" ? setState({ status: "unavailable" }) : failed(e)),
        ),
      failed,
    );
  }, [code, uid, initializing]);

  return (
    <ScrollView contentContainerStyle={styles.page} testID="pick-screen">
      <View style={styles.column}>
        {state.status === "loading" ? <LoadingState label="Opening the link…" /> : null}
        {state.status === "unavailable" ? (
          <EmptyState icon="link-off" title="This link isn't available" message="It may have been stopped, or it has expired." testID="pick-unavailable" />
        ) : null}
        {state.status === "error" ? <ErrorState message={state.message} /> : null}
        {state.status === "ready" && uid === state.send.createdBy ? <SendStatus send={state.send} /> : null}
        {state.status === "ready" && uid !== state.send.createdBy ? (
          <AppText variant="heading" testID="pick-intro">
            {state.send.senderName} sent you “{state.send.title}”
          </AppText>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, alignItems: "center" },
  column: { width: "100%", maxWidth: 640, gap: spacing.lg },
});
