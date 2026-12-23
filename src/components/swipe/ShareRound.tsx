/**
 * Getting everyone into a round, in the same room or not: a QR code to point
 * a phone's camera at, the code to type in, and the link, sent with the
 * phone's share sheet or copied. (AirDrop and Quick Share in that sheet send
 * it to a phone nearby over Bluetooth and Wi-Fi.) Where the phone allows it,
 * NFC too: tap phones in the Android app, or write the link to a tag. The
 * QR code, buttons and NFC are ShareLinkPanel's; the code is this round's.
 */
import React from "react";
import { StyleSheet, View } from "react-native";
import { ShareLinkPanel } from "@/src/components/share/ShareLinkPanel";
import { AppText } from "@/src/components/ui/AppText";
import { useTheme } from "@/src/context/ThemeContext";
import { siteOrigin } from "@/src/lib/invite";
import { formatRoundCode, roundPath } from "@/src/lib/swipe";
import { radius, spacing } from "@/src/theme/colors";

export function roundLink(code: string): string {
  return `${(siteOrigin() ?? "https://eyelevel-pi.vercel.app").replace(/\/+$/, "")}${roundPath(code)}`;
}

export function ShareRound({ code, hostName, qrSize = 188 }: { code: string; hostName: string; qrSize?: number }) {
  const { colors } = useTheme();
  const url = roundLink(code);
  const message = `${hostName} wants to pick a film with you: swipe through ten on eyelevel. ${url}`;

  return (
    <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]} testID="share-round">
      <AppText variant="eyebrow" color={colors.primary}>
        Get everyone in
      </AppText>
      <ShareLinkPanel url={url} message={message} title="Swipe together on eyelevel" qrSize={qrSize}>
        <View style={{ alignItems: "center", gap: 2 }}>
          <AppText variant="caption">Or enter the code</AppText>
          <AppText variant="display" style={{ letterSpacing: 4 }} testID="round-code" selectable>
            {formatRoundCode(code)}
          </AppText>
        </View>
        <AppText variant="muted" style={{ textAlign: "center" }}>
          Point a phone&apos;s camera at the code, or send the link. Everyone swipes the same ten films.
        </AppText>
      </ShareLinkPanel>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { alignItems: "center", gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
});
