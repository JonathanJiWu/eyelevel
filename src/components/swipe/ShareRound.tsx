/**
 * Getting everyone into a round, in the same room or not: a QR code to point
 * a phone's camera at, the code to type in, and the link, sent with the
 * phone's share sheet or copied. (AirDrop and Quick Share in that sheet send
 * it to a phone nearby over Bluetooth and Wi-Fi.) Where the phone allows it,
 * NFC too: tap phones in the Android app, or write the link to a tag
 * (NfcInvite).
 */
import React, { useState } from "react";
import { Platform, Share, StyleSheet, View } from "react-native";
import { NfcInvite } from "@/src/components/swipe/NfcInvite";
import { QrCode } from "@/src/components/swipe/QrCode";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useTheme } from "@/src/context/ThemeContext";
import { siteOrigin } from "@/src/lib/invite";
import { formatRoundCode, roundPath } from "@/src/lib/swipe";
import { radius, spacing } from "@/src/theme/colors";

export function roundLink(code: string): string {
  return `${(siteOrigin() ?? "https://eyelevel-pi.vercel.app").replace(/\/+$/, "")}${roundPath(code)}`;
}

export function ShareRound({ code, hostName, qrSize = 188 }: { code: string; hostName: string; qrSize?: number }) {
  const { colors } = useTheme();
  const { toast } = useFeedback();
  const [shownLink, setShownLink] = useState(false);
  const url = roundLink(code);
  const message = `${hostName} wants to pick a film with you: swipe through ten on eyelevel. ${url}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copied");
    } catch {
      setShownLink(true);
    }
  };

  const share = async () => {
    if (Platform.OS !== "web") {
      await Share.share({ message, url }).catch(() => undefined);
      return;
    }
    const send = typeof navigator !== "undefined" ? navigator.share?.bind(navigator) : undefined;
    if (send) {
      try {
        await send({ title: "Swipe together on eyelevel", text: `${hostName} wants to pick a film with you: swipe through ten on eyelevel.`, url });
        return;
      } catch (e) {
        if (e instanceof Error && e.name === "AbortError") return;
      }
    }
    await copy();
  };

  return (
    <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]} testID="share-round">
      <AppText variant="eyebrow" color={colors.primary}>
        Get everyone in
      </AppText>
      <QrCode value={url} size={qrSize} label={`QR code for this round's link, ${url}`} testID="round-qr" />
      <View style={{ alignItems: "center", gap: 2 }}>
        <AppText variant="caption">Or enter the code</AppText>
        <AppText variant="display" style={{ letterSpacing: 4 }} testID="round-code" selectable>
          {formatRoundCode(code)}
        </AppText>
      </View>
      <AppText variant="muted" style={{ textAlign: "center" }}>
        Point a phone&apos;s camera at the code, or send the link. Everyone swipes the same ten films.
      </AppText>
      <View style={styles.buttons}>
        <Button title="Send the link" icon="ios-share" onPress={share} testID="share-round-link" />
        {Platform.OS === "web" ? <Button title="Copy link" icon="content-copy" variant="outline" onPress={copy} testID="copy-round-link" /> : null}
      </View>
      {shownLink ? (
        <AppText variant="caption" selectable testID="round-link">
          {url}
        </AppText>
      ) : null}
      <NfcInvite link={url} />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { alignItems: "center", gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, justifyContent: "center" },
});
