/**
 * The top of Discover: finding a film together. Start a round of Swipe
 * together, join one with its code, or match your watchlists with friends.
 * Every row has a set height (posters wait in placeholders, the code field
 * takes the buttons' place, its hint and errors take the links' line), so
 * the card is the same height from the first paint and the films below never
 * move.
 */
import { MaterialIcons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { TextField } from "@/src/components/ui/TextField";
import { useTheme } from "@/src/context/ThemeContext";
import { useResponsive } from "@/src/hooks/useResponsive";
import { useRecentRounds } from "@/src/hooks/useSwipe";
import { tmdbImage } from "@/src/lib/images";
import { useTabNavigation } from "@/src/lib/navigation";
import { formatRoundCode, parseRoundCode } from "@/src/lib/swipe";
import { radius, spacing } from "@/src/theme/colors";

type Hover = { hovered?: boolean; pressed: boolean };

const PITCH = "Swipe through the same ten films on everyone's phone. Whatever you all like is a match.";

export function SwipeHero({ posters }: { posters: (string | null)[] }) {
  const { colors } = useTheme();
  const router = useRouter();
  const { isPhone } = useResponsive();
  const { showTab } = useTabNavigation();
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
    <View style={[styles.hero, { backgroundColor: colors.surface, borderColor: colors.border }]} testID="swipe-hero">
      <View style={[styles.top, { height: isPhone ? 86 : 118 }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText variant="eyebrow" color={colors.primary}>
            Tonight
          </AppText>
          <AppText variant={isPhone ? "title" : "display"} accessibilityRole="header" numberOfLines={isPhone ? 2 : 1} style={{ marginTop: 6 }}>
            What are we watching?
          </AppText>
          {isPhone ? null : (
            <AppText variant="muted" numberOfLines={2} style={{ marginTop: 6 }}>
              {PITCH}
            </AppText>
          )}
        </View>
        <PosterFan posters={posters} small={isPhone} />
      </View>
      {isPhone ? (
        <AppText variant="muted" numberOfLines={2} style={{ height: 38 }}>
          {PITCH}
        </AppText>
      ) : null}

      <View style={styles.actions}>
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
            <Button title="Cancel" variant="ghost" onPress={cancel} testID="swipe-hero-cancel" />
          </>
        ) : (
          <>
            <Button title="Start swiping" icon="style" onPress={() => router.push("/swipe")} testID="swipe-hero-start" />
            <Button title={isPhone ? "Join" : "Join with a code"} icon="dialpad" variant="outline" onPress={() => setJoining(true)} testID="swipe-hero-join" />
          </>
        )}
      </View>

      <View style={styles.footer}>
        {joining ? (
          <AppText
            variant="caption"
            color={codeError ? colors.danger : undefined}
            numberOfLines={1}
            accessibilityLiveRegion="polite"
            testID="swipe-hero-hint"
          >
            {codeError ?? "It's under the QR code on their screen."}
          </AppText>
        ) : (
          <>
            <LinkPressable
              href="/together"
              onPress={() => showTab("/together")}
              accessibilityLabel="Watch together: match your watchlists with friends"
              testID="swipe-hero-together"
              style={({ pressed }: Hover) => [styles.link, { opacity: pressed ? 0.7 : 1 }]}
            >
              {({ hovered }: Hover) => (
                <>
                  <MaterialIcons name="join-inner" size={16} color={colors.primary} />
                  <AppText variant="label" color={hovered ? colors.primary : colors.text} numberOfLines={1}>
                    {isPhone ? "Match watchlists" : "Or match your watchlists with friends"}
                  </AppText>
                  <MaterialIcons name="arrow-forward" size={14} color={colors.textMuted} />
                </>
              )}
            </LinkPressable>
            {latest ? (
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
          </>
        )}
      </View>
    </View>
  );
}

/** Three posters fanned out like cards about to be swiped (placeholders until they load). */
function PosterFan({ posters, small }: { posters: (string | null)[]; small: boolean }) {
  const { colors } = useTheme();
  const w = small ? 50 : 70;
  const h = w * 1.5;
  return (
    <View style={{ width: w * 2.1, height: h + 10, justifyContent: "center" }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0, 1, 2].map((i) => {
        const uri = tmdbImage(posters[i] ?? null, "w154");
        return (
          <View
            key={i}
            style={[
              styles.fanCard,
              {
                width: w,
                height: h,
                left: i * w * 0.55,
                backgroundColor: colors.posterFallback,
                borderColor: colors.surface,
                transform: [{ rotate: `${(i - 1) * 9}deg` }, { translateY: i === 1 ? -4 : 2 }],
                zIndex: i === 1 ? 2 : 1,
              },
            ]}
          >
            {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors /> : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    marginTop: spacing.sm,
    padding: spacing.lg,
    paddingBottom: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    gap: spacing.md,
  },
  top: { flexDirection: "row", gap: spacing.md, alignItems: "center" },
  actions: { flexDirection: "row", alignItems: "center", gap: spacing.sm, height: 46 },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md, height: 18 },
  link: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  fanCard: { position: "absolute", borderRadius: radius.md, overflow: "hidden", borderWidth: 2 },
});
