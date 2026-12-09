/**
 * Full-screen gate for the editor pages. Signed-out visitors are asked to
 * sign in; signed-in accounts that aren't editors see how an account becomes
 * one (the site owner adds a document for it in the Firebase console, after
 * which the page unlocks by itself, since the status is a live subscription).
 * Children render only for editors and bring their own scroll view.
 */
import React, { useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { RequireAccount } from "@/src/components/AppChrome";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Card, ScrollScreen } from "@/src/components/ui/Layout";
import { LoadingState, Notice } from "@/src/components/ui/States";
import { useTheme } from "@/src/context/ThemeContext";
import { useEditorStatus } from "@/src/hooks/useEditorial";
import { radius, spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";

export function EditorGate({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <RequireAccount icon="edit-note" title="Editor’s desk" message="Sign in with an editor account to curate and publish Editor’s Choice lists.">
        <EditorCheck>{children}</EditorCheck>
      </RequireAccount>
    </View>
  );
}

function EditorCheck({ children }: { children: React.ReactNode }) {
  const { status, uid, error } = useEditorStatus();
  if (status === "loading") return <LoadingState label="Checking editor access…" />;
  if (status !== "editor") {
    return (
      <ScrollScreen narrow>
        <NotAnEditor uid={uid} error={error} />
      </ScrollScreen>
    );
  }
  return <>{children}</>;
}

function NotAnEditor({ uid, error }: { uid: string | null; error: string | null }) {
  const { colors } = useTheme();
  const [copied, setCopied] = useState(false);
  const canCopy = Platform.OS === "web" && typeof navigator !== "undefined" && Boolean(navigator.clipboard);
  const copy = async () => {
    if (!uid) return;
    try {
      await navigator.clipboard.writeText(uid);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const steps = [
    "Publish the latest database rules: in the Firebase console open Firestore Database → Rules, paste in firestore.rules from the eyelevel repository and click Publish.",
    "Open Firestore Database → Data and click Start collection (or select the editors collection if it already exists). Name it editors.",
    "Add a document whose Document ID is this account’s ID, shown below.",
    "Give it one field, for example name (string) set to your name, and save. This page unlocks by itself.",
  ];
  return (
    <View style={{ gap: spacing.lg, paddingVertical: spacing.md }} testID="not-an-editor">
      <View style={{ gap: 6 }}>
        <AppText variant="eyebrow" color={colors.primary}>
          Editor’s desk
        </AppText>
        <AppText variant="display" accessibilityRole="header" style={{ fontSize: 36, lineHeight: 40 }}>
          This account isn’t an editor yet
        </AppText>
        <AppText style={{ color: colors.text }}>
          Editors curate and publish the Editor’s Choice lists. The site owner adds editors in the Firebase console; no one can make themselves an editor from the app.
        </AppText>
      </View>
      {error ? <Notice tone="warning">{`${error} Start with step 1.`}</Notice> : null}
      <Card>
        <AppText variant="title" accessibilityRole="header">
          If you run this site
        </AppText>
        <View style={{ gap: spacing.md, marginTop: spacing.md }}>
          {steps.map((step, i) => (
            <View key={i} style={styles.step}>
              <View style={[styles.stepNumber, { borderColor: colors.primary }]}>
                <AppText variant="caption" color={colors.primary}>
                  {i + 1}
                </AppText>
              </View>
              <AppText style={{ flex: 1 }}>{step}</AppText>
            </View>
          ))}
        </View>
        {uid ? (
          <View style={[styles.uidBox, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
            <AppText variant="caption">This account’s ID</AppText>
            <AppText selectable style={[styles.uid, { color: colors.textStrong }]} testID="editor-uid">
              {uid}
            </AppText>
            {canCopy ? (
              <Button title={copied ? "Copied" : "Copy ID"} icon={copied ? "check" : "content-copy"} size="sm" variant="secondary" onPress={copy} style={{ alignSelf: "flex-start" }} testID="copy-uid" />
            ) : null}
          </View>
        ) : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  stepNumber: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center", marginTop: 1 },
  uidBox: { marginTop: spacing.lg, padding: spacing.md, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, gap: 8 },
  uid: { fontFamily: fonts.mono, fontSize: 15, lineHeight: 20 },
});
