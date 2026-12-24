/**
 * About eyelevel: who made it and why, how to get in touch, the community
 * rules and privacy, the developer's pages, the credit TMDB's terms ask for
 * (in an About or Credits section), the appearance and, in the Android app,
 * the version with a way to look for a newer one. At the bottom of Sign in,
 * Create account and Reset password, and of your profile.
 */
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { TMDB_NOTICE, TmdbLogoLink } from "@/src/components/TmdbCredit";
import { offerUpdate } from "@/src/components/UpdateNotice";
import { AppText } from "@/src/components/ui/AppText";
import { Button, ExternalLinkButton, type ButtonProps } from "@/src/components/ui/Button";
import { Segmented } from "@/src/components/ui/Chip";
import { SectionHeader } from "@/src/components/ui/Layout";
import { EmailLink, isPlainClick } from "@/src/components/ui/LinkPressable";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useTheme, type ThemeMode } from "@/src/context/ThemeContext";
import { friendlyError } from "@/src/lib/errors";
import { DEVELOPER_LINKS, SUPPORT_EMAIL, TIP_URL } from "@/src/lib/links";
import { appVersion, findUpdate, offersUpdates } from "@/src/lib/updateCheck";
import { spacing } from "@/src/theme/colors";

/** `appearance`: whether to offer System / Light / Dark here (a page that offers it elsewhere leaves it out). */
export function AboutBlock({ appearance = true }: { appearance?: boolean }) {
  // Not in the iPhone app: Apple requires tips there to go through its own in-app purchase.
  const tips = Boolean(TIP_URL) && Platform.OS !== "ios";
  return (
    <View testID="about-card">
      <SectionHeader title="About" />
      <View style={styles.groups}>
        <View style={styles.words}>
          <AppText>Hi, I&apos;m Jonathan. I built eyelevel mostly for my wife.</AppText>
          <AppText>
            We love spending time together watching movies. It&apos;s one of the ways we connect. But our tastes are very particular, and we each have our own
            favorite kinds of film, so finding one we both want to watch is hard. Sometimes it takes longer than the movie itself.
          </AppText>
          <AppText>eyelevel is my engineering answer to that: less time picking, more time with my wife.</AppText>
          {SUPPORT_EMAIL ? (
            <AppText>
              Questions or problems? Email me at <EmailLink address={SUPPORT_EMAIL} testID="about-contact" />.
            </AppText>
          ) : null}
        </View>
        <View style={styles.links}>
          <PageLink href="/rules" title="Community rules" testID="about-rules" />
          <PageLink href="/privacy" title="Privacy" testID="about-privacy" />
          <ExternalLinkButton url={DEVELOPER_LINKS.website} title="Website" variant="quiet" testID="about-website" />
          <ExternalLinkButton url={DEVELOPER_LINKS.linkedin} title="LinkedIn" variant="quiet" testID="about-linkedin" />
          <ExternalLinkButton url={DEVELOPER_LINKS.github} title="GitHub" variant="quiet" testID="about-github" />
        </View>
        {tips ? <ExternalLinkButton url={TIP_URL} title="Buy me a coffee" icon="local-cafe" variant="secondary" style={styles.start} testID="about-coffee" /> : null}
        <View style={styles.words} testID="credits-card">
          <TmdbLogoLink />
          <AppText variant="muted">
            Film details and posters come from TMDB, and where-to-watch information from JustWatch through TMDB. {TMDB_NOTICE}
          </AppText>
        </View>
        {appearance ? <Appearance /> : null}
        {offersUpdates ? <AppVersionRow /> : null}
      </View>
    </View>
  );
}

/** A Quiet link to one of eyelevel's own pages: a real <a href> on the web, which a plain click opens in the app. */
function PageLink({ href, ...props }: Omit<ButtonProps, "onPress" | "variant"> & { href: "/rules" | "/privacy" }) {
  const router = useRouter();
  const web = Platform.OS === "web";
  return (
    <Button
      {...props}
      variant="quiet"
      accessibilityRole="link"
      {...(web ? ({ href } as object) : null)}
      onPress={(e) => {
        if (web) {
          if (!isPlainClick(e)) return;
          e.preventDefault();
        }
        router.push(href);
      }}
    />
  );
}

function Appearance() {
  const { colors, mode, setMode } = useTheme();
  return (
    <View style={styles.words}>
      <AppText variant="label" color={colors.textMuted} accessibilityRole="header">
        Appearance
      </AppText>
      <Segmented<ThemeMode>
        value={mode}
        onChange={setMode}
        testID="theme-mode"
        options={[
          { value: "system", label: "System" },
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" },
        ]}
      />
    </View>
  );
}

/** In the Android app: its version, and a way to look for a newer one. */
function AppVersionRow() {
  const { toast } = useFeedback();
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    try {
      const update = await findUpdate({ force: true });
      if (update) offerUpdate(toast, update);
      else toast("You have the latest version.");
    } catch (e) {
      toast(friendlyError(e, "We couldn't check for updates. Please try again."), { type: "error" });
    } finally {
      setChecking(false);
    }
  };
  return (
    <View style={styles.version}>
      <AppText variant="caption" testID="app-version">
        eyelevel {appVersion() ?? ""}
      </AppText>
      <Button title="Check for updates" variant="quiet" loading={checking} onPress={check} testID="check-updates" />
    </View>
  );
}

const styles = StyleSheet.create({
  groups: { gap: spacing.lg },
  words: { gap: spacing.sm },
  links: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  start: { alignSelf: "flex-start" },
  version: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
});
