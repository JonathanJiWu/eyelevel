/**
 * Sharing a link: a QR code to point a phone's camera at, and the link sent
 * with the phone's share sheet or copied. (AirDrop and Quick Share in that
 * sheet send it to a phone nearby over Bluetooth and Wi-Fi.) Where the phone
 * allows it, NFC too: tap phones in the Android app, or write the link to a
 * tag (NfcInvite). `children` go between the QR code and the buttons.
 */
import React, { useState } from "react";
import { Platform, Share, StyleSheet, View } from "react-native";
import { NfcInvite } from "@/src/components/swipe/NfcInvite";
import { QrCode } from "@/src/components/swipe/QrCode";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { useFeedback } from "@/src/context/FeedbackContext";
import { spacing } from "@/src/theme/colors";

export function ShareLinkPanel({
  url,
  message,
  title = "eyelevel",
  qrSize = 188,
  children,
}: {
  url: string;
  /** What the share sheet sends: a line, then the link. */
  message: string;
  /** The share sheet's title on the web. */
  title?: string;
  qrSize?: number;
  children?: React.ReactNode;
}) {
  const { toast } = useFeedback();
  const [shownLink, setShownLink] = useState(false);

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
        await send({ title, text: message.replace(url, "").trim(), url });
        return;
      } catch (e) {
        if (e instanceof Error && e.name === "AbortError") return;
      }
    }
    await copy();
  };

  return (
    <View style={styles.panel}>
      <QrCode value={url} size={qrSize} label={`QR code for this link, ${url}`} testID="round-qr" />
      {children}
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
  panel: { alignItems: "center", gap: spacing.md },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, justifyContent: "center" },
});
