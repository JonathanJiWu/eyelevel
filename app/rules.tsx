import { Link } from "expo-router";
import React from "react";
import { View } from "react-native";
import { NOT_ALLOWED } from "@/src/components/safety/RulesAgreement";
import { AppText } from "@/src/components/ui/AppText";
import { ScrollScreen } from "@/src/components/ui/Layout";
import { EmailLink } from "@/src/components/ui/LinkPressable";
import { useTheme } from "@/src/context/ThemeContext";
import { SUPPORT_EMAIL } from "@/src/lib/links";
import { spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";

const UPDATED = "December 21, 2026";

/**
 * The community rules: what isn't allowed, how to report and block, and what
 * happens. People agree to them as they create an account (every way to sign
 * up says so) or, for accounts from before them, before their first review or
 * comment (src/components/safety/RulesAgreement.tsx).
 */
export default function RulesScreen() {
  const { colors } = useTheme();
  const link = { color: colors.primary, fontFamily: fonts.sansSemiBold };
  return (
    <ScrollScreen narrow testID="rules-screen">
      <View style={{ gap: spacing.xs, marginBottom: spacing.lg }}>
        <AppText variant="eyebrow" color={colors.primary}>
          Updated {UPDATED}
        </AppText>
        <AppText variant="display" accessibilityRole="header">
          Community rules
        </AppText>
        <AppText style={{ color: colors.text }}>
          eyelevel is a place to share films with friends: your friends see your reviews and comments, and every member can see your profile. These
          rules keep it a good place to be. You agree to them when you create an account or, if your account is older than them, the first time you
          post a review or comment.
        </AppText>
      </View>

      <Section title="What isn’t allowed" testID="rules-not-allowed">
        {NOT_ALLOWED.map(({ rule, detail }) => (
          <Item key={rule}>
            <B>{rule}:</B> {detail}
          </Item>
        ))}
        <Item>That goes for everything you write here: reviews, comments, list names and descriptions, and your name, username and bio.</Item>
      </Section>

      <Section title="Reporting and blocking" testID="rules-reporting">
        <Item>
          To report a comment, tap the flag beside it; to report a friend’s review, tap Report review under it; to report a person, tap Report on
          their profile. Reports go to eyelevel’s editors, and the person you report isn’t told who reported them.
        </Item>
        <Item>
          To stop someone reaching you, tap Block on their profile, or tick Block them too when you report them. You stop being friends, they can’t
          send you a friend request, comment on your logs or like them, and you won’t see their comments or likes anywhere. They aren’t told. You can
          unblock them on their profile, or in your profile → Privacy → Blocked people.
        </Item>
      </Section>

      <Section title="What happens" testID="rules-enforcement">
        <Item>
          eyelevel has no tolerance for objectionable content or abusive users. Its editors look at every report: posts that break these rules are
          removed, and accounts that break them are closed.
        </Item>
        <Item>eyelevel also turns away slurs and some other words before they’re saved.</Item>
      </Section>

      {SUPPORT_EMAIL ? (
        <Section title="Contact" testID="rules-contact">
          <Item>
            Questions about these rules, or something urgent? Email <EmailLink address={SUPPORT_EMAIL} />.
          </Item>
        </Section>
      ) : null}

      <AppText variant="caption">
        What eyelevel keeps about reports and blocks is on the{" "}
        <Link href="/privacy" style={link}>
          privacy page
        </Link>
        . If these rules change, the date at the top changes too.
      </AppText>
    </ScrollScreen>
  );
}

function Section({ title, children, testID }: { title: string; children: React.ReactNode; testID?: string }) {
  return (
    <View style={{ gap: spacing.sm, marginBottom: spacing.xl }} testID={testID}>
      <AppText variant="title" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </View>
  );
}

function Item({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return <AppText style={{ color: colors.text }}>{children}</AppText>;
}

function B({ children }: { children: React.ReactNode }) {
  return <AppText style={{ fontFamily: fonts.sansSemiBold }}>{children}</AppText>;
}
