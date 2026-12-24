import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AboutBlock } from "@/src/components/About";
import { RequireAccount } from "@/src/components/AppChrome";
import { ServicesSheet } from "@/src/components/movies/StreamingSettingsCard";
import { PreferencesSheet } from "@/src/components/profile/PreferencesSheet";
import { ActivitySection } from "@/src/components/profile/ActivitySection";
import { BlockedPeopleSheet, ChangePasswordSheet, DeleteAccountSheet, EditProfileSheet } from "@/src/components/profile/ProfileSheets";
import { FINDABLE_BY, findableNote, findFriendsError } from "@/src/components/social/FindFriends";
import { AppText } from "@/src/components/ui/AppText";
import { Avatar } from "@/src/components/ui/Avatar";
import { Button } from "@/src/components/ui/Button";
import MaterialIcons from "@/src/components/ui/icons";
import { Segmented } from "@/src/components/ui/Chip";
import { Card, GroupLabel, Row, RowCard, ScrollScreen, ToggleRow } from "@/src/components/ui/Layout";
import { LinkPressable, TextLink } from "@/src/components/ui/LinkPressable";
import { Notice } from "@/src/components/ui/States";
import { countDiary, subscribeRecentLogs } from "@/src/data/diary";
import { useAuth } from "@/src/context/AuthContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useSocial } from "@/src/context/SocialContext";
import { useStreaming } from "@/src/context/StreamingContext";
import { type ThemeMode, useTheme } from "@/src/context/ThemeContext";
import { useEditorStatus } from "@/src/hooks/useEditorial";
import { useOpenReports } from "@/src/hooks/useReports";
import { OPEN_REPORTS_LIMIT } from "@/src/data/safety";
import { linkedProviders, PROVIDER_LABELS } from "@/src/lib/authProviders";
import { todayIso } from "@/src/lib/diary";
import { friendlyError } from "@/src/lib/errors";
import { getFirebase } from "@/src/lib/firebase";
import { type TabPath, useTabNavigation } from "@/src/lib/navigation";
import { radius, spacing } from "@/src/theme/colors";

/**
 * Your profile: a page over the one you were on, opened from the top bar's
 * picture (or straight from a link). Signed out, it asks you to sign in.
 */
export default function ProfileScreen() {
  const { user, profile, userDoc } = useAuth();
  const signedIn = Boolean(user && profile && userDoc);
  return (
    <ScrollScreen narrow testID="profile-screen">
      <RequireAccount icon="person" title="Your profile" message="Manage your profile, privacy and preferences.">
        <ProfileContent />
      </RequireAccount>
      <View style={{ marginTop: spacing.xl }}>
        {/* Signed in, Appearance is a row of Settings above. */}
        <AboutBlock appearance={!signedIn} />
      </View>
      {signedIn ? <SignOutButton /> : null}
    </ScrollScreen>
  );
}

function SignOutButton() {
  const { signOut } = useAuth();
  const { toast } = useFeedback();
  const { showTab } = useTabNavigation();
  return (
    <View style={{ marginTop: spacing.xl }}>
      <Button
        title="Sign out"
        icon="logout"
        variant="secondary"
        fullWidth
        testID="sign-out"
        onPress={async () => {
          try {
            await signOut();
            toast("Signed out");
            showTab("/");
          } catch (e) {
            toast(friendlyError(e), { type: "error" });
          }
        }}
      />
    </View>
  );
}

type Sheets = "edit" | "password" | "delete" | "services" | "preferences";

function ProfileContent() {
  const { profile, user, userDoc, usernameNotice, clearUsernameNotice } = useAuth();
  const library = useLibrary();
  const social = useSocial();
  const streaming = useStreaming();
  const router = useRouter();
  const { showTab } = useTabNavigation();
  const { colors, mode, setMode } = useTheme();
  const [sheet, setSheet] = useState<Sheets | null>(null);
  const [open, setOpen] = useState({ privacy: false, account: false });
  const diary = useDiaryCounts(user?.uid ?? null, library.feedStatus === "blocked");
  if (!profile || !user || !userDoc) return null;
  const toggle = (section: "privacy" | "account") => setOpen((current) => ({ ...current, [section]: !current[section] }));
  const close = () => setSheet(null);
  const usesPassword = user.providerData.some((p) => p.providerId === "password");
  const providers = linkedProviders(user);
  const signInMethods = [...(usesPassword ? ["your password"] : []), ...providers.map((p) => PROVIDER_LABELS[p])];

  const stats: { label: string; value: number; tab?: TabPath }[] = [
    { label: "Lists", value: library.lists.filter((l) => !l.collection).length, tab: "/lists" },
    { label: "Saved", value: library.library.filter((e) => e.listIds.length).length },
    { label: "Watched", value: library.library.filter((e) => e.watched).length },
    { label: "Friends", value: social.friends.length, tab: "/friends" },
  ];
  const counts = diary.counts
    ? `${diary.counts.total === 1 ? "1 log" : `${diary.counts.total.toLocaleString()} logs`} · ${diary.counts.year.toLocaleString()} in ${todayIso().slice(0, 4)}`
    : undefined;
  const services = streaming.services.length;

  return (
    <View style={{ gap: spacing.lg }}>
      {usernameNotice ? (
        <Pressable onPress={clearUsernameNotice}>
          <Notice tone="warning">{usernameNotice}</Notice>
        </Pressable>
      ) : null}
      <Card>
        <View style={styles.identity}>
          <Avatar name={profile.displayName} color={profile.avatarColor} size={64} />
          <View style={{ flex: 1 }}>
            <AppText variant="title" testID="profile-name">
              {profile.displayName}
            </AppText>
            <AppText variant="muted" testID="profile-username">
              @{profile.username}
            </AppText>
          </View>
        </View>
        {profile.bio ? <AppText style={{ marginTop: spacing.md }}>{profile.bio}</AppText> : null}
        <View style={styles.stats}>
          {stats.map(({ label, value, tab }) => {
            const body = (
              <>
                <AppText variant="title">{value}</AppText>
                <AppText variant="caption">{label}</AppText>
              </>
            );
            return tab ? (
              <LinkPressable
                key={label}
                href={tab}
                onPress={() => showTab(tab)}
                accessibilityLabel={`${value} ${label.toLowerCase()}`}
                testID={`profile-stat-${label.toLowerCase()}`}
                style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                  styles.stat,
                  hovered && { backgroundColor: colors.surfaceAlt },
                  pressed && { opacity: 0.7 },
                ]}
              >
                {body}
              </LinkPressable>
            ) : (
              <View key={label} style={styles.stat}>
                {body}
              </View>
            );
          })}
        </View>
        <View style={{ marginTop: spacing.lg }}>
          <Button title="Edit profile" icon="edit" variant="main" fullWidth onPress={() => setSheet("edit")} testID="edit-profile" />
        </View>
      </Card>

      <RowCard testID="settings-card">
        <Row
          key="diary"
          title="Diary"
          subtitle={diary.blocked ? "Not available yet" : counts}
          subtitleTestID="diary-card-counts"
          chevron={!diary.blocked}
          onPress={diary.blocked ? undefined : () => router.push({ pathname: "/diary/[uid]", params: { uid: user.uid } })}
          testID="open-diary"
        />
        <View key="privacy">
          <Row title="Privacy" expanded={open.privacy} onPress={() => toggle("privacy")} testID="settings-privacy" />
          {open.privacy ? <PrivacySettings /> : null}
        </View>
        <Row
          key="streaming"
          title="Streaming services"
          subtitle={services ? `${services} chosen` : "None chosen"}
          chevron
          onPress={() => setSheet("services")}
          testID="settings-streaming"
        />
        <Row
          key="preferences"
          title="Movie preferences"
          subtitle="Favorite genres and language"
          chevron
          onPress={() => setSheet("preferences")}
          testID="settings-preferences"
        />
        <View key="appearance" style={styles.appearance}>
          <AppText variant="subtitle" style={{ fontSize: 15 }}>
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
        <View key="account">
          <Row title="Account" expanded={open.account} onPress={() => toggle("account")} testID="settings-account" />
          {open.account ? (
            <View style={styles.body}>
              {signInMethods.length ? (
                <AppText variant="muted" testID="sign-in-methods">
                  You can sign in with {listOf(signInMethods)}.
                </AppText>
              ) : null}
              {user.email ? (
                <AppText variant="caption" testID="profile-email">
                  {user.email} · only you can see your email
                </AppText>
              ) : null}
              <View style={styles.buttons}>
                {usesPassword ? <Button title="Change password" icon="lock-reset" variant="secondary" onPress={() => setSheet("password")} testID="change-password" /> : null}
                <Button title="Delete account" icon="delete-forever" variant="quiet" tone="danger" onPress={() => setSheet("delete")} testID="delete-account" />
              </View>
              <AppText variant="muted">
                Deleting your account permanently removes your profile, lists, ratings, diary, comments, friendships and activity.{" "}
                <TextLink href="/privacy" onPress={() => router.push("/privacy")} testID="privacy-link" style={{ color: colors.primary }}>
                  How eyelevel handles your data
                </TextLink>
              </AppText>
            </View>
          ) : null}
        </View>
      </RowCard>

      <EditorGroup />
      <ActivitySection />

      <EditProfileSheet visible={sheet === "edit"} onClose={close} />
      <ChangePasswordSheet visible={sheet === "password"} onClose={close} />
      <DeleteAccountSheet
        visible={sheet === "delete"}
        usesPassword={usesPassword}
        confirmWith={usesPassword || !providers.length ? null : PROVIDER_LABELS[providers[0]]}
        onClose={close}
      />
      <ServicesSheet visible={sheet === "services"} onClose={close} />
      <PreferencesSheet visible={sheet === "preferences"} onClose={close} />
    </View>
  );
}

/** How many logs you have, and this year. Counted again whenever the latest log changes. */
function useDiaryCounts(uid: string | null, blocked: boolean) {
  const [latest, setLatest] = useState<string | null>(null);
  const [counts, setCounts] = useState<{ total: number; year: number } | null>(null);
  useEffect(() => {
    if (!uid || blocked) return;
    const { db } = getFirebase();
    return subscribeRecentLogs(db, uid, 1, (recent) => setLatest(recent.map((e) => e.id).join(",")), () => setLatest(""));
  }, [uid, blocked]);
  useEffect(() => {
    if (!uid || blocked || latest === null) return;
    const { db } = getFirebase();
    let cancelled = false;
    Promise.all([countDiary(db, uid, { asFriend: false }), countDiary(db, uid, { asFriend: false, from: `${todayIso().slice(0, 4)}-01-01` })])
      .then(([total, year]) => !cancelled && setCounts({ total, year }))
      .catch(() => !cancelled && setCounts(null));
    return () => {
      cancelled = true;
    };
  }, [uid, blocked, latest]);
  return { counts, blocked };
}

/** Only for editors: the Editor’s desk, and how many reports are open (quiet if they can't be read yet). */
function EditorGroup() {
  const { status } = useEditorStatus();
  const { reports, loading, error } = useOpenReports();
  const router = useRouter();
  if (status !== "editor") return null;
  const count = reports.length >= OPEN_REPORTS_LIMIT ? `${OPEN_REPORTS_LIMIT}+` : String(reports.length);
  return (
    <View style={{ gap: spacing.sm }}>
      <GroupLabel>Editor</GroupLabel>
      <RowCard testID="editor-desk-card">
        <Row
          key="desk" // icon-scan-ignore: a key, not an icon
          title="Editor’s desk"
          subtitle="Curate Editor’s Choice lists and publish them for everyone."
          href="/editor"
          chevron
          onPress={() => router.push("/editor")}
          testID="open-editor-desk-profile"
        />
        {loading || error ? null : (
          <View key="reports" testID="reports-card">
            <Row title={`Reports · ${count} open`} href="/reports" chevron onPress={() => router.push("/reports")} testID="reports-link" />
          </View>
        )}
      </RowCard>
    </View>
  );
}

/** What friends and strangers can see and do: switches, and the people you've blocked. */
function PrivacySettings() {
  const { profile, user, userDoc, updateProfile, updatePrivacy, setFindable } = useAuth();
  const { toast } = useFeedback();
  const { blocked } = useSocial();
  const { colors } = useTheme();
  const [listingBlocked, setListingBlocked] = useState(false);
  // The page stays mounted under others: once the list is empty, close the sheet for good so it can't reopen on a later block.
  useEffect(() => {
    if (!blocked.size) setListingBlocked(false);
  }, [blocked.size]);
  const [saving, setSaving] = useState<string | null>(null);
  if (!profile || !user || !userDoc) return null;
  const findable = userDoc.privacy.findable === true;

  const save = async (key: string, fn: () => Promise<void | string>, describeError: (e: unknown) => string = friendlyError) => {
    setSaving(key);
    try {
      const message = await fn();
      toast(message || "Privacy settings saved", { type: message ? "info" : "success" });
    } catch (e) {
      toast(describeError(e), { type: "error" });
    } finally {
      setSaving(null);
    }
  };

  return (
    <View style={styles.body} testID="privacy-settings">
      <AppText variant="muted">
        Friends only ever see lists you mark “Friends” — private lists are never shared. Your email is never shown to anyone.
      </AppText>
      <ToggleRow
        label="Appear in search"
        description="Let people find you by name or username."
        value={profile.discoverable}
        disabled={saving !== null}
        onValueChange={(v) => save("discoverable", () => updateProfile({ discoverable: v }))}
        testID="toggle-discoverable"
      />
      <ToggleRow
        label="Let friends find me"
        description={
          findable && user.email && !user.emailVerified
            ? "Verify your email address so people who have it can find you."
            : `${FINDABLE_BY} can find you, even when you don't appear in search.`
        }
        value={findable}
        disabled={saving !== null}
        onValueChange={(v) =>
          save(
            "findable",
            async () => {
              const ways = await setFindable(v);
              return (v && findableNote(ways, user.email)) || undefined;
            },
            (e) => findFriendsError(e),
          )
        }
        testID="toggle-findable"
      />
      <ToggleRow
        label="Accept friend requests"
        value={profile.allowFriendRequests}
        disabled={saving !== null}
        onValueChange={(v) => save("requests", () => updateProfile({ allowFriendRequests: v }))}
        testID="toggle-requests"
      />
      <ToggleRow
        label="Show friends what I've watched"
        value={userDoc.privacy.shareWatched}
        disabled={saving !== null}
        onValueChange={(v) => save("watched", () => updatePrivacy({ ...userDoc.privacy, shareWatched: v }))}
        testID="toggle-share-watched"
      />
      <ToggleRow
        label="Show friends my ratings"
        value={userDoc.privacy.shareRatings}
        disabled={saving !== null}
        onValueChange={(v) => save("ratings", () => updatePrivacy({ ...userDoc.privacy, shareRatings: v }))}
        testID="toggle-share-ratings"
      />
      {blocked.size > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => setListingBlocked(true)} style={styles.blocked} testID="blocked-people">
          <AppText variant="label">Blocked people · {blocked.size}</AppText>
          <MaterialIcons name="chevron-right" size={22} color={colors.textMuted} />
        </Pressable>
      ) : null}
      <BlockedPeopleSheet visible={listingBlocked} onClose={() => setListingBlocked(false)} />
    </View>
  );
}

/** "a", "a or b", "a, b or c". */
function listOf(items: string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

const styles = StyleSheet.create({
  identity: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
  stats: { flexDirection: "row", justifyContent: "space-around", marginTop: spacing.lg },
  // Each count is a 44 px target (the web draws the box, and ignores hitSlop).
  stat: { alignItems: "center", justifyContent: "center", minWidth: 64, minHeight: 44, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  appearance: { gap: spacing.sm, minHeight: 56, paddingVertical: spacing.md },
  body: { gap: spacing.sm, paddingBottom: spacing.md },
  blocked: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48 },
});
