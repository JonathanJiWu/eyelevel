import { Link } from "expo-router";
import React from "react";
import { View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { ScrollScreen } from "@/src/components/ui/Layout";
import { useTheme } from "@/src/context/ThemeContext";
import { spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";

const UPDATED = "December 14, 2026";

/**
 * Privacy notice: what eyelevel stores, who can see it, the services involved,
 * and how to delete it. Its URL is also the privacy policy and data deletion
 * instructions URL for the Facebook sign-in app, and the privacy policy URL
 * for the X one (see DEPLOYMENT.md).
 */
export default function PrivacyScreen() {
  const { colors } = useTheme();
  const link = { color: colors.primary, fontFamily: fonts.sansSemiBold };
  return (
    <ScrollScreen narrow testID="privacy-screen">
      <View style={{ gap: spacing.xs, marginBottom: spacing.lg }}>
        <AppText variant="eyebrow" color={colors.primary}>
          Updated {UPDATED}
        </AppText>
        <AppText variant="display" accessibilityRole="header">
          Privacy
        </AppText>
        <AppText style={{ color: colors.text }}>
          eyelevel is a place to keep watchlists and share them with friends. This page explains what it stores about you, who can see it, and how
          to delete it.
        </AppText>
      </View>

      <Section title="What eyelevel stores">
        <Item>
          <B>Your account:</B> your email address and how you sign in: a password, or a Google, GitHub, Facebook or X account. Passwords go straight
          to Firebase Authentication, which keeps them hashed; eyelevel’s database never holds them. If you sign in with Google, GitHub, Facebook or
          X, that service shares your name, email address and profile picture for the sign-in. X also shares your username, and Facebook and X share
          your email address only if they have one for you.
        </Item>
        <Item>
          <B>Your profile:</B> display name, username, bio and avatar colour, and whether people can find you and send you friend requests.
        </Item>
        <Item>
          <B>What you save:</B> your watchlists and the films in them, what you’ve watched, your ratings, and your activity (what you add and watch).
        </Item>
        <Item>
          <B>Friends:</B> your friends and friend requests.
        </Item>
        <Item>
          <B>Settings:</B> your privacy choices, preferences (such as favourite genres), and your streaming services and country.
        </Item>
      </Section>

      <Section title="Who can see it">
        <Item>Your email address is never shown to anyone.</Item>
        <Item>
          Other members can see your name, username, bio and avatar colour. If you turn off being discoverable, people can’t find you in search.
        </Item>
        <Item>Lists you mark “Friends” are visible to your friends. Private lists are visible only to you.</Item>
        <Item>
          Your friends can also see which films you’ve watched and how you rated them, unless you turn that off in your privacy settings. Your activity
          history is visible only to you.
        </Item>
      </Section>

      <Section title="Services eyelevel uses">
        <Item>
          <B>Google Firebase</B> (Authentication and Cloud Firestore) stores your account and everything above.
        </Item>
        <Item>
          <B>Vercel</B> hosts the website and its server. Like most websites, requests are logged with technical details such as your IP address. To
          stop abuse, the server briefly counts requests from each IP address. The count is kept in memory and is never saved; any count shared
          between servers uses a one-way hash of the address instead and expires after about a minute.
        </Item>
        <Item>
          <B>TMDB</B> supplies film information and images, and <B>JustWatch</B> (through TMDB) supplies where-to-watch information. eyelevel’s server
          asks them for films, never with your account details. Posters load straight from TMDB’s image servers.
        </Item>
        <Item>
          <B>Google, GitHub, Facebook and X</B>, only if you choose to sign in with them.
        </Item>
        <Item>eyelevel shows no ads, uses no analytics or tracking scripts, and doesn’t sell or share your data.</Item>
      </Section>

      <Section title="Stored on your device">
        <Item>
          Your browser keeps your sign-in session, your light or dark theme and, when you’re signed out, your streaming services. While you sign up,
          it also holds the name and username you chose until your account is ready. Clearing this site’s data removes them.
        </Item>
      </Section>

      <Section title="Deleting your data" testID="privacy-delete">
        <Item>
          Sign in, then go to{" "}
          <Link href="/profile" style={link}>
            Profile
          </Link>{" "}
          → Account → <B>Delete account</B>. It permanently deletes your profile, watchlists, ratings, friendships, activity and sign-in account,
          straight away.
        </Item>
        <Item>
          If you can’t sign in,{" "}
          <Link href="/forgot-password" style={link}>
            reset your password
          </Link>{" "}
          or sign in with the same Google, GitHub, Facebook or X account, then delete your account.
        </Item>
        <Item>
          Removing eyelevel in your Google, GitHub, Facebook or X settings stops future sign-ins with it but doesn’t delete your eyelevel data. Delete
          your account here first.
        </Item>
      </Section>

      <AppText variant="caption">If this page changes, the date at the top changes too.</AppText>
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
