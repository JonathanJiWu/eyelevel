/**
 * Friends → Friends: adding someone who's with you right now. Your QR code
 * (their phone's camera opens your profile, where they add you), tapping
 * phones in the Android app, and People nearby (you both open it and see
 * each other).
 */
import React, { useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { Nearby } from "@/src/components/social/Nearby";
import { NfcInvite } from "@/src/components/swipe/NfcInvite";
import { QrCode } from "@/src/components/swipe/QrCode";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Card } from "@/src/components/ui/Layout";
import { useAuth } from "@/src/context/AuthContext";
import { useTheme } from "@/src/context/ThemeContext";
import { useResponsive } from "@/src/hooks/useResponsive";
import { inviteLink, siteOrigin } from "@/src/lib/invite";
import { radius, spacing } from "@/src/theme/colors";

type Open = "code" | "nearby" | null;

export function InPerson() {
  const { user, profile } = useAuth();
  const [open, setOpen] = useState<Open>(null);
  const origin = siteOrigin();
  if (!user || !profile) return null;
  const toggle = (next: Exclude<Open, null>) => setOpen((current) => (current === next ? null : next));
  return (
    <Card testID="in-person">
      <View style={{ gap: spacing.md }}>
        <View style={{ gap: 4 }}>
          <AppText variant="title" accessibilityRole="header">
            Add friends in person
          </AppText>
          <AppText variant="muted">Together right now? Show them your code, or find each other nearby.</AppText>
        </View>
        <View style={styles.buttons}>
          {origin ? (
            <Button
              title="My QR code"
              icon="qr-code-2"
              variant={open === "code" ? "primary" : "secondary"}
              onPress={() => toggle("code")}
              accessibilityState={{ expanded: open === "code" }}
              testID="my-code"
            />
          ) : null}
          <Button
            title="People nearby"
            icon="near-me"
            variant={open === "nearby" ? "primary" : "secondary"}
            onPress={() => toggle("nearby")}
            accessibilityState={{ expanded: open === "nearby" }}
            testID="nearby-open"
          />
        </View>
        {open === "code" && origin ? <MyCode link={inviteLink(origin, user.uid)} name={profile.displayName} username={profile.username} /> : null}
        {open === "nearby" ? <Nearby onClose={() => setOpen(null)} /> : null}
      </View>
    </Card>
  );
}

/** Your profile's link as a QR code, for a friend's camera, and as an NFC tap where the phone can. */
function MyCode({ link, name, username }: { link: string; name: string; username: string }) {
  const { colors } = useTheme();
  const { contentWidth } = useResponsive();
  const size = Math.max(180, Math.min(260, contentWidth - 64));
  return (
    <View style={[styles.panel, { borderColor: colors.border, backgroundColor: colors.surfaceAlt }]} testID="my-code-panel">
      <QrCode value={link} size={size} label={`QR code for your profile's link, ${link}`} testID="my-qr" />
      <View style={{ alignItems: "center", gap: 2 }}>
        <AppText variant="subtitle">{name}</AppText>
        <AppText variant="caption" testID="my-code-username">
          @{username}
        </AppText>
      </View>
      <AppText variant="muted" style={styles.center}>
        Your friend points their phone&apos;s camera at the code and opens the link: your profile, where they add you. New to eyelevel, they make an
        account first.
      </AppText>
      <AppText variant="caption" selectable style={[styles.center, styles.link]} testID="my-code-link">
        {link}
      </AppText>
      <NfcInvite link={link} kind="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  panel: { alignItems: "center", gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  center: { textAlign: "center" },
  // A long link breaks anywhere rather than running off the side.
  link: Platform.OS === "web" ? ({ wordBreak: "break-all", alignSelf: "stretch" } as object) : { alignSelf: "stretch" },
});
