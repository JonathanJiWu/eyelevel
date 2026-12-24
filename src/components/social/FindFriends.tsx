import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Platform, Share, StyleSheet, View } from "react-native";
import { UserRow } from "@/src/components/social/UserRow";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { InPersonOptions, InPersonPanel, type InPersonOpen } from "@/src/components/social/InPerson";
import { Card, SectionHeader } from "@/src/components/ui/Layout";
import { Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { signInProviders } from "@/src/config/env";
import { fetchGithubFollowing, findFriendsReady, lookUpFindKeys } from "@/src/data/findFriends";
import { getProfileCached } from "@/src/data/profile";
import type { Profile } from "@/src/data/types";
import { useAuth } from "@/src/context/AuthContext";
import { useSocial } from "@/src/context/SocialContext";
import { withoutBlocked } from "@/src/lib/blocking";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useTheme } from "@/src/context/ThemeContext";
import { contactsSupport, readContactEmails } from "@/src/lib/contacts";
import { errorCode, friendlyError } from "@/src/lib/errors";
import { contactFindKeys, githubFindKeys, type FindKey } from "@/src/lib/findKeys";
import { getFirebase } from "@/src/lib/firebase";
import { inviteLink, inviteMessage, siteOrigin } from "@/src/lib/invite";
import { radius, spacing } from "@/src/theme/colors";

type Source = "contacts" | "github" | "email";

interface Found {
  source: Source;
  /** How many addresses or accounts were checked. */
  checked: number;
  people: Profile[];
}

const NOBODY: Record<Source, string> = {
  contacts: "None of those contacts are on eyelevel yet, or they haven't let friends find them. Invite them instead.",
  github: "None of the people you follow on GitHub are on eyelevel yet, or they haven't let friends find them.",
  email: "We couldn't find anyone with that address. They may not be on eyelevel, or haven't let friends find them.",
};

const CONTACTS_DISCLOSURE =
  "eyelevel reads the email addresses in your phone's contacts, turns each into a one-way code on your phone, and checks the codes against members who let friends find them. Your contacts aren't uploaded or kept.";

/** Who can find someone who lets friends find them ("… can find you"). */
export const FINDABLE_BY = signInProviders.includes("github")
  ? "People who have your email address, or know your GitHub account,"
  : "People who have your email address";

/** What to say after "Let friends find me" was turned on with `ways` ways to be found. */
export function findableNote(ways: number, email: string | null): string | null {
  if (ways) return null;
  return email ? "Saved. Friends can find you once you verify your email address." : "Saved. Friends can find you once your account has a verified email address.";
}

/** Errors about finding friends, including before its database rules are published. */
export function findFriendsError(error: unknown, fallback?: string): string {
  return errorCode(error) === "permission-denied" ? "Finding friends isn’t available yet. Please try again later." : friendlyError(error, fallback);
}

/** Ignored: the person closed the window or picker themselves. */
const CANCELLED = new Set(["auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/user-cancelled"]);

/**
 * Friends → Friends: the Add friends card. Asks once whether you'd like to be
 * findable yourself ("Let friends find me"), then the search (its `children`)
 * and one row of Quiet options: an invite link, My QR code and People nearby
 * (InPerson), your contacts (the Android app; Chrome on Android picks contacts),
 * the people you follow on GitHub (web, when GitHub sign-in is on) and email
 * addresses typed in. See src/data/findFriends.ts.
 */
export function FindFriends({ children }: { children?: React.ReactNode }) {
  const { user, userDoc, setFindable, githubToken } = useAuth();
  const { toast, confirm } = useFeedback();
  const { colors } = useTheme();
  const [busy, setBusy] = useState<Source | "findable" | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const { blocked } = useSocial();
  const foundPeople = useMemo(() => (found ? withoutBlocked(found.people, (p) => p.uid, blocked) : []), [found, blocked]);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [emailsOpen, setEmailsOpen] = useState(false);
  const [inPerson, setInPerson] = useState<InPersonOpen>(null);
  const [emails, setEmails] = useState("");
  const [emailsError, setEmailsError] = useState<string | null>(null);
  // Whether the published database rules include finding friends, checked
  // for someone who hasn't chosen yet. (A choice could only be saved under
  // those rules.) Until then they're neither asked nor offered look-ups.
  const [ready, setReady] = useState<boolean | null>(null);
  const uid = user?.uid;
  const undecided = userDoc?.privacy.findable === undefined;
  useEffect(() => {
    if (!uid || !undecided) return;
    let cancelled = false;
    void findFriendsReady(getFirebase().db, uid).then((ok) => {
      if (!cancelled) setReady(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [uid, undecided]);
  if (!user || !userDoc) return <Card testID="find-friends">{children}</Card>;
  const unavailable = undecided && ready === false;

  const contacts = contactsSupport();
  const github = Platform.OS === "web" && signInProviders.includes("github");
  const origin = siteOrigin();

  const chooseFindable = async (on: boolean) => {
    setBusy("findable");
    try {
      const ways = await setFindable(on);
      const note = on ? findableNote(ways, user.email) : null;
      if (!on) toast("Okay. You can change this in your profile's privacy settings.", { type: "info" });
      else if (note) toast(note, { type: "info", durationMs: 6000 });
      else toast("Friends can now find you");
    } catch (e) {
      toast(findFriendsError(e), { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  const lookUp = async (source: Source, keys: FindKey[]) => {
    const { db } = getFirebase();
    const uids = await lookUpFindKeys(db, keys, user.uid);
    const people = (await Promise.all(uids.map((uid) => getProfileCached(db, uid).catch(() => null)))).filter((p): p is Profile => p !== null);
    people.sort((a, b) => a.displayName.localeCompare(b.displayName));
    setFound({ source, checked: keys.length, people });
  };

  const run = async (source: Source, work: () => Promise<void>) => {
    setBusy(source);
    setError(null);
    setFound(null);
    try {
      await work();
    } catch (e) {
      if (!CANCELLED.has(errorCode(e) ?? "") && !(e instanceof Error && e.name === "AbortError")) {
        setError(findFriendsError(e, source === "contacts" ? "We couldn't read your contacts." : "That didn't work. Please try again."));
      }
    } finally {
      setBusy(null);
    }
  };

  // The browser opens its contact picker and sign-in popup only straight from
  // a tap, so nothing is awaited before them.
  const fromContacts = async () => {
    if (Platform.OS !== "web" && !(await confirm({ title: "Check your contacts?", message: CONTACTS_DISCLOSURE, confirmLabel: "Continue" }))) return;
    await run("contacts", async () => {
      const addresses = await readContactEmails();
      if (!addresses) return;
      const keys = contactFindKeys(addresses, user.email);
      if (!keys.length) {
        setError("Those contacts have no email addresses to check.");
        return;
      }
      await lookUp("contacts", keys);
    });
  };

  const fromGithub = () =>
    run("github", async () => {
      const token = await githubToken();
      await lookUp("github", githubFindKeys(await fetchGithubFollowing(token)));
    });

  const fromEmails = async () => {
    const keys = contactFindKeys(emails.split(/[\s,;]+/), user.email);
    if (!keys.length) {
      setEmailsError("Enter someone's email address.");
      return;
    }
    setEmailsError(null);
    await run("email", () => lookUp("email", keys));
  };

  const invite = async () => {
    if (!origin) return;
    const url = inviteLink(origin, user.uid);
    const message = inviteMessage(url);
    if (Platform.OS !== "web") {
      await Share.share({ message }).catch(() => undefined);
      return;
    }
    const share = typeof navigator !== "undefined" ? navigator.share?.bind(navigator) : undefined;
    if (share) {
      try {
        await share({ title: "eyelevel", text: message, url });
        return;
      } catch (e) {
        if (e instanceof Error && e.name === "AbortError") return;
      }
    }
    setLink(url);
    try {
      await navigator.clipboard.writeText(url);
      toast("Invite link copied");
    } catch {
      // Shown below to copy by hand.
    }
  };

  return (
    <Card testID="find-friends">
      <View style={{ gap: spacing.md }}>
        <SectionHeader title="Add friends" />

        {undecided && ready ? (
          <View style={styles.prompt} testID="findable-prompt">
            <AppText variant="subtitle">Let friends find you?</AppText>
            <AppText variant="muted">
              {FINDABLE_BY} could find your profile here. You can change this any time in your profile&apos;s privacy settings.
            </AppText>
            <View style={styles.buttons}>
              {/* Both Secondary: a setting asked once, not the screen's main action (Accept is, when a request waits). */}
              <Button title="Let friends find me" variant="secondary" loading={busy === "findable"} disabled={busy !== null} onPress={() => chooseFindable(true)} testID="findable-yes" />
              <Button title="Not now" variant="secondary" disabled={busy !== null} onPress={() => chooseFindable(false)} testID="findable-no" />
            </View>
          </View>
        ) : null}

        {children}

        <View style={styles.buttons}>
          {origin ? <Button title="Invite link" icon="share" variant="quiet" onPress={invite} disabled={busy !== null} testID="invite-friends" /> : null}
          <InPersonOptions open={inPerson} onToggle={(next) => setInPerson((current) => (current === next ? null : next))} disabled={busy !== null} />
          {github && !unavailable ? (
            <Button title="GitHub" icon="code" variant="quiet" loading={busy === "github"} disabled={busy !== null} onPress={fromGithub} accessibilityLabel="People you follow on GitHub" testID="find-from-github" />
          ) : null}
          {!unavailable ? (
            <Button
              title="Email or contacts"
              icon="alternate-email"
              variant="quiet"
              disabled={busy !== null}
              onPress={() => setEmailsOpen((open) => !open)}
              accessibilityState={{ expanded: emailsOpen }}
              testID="find-by-email"
            />
          ) : null}
        </View>

        {unavailable ? (
          <AppText variant="muted" testID="find-friends-unavailable">
            Looking up friends you know isn&apos;t available yet.{origin ? " You can still invite them with a link." : ""}
          </AppText>
        ) : null}

        <InPersonPanel open={inPerson} onClose={() => setInPerson(null)} />

        {link ? (
          <View style={{ gap: 4 }}>
            <AppText variant="muted">Send this link to friends:</AppText>
            <AppText selectable style={[styles.link, { borderColor: colors.border }]} testID="invite-link">
              {link}
            </AppText>
          </View>
        ) : null}

        {emailsOpen && !unavailable ? (
          <View style={{ gap: spacing.sm }}>
            <TextField
              value={emails}
              onChangeText={setEmails}
              placeholder="friend@example.com"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              inputMode="email"
              accessibilityLabel="Friends' email addresses"
              helper="One or more addresses, separated by commas or spaces."
              error={emailsError}
              onSubmitEditing={fromEmails}
              testID="find-emails"
            />
            <View style={styles.buttons}>
              <Button title="Look up" variant="secondary" loading={busy === "email"} disabled={busy !== null} onPress={fromEmails} testID="find-emails-submit" />
              {contacts !== "none" ? (
                <Button title="From your contacts" icon="contacts" variant="secondary" loading={busy === "contacts"} disabled={busy !== null} onPress={fromContacts} testID="find-from-contacts" />
              ) : null}
            </View>
            {contacts === "picker" ? <AppText variant="muted">You choose which contacts to check. Only one-way codes of their email addresses leave your phone.</AppText> : null}
          </View>
        ) : null}

        {busy && busy !== "findable" && !found ? <ActivityIndicator color={colors.primary} /> : null}
        {error ? <Notice tone="danger">{error}</Notice> : null}

        {found ? (
          <View style={{ gap: spacing.sm }} testID="find-results">
            <AppText variant="subtitle" testID="find-results-summary">
              {foundPeople.length
                ? `${foundPeople.length} ${foundPeople.length === 1 ? "person" : "people"} you know ${foundPeople.length === 1 ? "is" : "are"} on eyelevel`
                : NOBODY[found.source]}
            </AppText>
            {found.source !== "email" ? (
              <AppText variant="caption">
                Checked {found.checked} {found.source === "github" ? "GitHub account" : "email address"}
                {found.checked === 1 ? "" : found.source === "github" ? "s" : "es"}.
              </AppText>
            ) : null}
            {foundPeople.map((person) => (
              <UserRow key={person.uid} profile={person} />
            ))}
          </View>
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  prompt: { gap: spacing.sm },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  link: { padding: spacing.sm, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
});
