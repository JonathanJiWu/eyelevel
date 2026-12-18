/**
 * NFC ways into a round, where the phone allows them:
 *
 *  - In the Android app, tap phones: while the invite is on screen, this
 *    phone answers like an NFC tag holding the round's link (modules/nfc-share),
 *    so a friend's phone held to it opens the round, Android or iPhone, no app.
 *  - In Chrome on Android, write the link to an NFC tag (Web NFC): a sticker
 *    or card that anyone can tap their phone on to join.
 *
 * Elsewhere (iPhones, computers) there's nothing to show: a website can't
 * reach NFC there, and iPhones can't act as a tag.
 */
import { MaterialIcons } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { AppState, Linking, Platform, StyleSheet, View } from "react-native";
import { nfcShare } from "@/modules/nfc-share";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Notice } from "@/src/components/ui/States";
import { useTheme } from "@/src/context/ThemeContext";
import { tagError } from "@/src/lib/nfc";
import { spacing } from "@/src/theme/colors";

/** Web NFC's writer, as much of it as this uses (Chrome on Android). */
interface NdefWriter {
  write(message: { records: { recordType: "url"; data: string }[] }, options?: { signal?: AbortSignal }): Promise<void>;
}

const canTapPhones = () => Platform.OS === "android" && nfcShare?.isSupported() === true;
const canWriteTags = () => Platform.OS === "web" && typeof window !== "undefined" && "NDEFReader" in window;

export function NfcInvite({ link }: { link: string }) {
  if (canTapPhones()) return <TapPhones link={link} />;
  if (canWriteTags()) return <WriteTag link={link} />;
  return null;
}

function TapPhones({ link }: { link: string }) {
  const { colors } = useTheme();
  const [enabled, setEnabled] = useState(() => nfcShare?.isEnabled() === true);

  // Back from the phone's settings, NFC may be on now.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setEnabled(nfcShare?.isEnabled() === true);
    });
    return () => subscription.remove();
  }, []);

  // Answer taps with this round's link for as long as the invite is on screen.
  useEffect(() => {
    if (!enabled || !nfcShare) return;
    nfcShare.start(link);
    return () => nfcShare?.stop();
  }, [enabled, link]);

  if (!enabled) {
    return (
      <View style={styles.block} testID="nfc-tap-off">
        <AppText variant="muted" style={styles.center}>
          Turn on NFC to let friends join by tapping their phone on yours.
        </AppText>
        <Button
          title="NFC settings"
          icon="nfc"
          variant="outline"
          size="sm"
          onPress={() => Linking.sendIntent("android.settings.NFC_SETTINGS").catch(() => Linking.openSettings())}
          testID="nfc-settings"
        />
      </View>
    );
  }
  return (
    <View style={[styles.row, { borderColor: colors.border }]} testID="nfc-tap">
      <MaterialIcons name="nfc" size={24} color={colors.primary} />
      <AppText variant="muted" style={{ flex: 1 }}>
        Or tap phones: hold the back of a friend&apos;s phone to the back of yours, and the round opens on theirs.
      </AppText>
    </View>
  );
}

type TagState = { step: "idle" } | { step: "waiting" } | { step: "done" } | { step: "failed"; message: string };

function WriteTag({ link }: { link: string }) {
  const [state, setState] = useState<TagState>({ step: "idle" });
  const pending = useRef<AbortController | null>(null);

  // Leaving the invite stops waiting for a tag.
  useEffect(() => () => pending.current?.abort(), []);

  const write = async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setState({ step: "waiting" });
    try {
      const Writer = (window as unknown as { NDEFReader: new () => NdefWriter }).NDEFReader;
      await new Writer().write({ records: [{ recordType: "url", data: link }] }, { signal: controller.signal });
      if (pending.current === controller) setState({ step: "done" });
    } catch (error) {
      if (pending.current !== controller) return;
      setState(controller.signal.aborted ? { step: "idle" } : { step: "failed", message: tagError(error) });
    }
  };
  const cancel = () => {
    pending.current?.abort();
    pending.current = null;
    setState({ step: "idle" });
  };

  return (
    <View style={styles.block} testID="nfc-write-tag">
      {state.step === "idle" ? (
        <>
          <Button title="Write to an NFC tag" icon="nfc" variant="outline" size="sm" onPress={write} testID="nfc-write" />
          <AppText variant="caption" style={styles.center}>
            Put the link on an NFC sticker or card: anyone can tap their phone on it to join.
          </AppText>
        </>
      ) : (
        <View style={{ alignSelf: "stretch", gap: spacing.sm }} testID="nfc-write-status">
          {state.step === "waiting" ? (
            <Notice icon="nfc">Hold an NFC tag to the back of your phone…</Notice>
          ) : state.step === "done" ? (
            <Notice tone="success">Done. Anyone can tap their phone on the tag to join this round.</Notice>
          ) : (
            <Notice tone="danger">{state.message}</Notice>
          )}
          <View style={styles.buttons}>
            {state.step === "waiting" ? (
              <Button title="Cancel" variant="ghost" size="sm" onPress={cancel} testID="nfc-write-cancel" />
            ) : (
              <Button title={state.step === "done" ? "Write another tag" : "Try again"} icon="nfc" variant="outline" size="sm" onPress={write} testID="nfc-write" />
            )}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { alignItems: "center", gap: spacing.sm, alignSelf: "stretch" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, alignSelf: "stretch", borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.md },
  center: { textAlign: "center" },
  buttons: { flexDirection: "row", justifyContent: "center", gap: spacing.sm },
});
