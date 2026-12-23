import { limit, onSnapshot, orderBy, query } from "@/src/lib/firestore";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { RequireAccount } from "@/src/components/AppChrome";
import { DiaryRow } from "@/src/components/diary/EntryViews";
import { RatingSpread } from "@/src/components/diary/RatingSpread";
import { StreamingSettingsCard } from "@/src/components/movies/StreamingSettingsCard";
import { FINDABLE_BY, findableNote, findFriendsError } from "@/src/components/social/FindFriends";
import { AppText } from "@/src/components/ui/AppText";
import { Avatar } from "@/src/components/ui/Avatar";
import { Button, ExternalLinkButton } from "@/src/components/ui/Button";
import MaterialIcons from "@/src/components/ui/icons";
import { Chip, ChipRow, Segmented } from "@/src/components/ui/Chip";
import { Card, Divider, ScrollScreen, ToggleRow } from "@/src/components/ui/Layout";
import { EmailLink, LinkPressable, TextLink } from "@/src/components/ui/LinkPressable";
import { Sheet } from "@/src/components/ui/Sheet";
import { Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { countDiary, subscribeRecentLogs } from "@/src/data/diary";
import { isUsernameAvailable, ProfileModerationError, UsernameTakenError } from "@/src/data/profile";
import { refs, toActivity } from "@/src/data/refs";
import { AVATAR_COLORS, LIMITS, type Activity, type DiaryEntry } from "@/src/data/types";
import { useAuth } from "@/src/context/AuthContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useReferenceData } from "@/src/context/ReferenceDataContext";
import { useSocial } from "@/src/context/SocialContext";
import { useTheme, type ThemeMode } from "@/src/context/ThemeContext";
import { useProfiles } from "@/src/hooks/useProfiles";
import { useDebouncedValue } from "@/src/hooks/useDebouncedValue";
import { useEditorStatus } from "@/src/hooks/useEditorial";
import { useOpenReports } from "@/src/hooks/useReports";
import { OPEN_REPORTS_LIMIT } from "@/src/data/safety";
import { linkedProviders, PROVIDER_LABELS } from "@/src/lib/authProviders";
import { todayIso } from "@/src/lib/diary";
import { friendlyError } from "@/src/lib/errors";
import { getFirebase } from "@/src/lib/firebase";
import { DEVELOPER_LINKS, SUPPORT_EMAIL, TIP_URL } from "@/src/lib/links";
import { isAllowed, MODERATION_MESSAGE } from "@/src/lib/moderation";
import { appVersion, findUpdate, offersUpdates } from "@/src/lib/updateCheck";
import { offerUpdate } from "@/src/components/UpdateNotice";
import { TMDB_NOTICE, TmdbLogoLink } from "@/src/components/TmdbCredit";
import { type TabPath, useTabNavigation } from "@/src/lib/navigation";
import { starText } from "@/src/lib/ratings";
import { validateDisplayName, validatePassword, validateUsername } from "@/src/lib/validation";
import { radius, spacing } from "@/src/theme/colors";

export default function ProfileScreen() {
  const { user, initializing } = useAuth();
  return (
    <ScrollScreen narrow testID="profile-screen">
      <RequireAccount icon="person" title="Your profile" message="Sign in to manage your profile, privacy settings and preferences.">
        <ProfileContent />
      </RequireAccount>
      <View style={{ marginTop: spacing.xl, gap: spacing.lg }}>
        {/* Signed in, the card sits with the account settings instead. */}
        {!user && !initializing ? <StreamingSettingsCard /> : null}
        <ThemeCard />
        <AboutCard />
        <CreditsCard />
      </View>
    </ScrollScreen>
  );
}

function ProfileContent() {
  const { profile, user, userDoc, usernameNotice, clearUsernameNotice, signOut } = useAuth();
  const library = useLibrary();
  const social = useSocial();
  const { toast } = useFeedback();
  const router = useRouter();
  const { showTab } = useTabNavigation();
  const { colors } = useTheme();
  const [editing, setEditing] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [deleting, setDeleting] = useState(false);
  if (!profile || !user || !userDoc) return null;
  const usesPassword = user.providerData.some((p) => p.providerId === "password");
  const providers = linkedProviders(user);
  const signInMethods = [...(usesPassword ? ["your password"] : []), ...providers.map((p) => PROVIDER_LABELS[p])];

  const stats: { label: string; value: number; tab?: TabPath }[] = [
    { label: "Lists", value: library.lists.filter((l) => !l.collection).length, tab: "/lists" },
    { label: "Saved", value: library.library.filter((e) => e.listIds.length).length },
    { label: "Watched", value: library.library.filter((e) => e.watched).length },
    { label: "Friends", value: social.friends.length, tab: "/friends" },
  ];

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
            {user.email ? (
              <AppText variant="caption" testID="profile-email">
                {user.email} · only you can see your email
              </AppText>
            ) : null}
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
        <View style={styles.buttons}>
          <Button title="Edit profile" icon="edit" variant="secondary" onPress={() => setEditing(true)} testID="edit-profile" />
          <Button
            title="Sign out"
            icon="logout"
            variant="outline"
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
      </Card>


      <DiaryCard />
      <EditorDeskCard />
      <ReportsRow />
      <PrivacyCard />
      <PreferencesCard />
      <StreamingSettingsCard />
      <ActivityCard />

      <Card>
        <AppText variant="title" accessibilityRole="header">
          Account
        </AppText>
        {signInMethods.length ? (
          <AppText variant="muted" style={{ marginTop: spacing.xs }} testID="sign-in-methods">
            You can sign in with {listOf(signInMethods)}.
          </AppText>
        ) : null}
        <View style={[styles.buttons, { marginTop: spacing.md }]}>
          {usesPassword ? <Button title="Change password" icon="lock-reset" variant="outline" onPress={() => setChangingPassword(true)} testID="change-password" /> : null}
          <Button title="Delete account" icon="delete-forever" variant="ghost" style={{}} onPress={() => setDeleting(true)} testID="delete-account" />
        </View>
        <AppText variant="caption" style={{ marginTop: spacing.sm }} color={colors.textMuted}>
          Deleting your account permanently removes your profile, lists, ratings, diary, comments, friendships and activity.{" "}
          <TextLink href="/privacy" onPress={() => router.push("/privacy")} testID="privacy-link" style={{ color: colors.primary }}>
            How eyelevel handles your data
          </TextLink>
        </AppText>
      </Card>

      <EditProfileSheet visible={editing} onClose={() => setEditing(false)} />
      <ChangePasswordSheet visible={changingPassword} onClose={() => setChangingPassword(false)} />
      <DeleteAccountSheet
        visible={deleting}
        usesPassword={usesPassword}
        confirmWith={usesPassword || !providers.length ? null : PROVIDER_LABELS[providers[0]]}
        onClose={() => setDeleting(false)}
      />
    </View>
  );
}

/** Only for editors: the way into the Editor's Choice portal. */
function EditorDeskCard() {
  const { status } = useEditorStatus();
  const router = useRouter();
  if (status !== "editor") return null;
  return (
    <Card testID="editor-desk-card">
      <AppText variant="title" accessibilityRole="header">
        Editor’s desk
      </AppText>
      <AppText variant="muted" style={{ marginTop: 4 }}>
        You’re an editor. Curate Editor’s Choice lists and publish them for everyone.
      </AppText>
      <Button
        title="Open the editor’s desk"
        icon="edit-note"
        onPress={() => router.push("/editor")}
        style={{ alignSelf: "flex-start", marginTop: spacing.md }}
        testID="open-editor-desk-profile"
      />
    </Card>
  );
}

/** Only for editors: how many reports are open, and the way into them. Quiet if they can't be read yet. */
function ReportsRow() {
  const { status } = useEditorStatus();
  const { reports, loading, error } = useOpenReports();
  const { colors } = useTheme();
  const router = useRouter();
  if (status !== "editor" || loading || error) return null;
  const count = reports.length >= OPEN_REPORTS_LIMIT ? `${OPEN_REPORTS_LIMIT}+` : String(reports.length);
  return (
    <Card testID="reports-card">
      <Pressable
        accessibilityRole="link"
        onPress={() => router.push("/reports")}
        style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
        testID="reports-link"
      >
        <AppText variant="label">Reports · {count} open</AppText>
        <MaterialIcons name="chevron-right" size={22} color={colors.textMuted} />
      </Pressable>
    </Card>
  );
}

function PrivacyCard() {
  const { profile, user, userDoc, updateProfile, updatePrivacy, setFindable } = useAuth();
  const { toast } = useFeedback();
  const { blocked } = useSocial();
  const { colors } = useTheme();
  const [listingBlocked, setListingBlocked] = useState(false);
  // Tabs stay mounted: once the list is empty, close the sheet for good so it can't reopen on a later block.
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
    <Card testID="privacy-settings">
      <AppText variant="title" accessibilityRole="header">
        Privacy
      </AppText>
      <AppText variant="muted" style={{ marginBottom: spacing.sm }}>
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
      <Divider />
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
      <Divider />
      <ToggleRow
        label="Accept friend requests"
        value={profile.allowFriendRequests}
        disabled={saving !== null}
        onValueChange={(v) => save("requests", () => updateProfile({ allowFriendRequests: v }))}
        testID="toggle-requests"
      />
      <Divider />
      <ToggleRow
        label="Show friends what I've watched"
        value={userDoc.privacy.shareWatched}
        disabled={saving !== null}
        onValueChange={(v) => save("watched", () => updatePrivacy({ ...userDoc.privacy, shareWatched: v }))}
        testID="toggle-share-watched"
      />
      <Divider />
      <ToggleRow
        label="Show friends my ratings"
        value={userDoc.privacy.shareRatings}
        disabled={saving !== null}
        onValueChange={(v) => save("ratings", () => updatePrivacy({ ...userDoc.privacy, shareRatings: v }))}
        testID="toggle-share-ratings"
      />
      {blocked.size > 0 ? (
        <>
          <Divider />
          <Pressable
            accessibilityRole="button"
            onPress={() => setListingBlocked(true)}
            style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: spacing.sm }}
            testID="blocked-people"
          >
            <AppText variant="label">Blocked people · {blocked.size}</AppText>
            <MaterialIcons name="chevron-right" size={22} color={colors.textMuted} />
          </Pressable>
        </>
      ) : null}
      <BlockedPeopleSheet visible={listingBlocked} onClose={() => setListingBlocked(false)} />
    </Card>
  );
}

/** Everyone you've blocked, by name, each with Unblock (which doesn't make you friends again). */
function BlockedPeopleSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { blocked, unblock } = useSocial();
  const { toast } = useFeedback();
  const { colors } = useTheme();
  const people = useProfiles([...blocked]);
  const [busy, setBusy] = useState<string | null>(null);
  // A failure shows in the sheet: in the apps a toast would be hidden under it.
  const [error, setError] = useState<string | null>(null);
  const rows = [...blocked]
    .map((uid) => ({ uid, profile: people[uid] ?? null, loaded: uid in people }))
    .sort((a, b) => (a.profile?.displayName ?? "~").localeCompare(b.profile?.displayName ?? "~") || a.uid.localeCompare(b.uid));

  const remove = async (uid: string, name: string) => {
    setBusy(uid);
    setError(null);
    try {
      await unblock(uid);
      toast(`Unblocked ${name}`);
    } catch (e) {
      setError(friendlyError(e, `We couldn't unblock ${name}. Please try again.`));
    } finally {
      setBusy(null);
    }
  };
  const close = () => {
    setError(null);
    onClose();
  };

  return (
    <Sheet visible={visible} onClose={close} title="Blocked people" testID="blocked-sheet">
      {rows.map(({ uid, profile, loaded }, i) => {
        const name = profile?.displayName ?? (loaded ? "Deleted account" : "…");
        return (
          <View key={uid}>
            {i ? <Divider /> : null}
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm }}>
              <Avatar name={profile?.displayName ?? "?"} color={profile?.avatarColor} size={40} />
              <View style={{ flex: 1 }}>
                <AppText variant="label">{name}</AppText>
                {profile ? (
                  <AppText variant="caption" color={colors.textMuted}>
                    @{profile.username}
                  </AppText>
                ) : null}
              </View>
              <Button
                title="Unblock"
                variant="outline"
                size="sm"
                loading={busy === uid}
                disabled={busy !== null}
                onPress={() => remove(uid, name)}
                testID={`unblock-${profile?.username ?? uid}`}
              />
            </View>
          </View>
        );
      })}
      {error ? (
        <Notice tone="danger" testID="unblock-error">
          {error}
        </Notice>
      ) : null}
    </Sheet>
  );
}

function PreferencesCard() {
  const { userDoc, updatePreferences } = useAuth();
  const { genres, languages } = useReferenceData();
  const { toast } = useFeedback();
  const { openDiscover } = useTabNavigation();
  const [favorites, setFavorites] = useState<number[]>(userDoc?.preferences.favoriteGenres ?? []);
  const [language, setLanguage] = useState<string | null>(userDoc?.preferences.preferredLanguage ?? null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setFavorites(userDoc?.preferences.favoriteGenres ?? []);
    setLanguage(userDoc?.preferences.preferredLanguage ?? null);
  }, [userDoc]);
  if (!userDoc) return null;
  const dirty =
    JSON.stringify([...favorites].sort()) !== JSON.stringify([...userDoc.preferences.favoriteGenres].sort()) ||
    language !== userDoc.preferences.preferredLanguage;

  return (
    <Card testID="preferences">
      <AppText variant="title" accessibilityRole="header">
        Movie preferences
      </AppText>
      <AppText variant="muted" style={{ marginBottom: spacing.sm }}>
        Pick favorite genres (up to {LIMITS.favoriteGenres}) for quick “For you” browsing.
      </AppText>
      <ChipRow>
        {genres.map((g) => (
          <Chip
            key={g.id}
            label={g.name}
            selected={favorites.includes(g.id)}
            onPress={() =>
              setFavorites((f) => (f.includes(g.id) ? f.filter((x) => x !== g.id) : f.length >= LIMITS.favoriteGenres ? f : [...f, g.id]))
            }
            testID={`fav-genre-${g.id}`}
          />
        ))}
      </ChipRow>
      <AppText variant="label" style={{ marginTop: spacing.md, marginBottom: spacing.sm }}>
        Preferred original language
      </AppText>
      <ChipRow>
        <Chip label="Any" selected={language === null} onPress={() => setLanguage(null)} />
        {languages.slice(0, 10).map((l) => (
          <Chip key={l.code} label={l.name} selected={language === l.code} onPress={() => setLanguage(l.code)} />
        ))}
      </ChipRow>
      <View style={[styles.buttons, { marginTop: spacing.md }]}>
        <Button
          title="Save preferences"
          disabled={!dirty}
          loading={saving}
          testID="save-preferences"
          onPress={async () => {
            setSaving(true);
            try {
              await updatePreferences({ favoriteGenres: favorites, preferredLanguage: language });
              toast("Preferences saved");
            } catch (e) {
              toast(friendlyError(e), { type: "error" });
            } finally {
              setSaving(false);
            }
          }}
        />
        {userDoc.preferences.favoriteGenres.length ? (
          <Button
            title="Browse my genres"
            icon="explore"
            variant="ghost"
            onPress={() =>
              openDiscover({
                genres: userDoc.preferences.favoriteGenres.join(","),
                ...(userDoc.preferences.preferredLanguage ? { language: userDoc.preferences.preferredLanguage } : {}),
              })
            }
            testID="browse-my-genres"
          />
        ) : null}
      </View>
    </Card>
  );
}

/** One line of the activity log, with the movie and the list (while it exists) as links. */
function ActivityText({ activity: a }: { activity: Activity }) {
  const router = useRouter();
  const library = useLibrary();
  const movieId = a.movieId;
  const movie = movieId ? (
    <TextLink href={`/movie/${movieId}`} onPress={() => router.push({ pathname: "/movie/[id]", params: { id: String(movieId) } })}>
      {a.title ?? "a movie"}
    </TextLink>
  ) : (
    (a.title ?? "a movie")
  );
  const listId = a.listId;
  const listLink = (fallback: string) =>
    listId && library.lists.some((l) => l.id === listId) ? (
      <TextLink href={`/list/${encodeURIComponent(listId)}`} onPress={() => router.push({ pathname: "/list/[id]", params: { id: listId } })}>
        {a.listName ?? fallback}
      </TextLink>
    ) : (
      (a.listName ?? fallback)
    );
  switch (a.type) {
    case "added":
      return <>Added {movie} to {listLink("a list")}</>;
    case "removed":
      return <>Removed {movie} from {listLink("a list")}</>;
    case "rated":
      return <>Rated {movie} {starText(a.rating)}</>;
    case "unrated":
      return <>Cleared your rating for {movie}</>;
    case "watched":
      return <>Watched {movie}</>;
    case "unwatched":
      return <>Marked {movie} as not watched</>;
    case "liked":
      return <>Liked {movie}</>;
    case "unliked":
      return <>Stopped liking {movie}</>;
    case "logged":
      return (
        <>
          Logged {movie}
          {a.rating ? ` ${starText(a.rating)}` : ""}
        </>
      );
    case "imported":
      return <>Imported {a.count === 1 ? "1 film" : `${a.count ?? 0} films`}{a.title ? ` from ${a.title}` : ""}</>;
    case "list_created":
      return <>Created the list {listLink("")}</>;
    case "list_updated":
      return <>Updated the list {listLink("")}</>;
    case "list_deleted":
      return <>Deleted the list {a.listName ?? ""}</>;
    case "friend_added":
      return <>Made a new friend</>;
  }
}

/** Your diary at a glance: counts, how you rate, the latest logs. */
function DiaryCard() {
  const { user } = useAuth();
  const library = useLibrary();
  const router = useRouter();
  const [recent, setRecent] = useState<DiaryEntry[] | null>(null);
  const [counts, setCounts] = useState<{ total: number; year: number } | null>(null);
  const uid = user?.uid ?? null;
  const blocked = library.feedStatus === "blocked";
  useEffect(() => {
    if (!uid || blocked) return;
    const { db } = getFirebase();
    return subscribeRecentLogs(db, uid, 4, setRecent, () => setRecent([]));
  }, [uid, blocked]);
  // Counted again whenever the latest logs change.
  const latest = recent?.map((e) => e.id).join(",");
  useEffect(() => {
    if (!uid || blocked || latest === undefined) return;
    const { db } = getFirebase();
    let cancelled = false;
    Promise.all([countDiary(db, uid, { asFriend: false }), countDiary(db, uid, { asFriend: false, from: `${todayIso().slice(0, 4)}-01-01` })])
      .then(([total, year]) => !cancelled && setCounts({ total, year }))
      .catch(() => !cancelled && setCounts(null));
    return () => {
      cancelled = true;
    };
  }, [uid, blocked, latest]);
  if (!uid) return null;
  const openDiary = () => router.push({ pathname: "/diary/[uid]", params: { uid } });
  return (
    <Card testID="diary-card">
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: spacing.sm, flexWrap: "wrap" }}>
        <AppText variant="title" accessibilityRole="header" style={{ flex: 1 }}>
          Diary
        </AppText>
        {counts ? (
          <AppText variant="caption" testID="diary-card-counts">
            {counts.total === 1 ? "1 log" : `${counts.total.toLocaleString()} logs`} · {counts.year.toLocaleString()} in {todayIso().slice(0, 4)}
          </AppText>
        ) : null}
      </View>
      {blocked ? (
        <AppText variant="muted" style={{ marginTop: spacing.sm }}>
          The diary isn’t available yet. Please check back later.
        </AppText>
      ) : (
        <>
          <View style={{ marginTop: spacing.md }}>
            <RatingSpread ratings={library.library.map((e) => e.rating)} label="Your ratings" />
          </View>
          <View style={{ marginTop: spacing.md }}>
            {recent === null ? <AppText variant="muted">Loading…</AppText> : null}
            {recent?.length === 0 ? (
              <AppText variant="muted">Log films from their pages: the day you watched, your rating, a heart and a review.</AppText>
            ) : null}
            {recent?.map((entry) => (
              <DiaryRow key={entry.id} entry={entry} />
            ))}
          </View>
        </>
      )}
      <View style={styles.buttons}>
        {!blocked ? <Button title="Open diary" icon="menu-book" variant="secondary" onPress={openDiary} testID="open-diary" /> : null}
        <Button title="Import from Letterboxd or IMDb" icon="file-upload" variant="outline" onPress={() => router.push("/import")} testID="open-import" />
      </View>
    </Card>
  );
}

function ActivityCard() {
  const { user } = useAuth();
  const [items, setItems] = useState<Activity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!user) return;
    const q = query(refs.activity(getFirebase().db, user.uid), orderBy("createdAt", "desc"), limit(15));
    return onSnapshot(
      q,
      (snap) => setItems(snap.docs.map(toActivity).filter((a): a is Activity => a !== null)),
      (e) => setError(friendlyError(e, "Couldn't load your activity.")),
    );
  }, [user]);
  return (
    <Card testID="activity">
      <AppText variant="title" accessibilityRole="header">
        Recent activity
      </AppText>
      <AppText variant="caption" style={{ marginBottom: spacing.sm }}>
        Only you can see this.
      </AppText>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {items === null && !error ? <AppText variant="muted">Loading…</AppText> : null}
      {items?.length === 0 ? <AppText variant="muted">Nothing yet — start by saving a movie.</AppText> : null}
      {items?.map((a) => (
        <View key={a.id} style={styles.activityRow}>
          <AppText style={{ flex: 1 }}>
            <ActivityText activity={a} />
          </AppText>
          <AppText variant="caption">{a.createdAt ? a.createdAt.toDate().toLocaleDateString() : "just now"}</AppText>
        </View>
      ))}
    </Card>
  );
}

function ThemeCard() {
  const { mode, setMode } = useTheme();
  return (
    <Card>
      <AppText variant="title" accessibilityRole="header" style={{ marginBottom: spacing.sm }}>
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
    </Card>
  );
}

/** Who made eyelevel, and why; how to get in touch, and the community rules. */
function AboutCard() {
  const router = useRouter();
  const { colors } = useTheme();
  // Not in the iPhone app: Apple requires tips there to go through its own in-app purchase.
  const tips = Boolean(TIP_URL) && Platform.OS !== "ios";
  return (
    <Card testID="about-card">
      <AppText variant="title" accessibilityRole="header" style={{ marginBottom: spacing.sm }}>
        About the developer
      </AppText>
      <View style={{ gap: spacing.sm }}>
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
        <AppText>
          The{" "}
          <TextLink href="/rules" onPress={() => router.push("/rules")} testID="about-rules" style={{ color: colors.primary }}>
            Community rules
          </TextLink>{" "}
          say what isn&apos;t allowed and how to report it.
        </AppText>
      </View>
      <View style={[styles.buttons, { marginTop: spacing.md }]}>
        {tips ? <ExternalLinkButton url={TIP_URL} title="Buy me a coffee" icon="local-cafe" size="sm" testID="about-coffee" /> : null}
        <ExternalLinkButton url={DEVELOPER_LINKS.website} title="Website" icon="language" variant="outline" size="sm" testID="about-website" />
        <ExternalLinkButton url={DEVELOPER_LINKS.linkedin} title="LinkedIn" icon="work-outline" variant="outline" size="sm" testID="about-linkedin" />
        <ExternalLinkButton url={DEVELOPER_LINKS.github} title="GitHub" icon="code" variant="outline" size="sm" testID="about-github" />
      </View>
      {offersUpdates ? <AppVersionRow /> : null}
    </Card>
  );
}

/** Where the film data comes from, credited as TMDB's terms ask (in an About or Credits section). */
function CreditsCard() {
  return (
    <Card testID="credits-card">
      <AppText variant="title" accessibilityRole="header" style={{ marginBottom: spacing.sm }}>
        Credits
      </AppText>
      <View style={{ gap: spacing.sm }}>
        <TmdbLogoLink />
        <AppText variant="caption">
          Film details and posters come from TMDB, and where-to-watch information from JustWatch through TMDB. {TMDB_NOTICE}
        </AppText>
      </View>
    </Card>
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
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm, marginTop: spacing.md }}>
      <AppText variant="caption" testID="app-version">
        eyelevel {appVersion() ?? ""}
      </AppText>
      <Button title="Check for updates" variant="ghost" size="sm" loading={checking} onPress={check} testID="check-updates" />
    </View>
  );
}

// Sheets mount their form only while open so state is initialized
// synchronously on every open (no reset effect racing user input).
function EditProfileSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { profile } = useAuth();
  return visible && profile ? <EditProfileForm onClose={onClose} /> : null;
}

function EditProfileForm({ onClose }: { onClose: () => void }) {
  const { profile, updateProfile, user } = useAuth();
  const { toast } = useFeedback();
  const { colors } = useTheme();
  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  const [username, setUsername] = useState(profile?.username ?? "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [color, setColor] = useState(profile?.avatarColor ?? AVATAR_COLORS[0]);
  const [errors, setErrors] = useState<{ displayName?: string | null; username?: string | null; bio?: string | null; form?: string | null }>({});
  const [availability, setAvailability] = useState<"idle" | "checking" | "available" | "taken" | "refused">("idle");
  const [saving, setSaving] = useState(false);
  const debouncedUsername = useDebouncedValue(username.trim(), 400);

  useEffect(() => {
    if (!profile || debouncedUsername.toLowerCase() === profile.usernameLower || validateUsername(debouncedUsername)) {
      setAvailability("idle");
      return;
    }
    let cancelled = false;
    setAvailability("checking");
    // The word filter's answer too: a name it refuses is never "available".
    Promise.all([isUsernameAvailable(getFirebase().db, debouncedUsername, user?.uid), isAllowed(debouncedUsername, "name")])
      .then(([free, allowed]) => !cancelled && setAvailability(!allowed ? "refused" : free ? "available" : "taken"))
      .catch(() => !cancelled && setAvailability("idle"));
    return () => {
      cancelled = true;
    };
  }, [debouncedUsername, profile, user]);

  const submit = async () => {
    const next = { displayName: validateDisplayName(displayName), username: validateUsername(username) };
    setErrors(next);
    if (next.displayName || next.username) return;
    setSaving(true);
    try {
      await updateProfile({ displayName, username, bio, avatarColor: color });
      toast("Profile updated");
      onClose();
    } catch (e) {
      if (e instanceof UsernameTakenError) setErrors({ username: e.message });
      else if (e instanceof ProfileModerationError) setErrors(Object.fromEntries(e.fields.map((field) => [field, e.message])));
      else setErrors({ form: e instanceof Error && !("code" in e) ? e.message : friendlyError(e) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title="Edit profile"
      testID="edit-profile-sheet"
      footer={
        <>
          <Button title="Cancel" variant="outline" onPress={onClose} />
          <Button title="Save" onPress={submit} loading={saving} testID="save-profile" />
        </>
      }
    >
      <TextField label="Display name" value={displayName} onChangeText={setDisplayName} maxLength={LIMITS.displayName} error={errors.displayName} testID="profile-display-name" />
      <TextField
        label="Username"
        value={username}
        onChangeText={(t) => setUsername(t.replace(/\s/g, ""))}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={LIMITS.username.max}
        error={errors.username ?? (availability === "taken" ? `@${username.trim()} is already taken.` : availability === "refused" ? MODERATION_MESSAGE : null)}
        helper={availability === "checking" ? "Checking availability…" : availability === "available" ? `@${username.trim()} is available` : "Letters, numbers and underscores."}
        testID="profile-username-input"
      />
      <TextField label="Bio" value={bio} onChangeText={setBio} multiline maxLength={LIMITS.bio} error={errors.bio} helper={`${bio.length}/${LIMITS.bio}`} testID="profile-bio" />
      <AppText variant="label">Avatar color</AppText>
      <View style={styles.colors}>
        {AVATAR_COLORS.map((c) => (
          <Pressable
            key={c}
            accessibilityRole="radio"
            aria-checked={c === color}
            accessibilityLabel={`Color ${c}`}
            onPress={() => setColor(c)}
            style={[styles.swatch, { backgroundColor: c, borderColor: c === color ? colors.textStrong : "transparent" }]}
          />
        ))}
      </View>
      {errors.form ? <Notice tone="danger">{errors.form}</Notice> : null}
    </Sheet>
  );
}

function ChangePasswordSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return visible ? <ChangePasswordForm onClose={onClose} /> : null;
}

function ChangePasswordForm({ onClose }: { onClose: () => void }) {
  const { changePassword } = useAuth();
  const { toast } = useFeedback();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ current?: string | null; next?: string | null; confirm?: string | null; form?: string | null }>({});
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    const e = {
      current: current ? null : "Enter your current password.",
      next: validatePassword(next),
      confirm: next === confirm ? null : "Passwords don't match.",
    };
    setErrors(e);
    if (e.current || e.next || e.confirm) return;
    setSaving(true);
    try {
      await changePassword(current, next);
      toast("Password changed");
      onClose();
    } catch (err) {
      setErrors({ form: friendlyError(err) });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Sheet
      visible
      onClose={onClose}
      title="Change password"
      footer={
        <>
          <Button title="Cancel" variant="outline" onPress={onClose} />
          <Button title="Change password" onPress={submit} loading={saving} testID="submit-password-change" />
        </>
      }
    >
      <TextField label="Current password" value={current} onChangeText={setCurrent} password autoComplete="current-password" error={errors.current} testID="current-password" />
      <TextField label="New password" value={next} onChangeText={setNext} password autoComplete="new-password" error={errors.next} helper="At least 8 characters with a letter and a number." testID="new-password" />
      <TextField label="Confirm new password" value={confirm} onChangeText={setConfirm} password autoComplete="new-password" error={errors.confirm} testID="confirm-new-password" />
      {errors.form ? <Notice tone="danger">{errors.form}</Notice> : null}
    </Sheet>
  );
}

/** "a", "a or b", "a, b or c". */
function listOf(items: string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

interface DeleteAccountProps {
  usesPassword: boolean;
  /** For accounts without a password: the provider that confirms the deletion in a popup. */
  confirmWith: string | null;
  onClose: () => void;
}

function DeleteAccountSheet({ visible, ...props }: DeleteAccountProps & { visible: boolean }) {
  return visible ? <DeleteAccountForm {...props} /> : null;
}

function DeleteAccountForm({ usesPassword, confirmWith, onClose }: DeleteAccountProps) {
  const { deleteAccount } = useAuth();
  const { toast } = useFeedback();
  const { showTab } = useTabNavigation();
  const [password, setPassword] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet
      visible
      onClose={onClose}
      title="Delete account"
      testID="delete-account-sheet"
      footer={
        <>
          <Button title="Cancel" variant="outline" onPress={onClose} />
          <Button
            title="Delete forever"
            variant="danger"
            loading={busy}
            disabled={confirmText.trim().toUpperCase() !== "DELETE" || (usesPassword && !password)}
            testID="confirm-delete-account"
            onPress={async () => {
              setBusy(true);
              setError(null);
              try {
                await deleteAccount(usesPassword ? password : null);
                onClose();
                toast("Your account was deleted");
                showTab("/");
              } catch (e) {
                setError(friendlyError(e));
              } finally {
                setBusy(false);
              }
            }}
          />
        </>
      }
    >
      <Notice tone="danger">This permanently deletes your profile, watchlists, ratings, friendships and activity. It can&apos;t be undone.</Notice>
      {usesPassword ? <TextField label="Password" value={password} onChangeText={setPassword} password testID="delete-password" /> : null}
      {confirmWith ? <AppText variant="muted">You’ll confirm with {confirmWith} in a pop-up window.</AppText> : null}
      <TextField label='Type "DELETE" to confirm' value={confirmText} onChangeText={setConfirmText} autoCapitalize="characters" testID="delete-confirm-text" />
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  identity: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
  stats: { flexDirection: "row", justifyContent: "space-around", marginTop: spacing.lg },
  stat: { alignItems: "center", paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.sm },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.lg },
  activityRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
  colors: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  swatch: { width: 34, height: 34, borderRadius: radius.pill, borderWidth: 3 },
});
