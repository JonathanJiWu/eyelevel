/**
 * NFC ways to pass on a link (a round's, or your profile's), where the phone
 * allows them:
 *
 *  - In the Android app, tap phones: while it's on screen, this phone answers
 *    like an NFC tag holding the link (modules/nfc-share), so a friend's phone
 *    held to it opens the link, Android or iPhone, no app needed.
 *  - In Chrome on Android, write the link to an NFC tag (Web NFC): a sticker
 *    or card that anyone can tap their phone on.
 *
 * Elsewhere (iPhones, computers) there's nothing to show: a website can't
 * reach NFC there, and iPhones can't act as a tag.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useFocusEffect } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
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

/** What's passed on: a round's link, or your profile's (to add you as a friend). */
type NfcKind = "round" | "profile";

const WORDS: Record<NfcKind, { off: string; tap: string; tag: string; written: string }> = {
  round: {
    off: "Turn on NFC to let friends join by tapping their phone on yours.",
    tap: "Or tap phones: hold the back of a friend’s phone to the back of yours, and the round opens on theirs.",
    tag: "Put the link on an NFC sticker or card: anyone can tap their phone on it to join.",
    written: "Done. Anyone can tap their phone on the tag to join this round.",
  },
  profile: {
    off: "Turn on NFC to let friends add you by tapping their phone on yours.",
    tap: "Or tap phones: hold the back of a friend’s phone to the back of yours, and your profile opens on theirs, to add you.",
    tag: "Put your profile’s link on an NFC sticker or card: anyone can tap their phone on it to add you.",
    written: "Done. Anyone can tap their phone on the tag to open your profile.",
  },
};

export function NfcInvite({ link, kind = "round" }: { link: string; kind?: NfcKind }) {
  if (canTapPhones()) return <TapPhones link={link} kind={kind} />;
  if (canWriteTags()) return <WriteTag link={link} kind={kind} />;
  return null;
}

function TapPhones({ link, kind }: { link: string; kind: NfcKind }) {
  const { colors } = useTheme();
  const [enabled, setEnabled] = useState(() => nfcShare?.isEnabled() === true);

  // Back from the phone's settings, NFC may be on now.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setEnabled(nfcShare?.isEnabled() === true);
    });
    return () => subscription.remove();
  }, []);

  // Answer taps with this link while it's on the screen in front (tabs stay
  // mounted behind others, and the phone answers with one link at a time).
  useFocusEffect(
    useCallback(() => {
      if (!enabled || !nfcShare) return;
      nfcShare.start(link);
      return () => nfcShare?.stop();
    }, [enabled, link]),
  );

  if (!enabled) {
    return (
      <View style={styles.block} testID="nfc-tap-off">
        <AppText variant="muted" style={styles.center}>
          {WORDS[kind].off}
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
        {WORDS[kind].tap}
      </AppText>
    </View>
  );
}

type TagState = { step: "idle" } | { step: "waiting" } | { step: "done" } | { step: "failed"; message: string };

function WriteTag({ link, kind }: { link: string; kind: NfcKind }) {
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
            {WORDS[kind].tag}
          </AppText>
        </>
      ) : (
        <View style={{ alignSelf: "stretch", gap: spacing.sm }} testID="nfc-write-status">
          {state.step === "waiting" ? (
            <Notice icon="nfc">Hold an NFC tag to the back of your phone…</Notice>
          ) : state.step === "done" ? (
            <Notice tone="success">{WORDS[kind].written}</Notice>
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
