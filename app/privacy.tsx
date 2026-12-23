import { Link } from "expo-router";
import React from "react";
import { View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { ScrollScreen } from "@/src/components/ui/Layout";
import { EmailLink } from "@/src/components/ui/LinkPressable";
import { useTheme } from "@/src/context/ThemeContext";
import { SUPPORT_EMAIL } from "@/src/lib/links";
import { spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";

const UPDATED = "December 23, 2026";

/**
 * Privacy notice: what eyelevel stores, who can see it, the services involved,
 * and how to delete it. Its URL is also the privacy policy and data deletion
 * instructions URL for the Facebook sign-in app (see DEPLOYMENT.md).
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
          <B>Your account:</B> your email address and how you sign in: a password, or a Google, GitHub or Facebook account. Passwords go straight to
          Firebase Authentication, which keeps them hashed; eyelevel’s database never holds them. If you sign in with Google, GitHub or Facebook, that
          service shares your name, email address and profile picture for the sign-in.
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
        <Item>
          <B>If you let friends find you:</B> a one-way code made from your verified email address, and the id of your GitHub account if you connected
          one, each pointing to your profile. See “Finding friends” below.
        </Item>
        <Item>
          <B>If you swipe together:</B> the round’s ten films, and for each person in it a first name, a colour and which films they said yes or no
          to. See “Swipe together” below.
        </Item>
        <Item>
          <B>If you send a list:</B> a copy of the list’s name, its films (up to 200), your name and an optional note, and for each person who goes
          through it their name and which films they kept and skipped. If you remove someone from a link, a note of their account (no name) so
          they can’t rejoin; if you delete a collection made from a sent list, a note that you did, so it isn’t made again. See “Sending a list” below.
        </Item>
        <Item>
          <B>Reports and blocks:</B> what you report and the people you block. See “Reports and blocks” below.
        </Item>
        <Item>
          <B>The community rules:</B> which version of the{" "}
          <Link href="/rules" style={link}>
            Community rules
          </Link>{" "}
          you agreed to, when you created your account or, if it’s older than them, before your first review or comment since.
        </Item>
      </Section>

      <Section title="Who can see it">
        <Item>Your email address is never shown to anyone.</Item>
        <Item>
          Other members can see your name, username, bio and avatar colour. If you turn off being discoverable, people can’t find you in search.
        </Item>
        <Item>
          Lists you mark “Friends” are visible to your friends. Private lists are visible only to you, and stay that way when you send one: what’s
          shared is a copy, not the list. See “Sending a list” below.
        </Item>
        <Item>
          Watch together matches lists marked “Friends” (private lists never count, yours included) and what your friends have watched and rated, if
          they share that. The matching happens on your device, and nothing new is stored.
        </Item>
        <Item>
          Your friends can also see which films you’ve watched and how you rated them, unless you turn that off in your privacy settings. Your activity
          history is visible only to you.
        </Item>
        <Item>If someone reports your comment or review, eyelevel’s editors see a copy of it with the report. See “Reports and blocks” below.</Item>
      </Section>

      <Section title="Swipe together" testID="privacy-swipe">
        <Item>
          A round of Swipe together is open to anyone with its link, QR code or six-character code: they can see its films, who started it and who has
          joined. Once you join, everyone in the round sees your first name (your display name if you’re signed in) and which films you said yes or
          no to.
        </Item>
        <Item>
          Joining without an account uses an anonymous sign-in from Firebase: a random id kept in your browser, with no email address or password.
          It can only take part in rounds.
        </Item>
        <Item>
          Tapping phones, or a tag you write the round’s link to, passes only that link, over NFC, between the phones or the tag. Nothing about it
          is stored.
        </Item>
        <Item>
          Whoever started a round can take someone out of it, which deletes that person’s swipes in it.
        </Item>
        <Item>
          A round closes a day after it starts, and it’s deleted with everyone’s swipes in it, usually within a day after that. Saving a match to your
          watchlist keeps that film in your lists, as any save does.
        </Item>
      </Section>

      <Section title="Sending a list" testID="privacy-send">
        <Item>
          When you send a list or collection, eyelevel makes a link. Anyone with the link can see the list’s name, your name, your note and the
          films, until you stop sharing or 30 days pass. It’s a copy made when you sent it: later changes to your list aren’t in it, and your list
          itself isn’t shared. People who already started keep access until they finish, up to 30 days, unless you remove them.
        </Item>
        <Item>
          When someone goes through it, you see their name and which films they kept and skipped, and they see yours. Each of you keeps your own
          collection in your own lists. It starts private, and you decide who sees it.
        </Item>
        <Item>
          A finished pick is kept for 90 days, so your copy of the collection can reach you. Then it’s deleted. Unfinished picks are deleted 30 days
          after they started, and a send once it’s closed and has no picks left, usually within a day.
        </Item>
        <Item>
          When you remove someone from a link you sent, eyelevel keeps a note of their account, without their name, so they can’t rejoin it. It’s
          deleted with the send, which the nightly clean-up does once the link has closed and every pick in it has expired: up to about four months
          after it closes, if someone started just before it closed (they have 30 days to finish, and a finished pick is kept 90 days). When you
          delete a collection made from a sent list, eyelevel keeps a note that you did, so it isn’t made again. It’s deleted with your account.
        </Item>
        <Item>
          Going through a link needs an eyelevel account. Links shared in chat apps show a generic eyelevel card, not your list’s details.
        </Item>
      </Section>

      <Section title="Finding friends" testID="privacy-find-friends">
        <Item>
          <B>Let friends find me</B> is off until you turn it on (on the Friends tab, the first time you open it, or in your profile’s privacy settings). While it’s on,
          anyone signed in who has your email address, or knows your GitHub account, can find your profile. eyelevel keeps a SHA-256 code of your
          verified email address for this, never the address itself, but anyone who already has the address can make the same code: that’s how
          friends find you. Turning it off deletes the codes.
        </Item>
        <Item>
          <B>Your contacts:</B> when you check them, eyelevel reads only their email addresses, on your device. It turns each one into the same kind
          of code and looks the codes up. Your contacts and their addresses are never uploaded or kept. In a browser you pick which contacts to check;
          the app on your phone asks for permission first, then reads them all.
        </Item>
        <Item>
          <B>GitHub:</B> to look up the people you follow there, you connect your GitHub account to eyelevel (you can then also sign in with it).
          eyelevel reads the list of who you follow from GitHub in your browser, each time you look, and doesn’t keep it.
        </Item>
        <Item>
          <B>Invite links</B> contain your account’s id and lead to your profile. Your QR code on the Friends tab, and tapping phones in the Android
          app, pass on the same link. Nothing is stored about who you invite.
        </Item>
        <Item>
          <B>People nearby:</B> when you look for people nearby (Friends → Add friends in person), eyelevel asks your browser or phone for your
          location. Where exactly you are is never sent or kept: eyelevel works out which area of about 150 m you’re in and, while you look, saves
          that your account is in that area and the eight round it, so people looking there at the same time see your name and can add you. It’s
          refreshed every minute while you look and stops when you tap Stop, leave the page, put the app away, or after 5 minutes; those entries are
          then deleted. If the page closes first, others stop seeing you within 2 minutes, no one can read the entries left after 15, and they’re
          deleted that night. Your location is never used in the background. Like being seen in a room, anyone looking near that place at the same
          moment can see you there, and eyelevel can’t check that people really are where their phone says, so look only when you want to be found.
        </Item>
      </Section>

      <Section title="Reports and blocks" testID="privacy-reports">
        <Item>
          When you report a comment, a review or a person, eyelevel keeps the report: who sent it and who it’s about, your reason and note, when you
          sent it, and a copy of the comment or review as it was then. Only eyelevel’s editors see reports. The person you report isn’t told who
          reported them.
        </Item>
        <Item>
          Reports you made are deleted with your account. Reports about you are deleted 90 days after an editor has handled them (until then they’re
          kept), even if you delete your account in the meantime, so that deleting an account doesn’t erase evidence of abuse.
        </Item>
        <Item>
          When you block someone, eyelevel keeps that you blocked them until you unblock them or delete your account. Only you can see who you’ve
          blocked; they aren’t told.
        </Item>
      </Section>

      <Section title="Trailers" testID="privacy-trailers">
        <Item>
          Trailers play inside eyelevel in YouTube’s privacy-enhanced player. When you play one, YouTube (Google) receives your device’s IP address and
          may store data under{" "}
          <Link href="https://policies.google.com/privacy" style={link}>
            Google’s privacy policy
          </Link>
          .
        </Item>
        <Item>
          Finding a trailer sends YouTube only the film’s title and year, from eyelevel’s server and not your device, and only when TMDB has no
          trailer for the film.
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
          <B>YouTube</B> (Google) plays trailers and, for a film TMDB has no trailer for, finds one. See “Trailers” above.
        </Item>
        <Item>
          <B>Google, GitHub and Facebook</B>, only if you choose to sign in with them, and GitHub if you look up the people you follow there.
        </Item>
        <Item>eyelevel shows no ads, uses no analytics or tracking scripts, and doesn’t sell or share your data.</Item>
      </Section>

      <Section title="Stored on your device">
        <Item>
          Your browser keeps your sign-in session, your light or dark theme and, when you’re signed out, your streaming services. While you sign up,
          it also holds the name and username you chose until your account is ready. If you swipe together, it remembers the first name you gave and
          the codes of the rounds you joined in the last day. On Discover’s cards it keeps the films you swiped left on, so they don’t come back,
          and, while you’re signed out, the ones you swiped right on, until you sign in and they go on your watchlist; it also notes that you’ve
          swiped, so the line explaining the cards goes after your first swipe. People nearby keeps which areas it last put you in until it has
          deleted them. Clearing this site’s data removes all of these.
        </Item>
      </Section>

      <Section title="Deleting your data" testID="privacy-delete">
        <Item>
          Sign in, then open{" "}
          <Link href="/profile" style={link}>
            your profile
          </Link>{" "}
          (the picture at the top right) → Account → <B>Delete account</B>. It permanently deletes your profile, watchlists, ratings, diary,
          friendships, activity, your likes and comments on friends’ logs, the reports you made, the people you blocked, the codes friends find you by
          and your sign-in account, straight
          away, along with the lists you sent (and the picks people made in them), your own picks in lists others sent you, the notes of collections you
          deleted and your swipes in rounds you joined on that device and your People nearby entries. Collections you kept are lists, so they’re deleted
          with the rest. If a sender had removed you from a link, their note of your account stays until their send is cleaned up (see
          “Sending a list”). Swipes in rounds joined on another device
          go when the round is deleted, within two days. Reports about you stay until 90 days after an editor has handled them (see “Reports and
          blocks”).
        </Item>
        <Item>
          If you can’t sign in,{" "}
          <Link href="/forgot-password" style={link}>
            reset your password
          </Link>{" "}
          or sign in with the same Google, GitHub or Facebook account, then delete your account.
        </Item>
        <Item>
          Removing eyelevel in your Google, GitHub or Facebook settings stops future sign-ins with it but doesn’t delete your eyelevel data. Delete your
          account here first.
        </Item>
      </Section>

      {SUPPORT_EMAIL ? (
        <Section title="Contact" testID="privacy-contact">
          <Item>
            Questions about your data or this page, or something you’d like eyelevel to do with your data? Email <EmailLink address={SUPPORT_EMAIL} />.
          </Item>
        </Section>
      ) : null}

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
