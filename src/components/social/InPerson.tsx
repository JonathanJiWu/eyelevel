/**
 * The Add friends card's in-person options: adding someone who's with you right now. Your QR code
 * (their phone's camera opens your profile, where they add you), tapping
 * phones in the Android app, and People nearby (you both open it and see
 * each other).
 */
import React from "react";
import { Platform, StyleSheet, View } from "react-native";
import { Nearby } from "@/src/components/social/Nearby";
import { NfcInvite } from "@/src/components/swipe/NfcInvite";
import { QrCode } from "@/src/components/swipe/QrCode";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { useAuth } from "@/src/context/AuthContext";
import { useResponsive } from "@/src/hooks/useResponsive";
import { inviteLink, siteOrigin } from "@/src/lib/invite";
import { spacing } from "@/src/theme/colors";

export type InPersonOpen = "code" | "nearby" | null;

/** My QR code and People nearby, as two Quiet options in the Add friends card's row (opening their panel, below the row, one at a time). */
export function InPersonOptions({ open, onToggle, disabled }: { open: InPersonOpen; onToggle: (next: Exclude<InPersonOpen, null>) => void; disabled?: boolean }) {
  const { user, profile } = useAuth();
  const origin = siteOrigin();
  if (!user || !profile) return null;
  return (
    <View style={[styles.buttons, styles.shrink]} testID="in-person">
      {origin ? (
        <Button title="My QR code" icon="qr-code-2" variant="quiet" disabled={disabled} onPress={() => onToggle("code")} accessibilityState={{ expanded: open === "code" }} testID="my-code" />
      ) : null}
      <Button title="People nearby" icon="near-me" variant="quiet" disabled={disabled} onPress={() => onToggle("nearby")} accessibilityState={{ expanded: open === "nearby" }} testID="nearby-open" />
    </View>
  );
}

/** What My QR code or People nearby opened. */
export function InPersonPanel({ open, onClose }: { open: InPersonOpen; onClose: () => void }) {
  const { user, profile } = useAuth();
  const origin = siteOrigin();
  if (!user || !profile) return null;
  if (open === "code" && origin) return <MyCode link={inviteLink(origin, user.uid)} name={profile.displayName} username={profile.username} />;
  if (open === "nearby") return <Nearby onClose={onClose} />;
  return null;
}

/** Your profile's link as a QR code, for a friend's camera, and as an NFC tap where the phone can. */
function MyCode({ link, name, username }: { link: string; name: string; username: string }) {
  const { pageWidth } = useResponsive();
  const size = Math.max(180, Math.min(260, pageWidth - 64));
  return (
    <View style={styles.panel} testID="my-code-panel">
      <QrCode value={link} size={size} label={`QR code for your profile's link, ${link}`} testID="my-qr" />
      <View style={{ alignItems: "center", gap: 4 }}>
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
  // An item of the Add friends card's row of options: it wraps its two within that row's width.
  shrink: { flexShrink: 1 },
  panel: { alignItems: "center", gap: spacing.md, paddingVertical: spacing.md },
  center: { textAlign: "center" },
  // A long link breaks anywhere rather than running off the side.
  link: Platform.OS === "web" ? ({ wordBreak: "break-all", alignSelf: "stretch" } as object) : { alignSelf: "stretch" },
});
