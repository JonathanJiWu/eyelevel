/**
 * Swipe together, on Discover's cards view under the deck: start a round or
 * join one with its code. A card with a title, one line of what it is, and
 * the two buttons. Every row has a set height (the code field takes the
 * buttons' place, its hint and errors take the link's line), so the card is
 * the same height from the first paint and what is below it never moves. The
 * rows grow with a bigger text size in the phone's settings, and the
 * narrowest screens use shorter labels.
 */
import MaterialIcons from "@/src/components/ui/icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { Card, SectionHeader } from "@/src/components/ui/Layout";
import { LiveText } from "@/src/components/ui/LiveText";
import { TextField } from "@/src/components/ui/TextField";
import { useTheme } from "@/src/context/ThemeContext";
import { useResponsive } from "@/src/hooks/useResponsive";
import { useRecentRounds } from "@/src/hooks/useSwipe";
import { formatRoundCode, parseRoundCode } from "@/src/lib/swipe";
import { spacing } from "@/src/theme/colors";

type Hover = { hovered?: boolean; pressed: boolean };

const PITCH = "Swipe through the same ten films on everyone's phone. Whatever you all like is a match.";
// Text in the phone's settings can be this much bigger before it stops growing here.
const MAX_TEXT_SCALE = 1.4;

export function SwipeHero() {
  const { colors } = useTheme();
  const router = useRouter();
  // The width from useResponsive, not the window: it's the same on the server
  // and in the first render in the browser, so the page hydrates cleanly.
  const { isPhone, width } = useResponsive();
  const { fontScale } = useWindowDimensions();
  // Rows grow with bigger text (the apps; on the web this is 1), so it's never cut off.
  const scale = Math.min(Math.max(fontScale || 1, 1), MAX_TEXT_SCALE);
  const rowHeight = (height: number) => Math.round(height * scale);
  // The narrowest screens (a folding phone's cover screen) get shorter labels.
  const compact = width < 330;
  const { rounds } = useRecentRounds();
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const latest = rounds[0] ?? null;

  const join = () => {
    const parsed = parseRoundCode(code);
    if (!parsed.code) {
      setCodeError(parsed.lookAlike ? "Codes have no 0, O, 1, I or L." : "Six letters and numbers, like K7P 4QX.");
      return;
    }
    setCodeError(null);
    router.push({ pathname: "/swipe/[code]", params: { code: parsed.code } });
  };
  const cancel = () => {
    setJoining(false);
    setCode("");
    setCodeError(null);
  };

  return (
    <Card style={styles.hero} testID="swipe-hero">
      <SectionHeader title="Swipe together" />
      <AppText variant="muted" numberOfLines={2} maxFontSizeMultiplier={MAX_TEXT_SCALE} style={{ height: rowHeight(38) }}>
        {PITCH}
      </AppText>

      <View style={[styles.actions, { height: rowHeight(48) }]}>
        {joining ? (
          <>
            <View style={{ flex: 1, minWidth: 0, maxWidth: 280 }}>
              <TextField
                value={code}
                onChangeText={(text) => {
                  setCode(text);
                  setCodeError(null);
                }}
                placeholder="K7P 4QX"
                accessibilityLabel="Round code"
                autoCapitalize="characters"
                autoCorrect={false}
                autoFocus
                maxLength={60}
                returnKeyType="go"
                onSubmitEditing={join}
                testID="swipe-hero-code"
              />
            </View>
            <Button title="Join" onPress={join} testID="swipe-hero-go" />
            {compact ? (
              <Pressable onPress={cancel} accessibilityRole="button" accessibilityLabel="Cancel" style={styles.iconButton} testID="swipe-hero-cancel">
                <MaterialIcons name="close" size={20} color={colors.textMuted} />
              </Pressable>
            ) : (
              <Button title="Cancel" variant="quiet" onPress={cancel} testID="swipe-hero-cancel" />
            )}
          </>
        ) : (
          <>
            <Button title={compact ? "Start" : "Start swiping"} icon="style" onPress={() => router.push("/swipe")} testID="swipe-hero-start" />
            <Button title={isPhone ? "Join" : "Join with a code"} icon="dialpad" variant="secondary" onPress={() => setJoining(true)} testID="swipe-hero-join" />
          </>
        )}
      </View>

      {/* Always there, so the card keeps its height whatever it shows; 44 high, as its link is a target (the web ignores hitSlop). */}
      <View style={[styles.footer, { height: rowHeight(44) }]}>
        {joining ? (
          <LiveText
            variant="caption"
            color={codeError ? colors.danger : undefined}
            numberOfLines={1}
            accessibilityLiveRegion="polite"
            testID="swipe-hero-hint"
          >
            {codeError ?? "It's under the QR code on their screen."}
          </LiveText>
        ) : latest ? (
          <LinkPressable
            href={`/swipe/${latest.code}`}
            onPress={() => router.push({ pathname: "/swipe/[code]", params: { code: latest.code } })}
            accessibilityLabel={`Back to your round, ${formatRoundCode(latest.code)}`}
            testID="swipe-hero-rejoin"
            style={({ pressed }: Hover) => [styles.link, { opacity: pressed ? 0.7 : 1 }]}
          >
            {({ hovered }: Hover) => (
              <AppText variant="caption" color={hovered ? colors.primary : undefined} numberOfLines={1}>
                Back to {formatRoundCode(latest.code)} →
              </AppText>
            )}
          </LinkPressable>
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  // The footer row's room is the card's bottom padding.
  hero: { marginTop: spacing.sm, gap: spacing.xs, paddingBottom: 0 },
  actions: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  footer: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  link: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, minHeight: 44 },
});
