import MaterialIcons from "@/src/components/ui/icons";
import { Redirect, Stack, useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { RequireAccount } from "@/src/components/AppChrome";
import { DiaryRow } from "@/src/components/diary/EntryViews";
import { RatingSpread } from "@/src/components/diary/RatingSpread";
import { personTarget, ReportSheet } from "@/src/components/safety/ReportSheet";
import { useBlockPerson } from "@/src/components/safety/useBlockPerson";
import { RelationshipActions } from "@/src/components/social/UserRow";
import { AppText } from "@/src/components/ui/AppText";
import { Avatar } from "@/src/components/ui/Avatar";
import { Button } from "@/src/components/ui/Button";
import { Card, ScrollScreen, SectionHeader } from "@/src/components/ui/Layout";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { EmptyState, ErrorState, LoadingState } from "@/src/components/ui/States";
import { fetchDiaryPage } from "@/src/data/diary";
import { getProfileCached } from "@/src/data/profile";
import type { DiaryEntry, Profile } from "@/src/data/types";
import { useAuth } from "@/src/context/AuthContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useSocial } from "@/src/context/SocialContext";
import { useTheme } from "@/src/context/ThemeContext";
import { participantFromLibrary, participantFromSharedIndex, compareParticipants } from "@/src/lib/compare";
import { friendlyError } from "@/src/lib/errors";
import { loadFirebase } from "@/src/lib/firebase";
import { useTabNavigation } from "@/src/lib/navigation";
import { radius, spacing } from "@/src/theme/colors";

export default function UserScreen() {
  return (
    <ScrollScreen narrow>
      <RequireAccount icon="person" title="Sign in to view profiles" message="Profiles and shared watchlists are only visible to signed-in members.">
        <UserContent />
      </RequireAccount>
    </ScrollScreen>
  );
}

function UserContent() {
  const { uid } = useLocalSearchParams<{ uid: string }>();
  const { user, profile: myProfile } = useAuth();
  const social = useSocial();
  const library = useLibrary();
  const router = useRouter();
  const { showTab } = useTabNavigation();
  const { colors } = useTheme();
  const { toast } = useFeedback();
  const blockPerson = useBlockPerson();
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const friend = uid ? social.friend(uid) : undefined;
  const relation = uid ? social.relationship(uid) : "none";
  const blocked = uid ? social.isBlocked(uid) : false;

  useEffect(() => {
    if (!uid || uid === user?.uid) return;
    let cancelled = false;
    setError(null);
    loadFirebase()
      .then(({ db }) => getProfileCached(db, uid))
      .then((p) => !cancelled && setProfile(p))
      .catch((e) => !cancelled && setError(friendlyError(e, "We couldn't load this profile.")));
    return () => {
      cancelled = true;
    };
  }, [uid, user]);

  const comparison = useMemo(() => {
    if (!friend?.index || !user) return null;
    return compareParticipants([
      participantFromLibrary(user.uid, myProfile?.displayName ?? "You", library.library, library.lists),
      participantFromSharedIndex(friend.uid, friend.profile?.displayName ?? "Friend", friend.index),
    ]);
  }, [friend, user, myProfile, library.library, library.lists]);

  if (uid && uid === user?.uid) return <Redirect href="/profile" />;
  if (error) return <ErrorState message={error} />;
  if (profile === undefined) return <LoadingState label="Loading profile…" />;
  if (profile === null) {
    return <EmptyState icon="person-off" title="Profile not found" message="This account may have been deleted." actionLabel="Back to friends" onAction={() => router.dismissTo("/friends")} />;
  }

  const lists = Object.entries(friend?.index?.lists ?? {}).sort(([, a], [, b]) => b.u - a.u);
  const sharedMovies = Object.keys(friend?.index?.movies ?? {}).length;
  // The button turns into Unblock as soon as the block is written, and stays busy until blocking is done.
  const block = async () => {
    setBusy(true);
    try {
      await blockPerson(profile.uid, profile.displayName);
    } finally {
      setBusy(false);
    }
  };
  // Unblocking needs no confirmation, and doesn't make them friends again.
  const unblock = async () => {
    setBusy(true);
    try {
      await social.unblock(profile.uid);
      toast(`Unblocked ${profile.displayName}`);
    } catch (e) {
      toast(friendlyError(e, `We couldn't unblock ${profile.displayName}. Please try again.`), { type: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: spacing.lg }} testID="user-profile">
      <Stack.Screen options={{ title: profile.displayName }} />
      <Card>
        <View style={styles.identity}>
          <Avatar name={profile.displayName} color={profile.avatarColor} size={64} />
          <View style={{ flex: 1 }}>
            <AppText variant="title">{profile.displayName}</AppText>
            <AppText variant="muted">@{profile.username}</AppText>
          </View>
        </View>
        {profile.bio ? <AppText style={{ marginTop: spacing.md }}>{profile.bio}</AppText> : null}
        <View style={{ marginTop: spacing.lg, flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
          {/* Nobody can send a request while either has blocked the other: unblock first. */}
          {blocked ? null : <RelationshipActions uid={profile.uid} name={profile.displayName} />}
          {relation === "friend" ? (
            <Button title="Watch together" icon="join-inner" variant="secondary" onPress={() => showTab("/together", { with: profile.uid })} testID="together-with-user" />
          ) : null}
          <Button title="Report" icon="outlined-flag" variant="outline" onPress={() => setReporting(true)} testID="user-report" />
          {blocked ? (
            <Button title="Unblock" variant="outline" loading={busy} onPress={unblock} testID="user-unblock" />
          ) : (
            <Button title="Block" icon="person-off" variant="outline" loading={busy} onPress={block} testID="user-block" />
          )}
        </View>
      </Card>
      <ReportSheet target={reporting ? personTarget(profile) : null} onClose={() => setReporting(false)} />

      {relation !== "friend" ? (
        <EmptyState
          icon="lock"
          title={`${profile.displayName}'s lists are private`}
          message={relation === "outgoing" ? "Your friend request is pending." : "Become friends to see the watchlists they share and find films you both want to watch."}
          testID="not-friends-notice"
        />
      ) : !friend?.indexLoaded ? (
        <LoadingState label="Loading shared lists…" />
      ) : (
        <>
          {comparison ? (
            <LinkPressable
              href={`/together?with=${encodeURIComponent(profile.uid)}`}
              onPress={() => showTab("/together", { with: profile.uid })}
              accessibilityLabel={`You and ${profile.displayName}: ${comparison.matchScore}% match. Find films to watch together`}
              testID="taste-match-link"
            >
              {({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => (
                <Card testID="taste-match" style={[hovered && { borderColor: colors.primary }, pressed && { opacity: 0.85 }]}>
                  <View style={styles.matchHead}>
                    <AppText variant="subtitle" style={{ flex: 1 }}>
                      You and {profile.displayName}
                    </AppText>
                    <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} />
                  </View>
                  <View style={styles.statsRow}>
                    <Stat value={`${comparison.matchScore}%`} label="match" />
                    <Stat value={String(comparison.everyone.length)} label="both want to watch" />
                    <Stat value={String(sharedMovies)} label="movies shared" />
                  </View>
                </Card>
              )}
            </LinkPressable>
          ) : null}
          <FriendDiary uid={profile.uid} name={profile.displayName} />
          <SectionHeader title="Shared lists" subtitle={lists.length ? undefined : "Nothing shared yet."} />
          {lists.length === 0 ? (
            <EmptyState icon="visibility-off" title="No shared lists" message={`${profile.displayName} hasn't shared any lists with friends yet.`} />
          ) : (
            lists.map(([listId, list]) => (
              <LinkPressable
                key={listId}
                href={`/shared/${encodeURIComponent(profile.uid)}/${encodeURIComponent(listId)}`}
                onPress={() => router.push({ pathname: "/shared/[uid]/[listId]", params: { uid: profile.uid, listId } })}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                  styles.listRow,
                  { backgroundColor: colors.surface, borderColor: hovered ? colors.primary : colors.border },
                ]}
                testID={`shared-list-${list.n}`}
              >
                <MaterialIcons name="movie" size={24} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <AppText variant="heading">{list.n}</AppText>
                  <AppText variant="caption">
                    {list.c} movie{list.c === 1 ? "" : "s"}
                    {list.d ? ` · ${list.d}` : ""}
                  </AppText>
                </View>
                <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} />
              </LinkPressable>
            ))
          )}
        </>
      )}
    </View>
  );
}

/** A friend's latest logs and how they rate, with a link to their whole diary. */
function FriendDiary({ uid, name }: { uid: string; name: string }) {
  const social = useSocial();
  const library = useLibrary();
  const router = useRouter();
  const [recent, setRecent] = useState<DiaryEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const blocked = library.feedStatus === "blocked";
  useEffect(() => {
    if (blocked) return;
    let cancelled = false;
    loadFirebase()
      .then(({ db }) => fetchDiaryPage(db, uid, { asFriend: true, pageSize: 5 }))
      .then((page) => {
        if (cancelled) return;
        setRecent(page.entries);
        setMore(page.more);
      })
      .catch(() => !cancelled && setRecent([]));
    return () => {
      cancelled = true;
    };
  }, [uid, blocked]);
  const ratings = useMemo(
    () => Object.values(social.friend(uid)?.index?.movies ?? {}).map((m) => (typeof m.r === "number" ? m.r : null)),
    [social, uid],
  );
  if (blocked || (recent !== null && !recent.length && !ratings.some((r) => r !== null))) return null;
  return (
    <Card testID="friend-diary">
      <View style={styles.matchHead}>
        <AppText variant="title" accessibilityRole="header" style={{ flex: 1 }}>
          Diary
        </AppText>
        {recent?.length ? (
          <Button title={more ? "See all" : "Open"} size="sm" variant="ghost" onPress={() => router.push({ pathname: "/diary/[uid]", params: { uid } })} testID="friend-diary-open" />
        ) : null}
      </View>
      <View style={{ marginTop: spacing.sm }}>
        <RatingSpread ratings={ratings} label={`${name}’s ratings`} />
      </View>
      <View style={{ marginTop: spacing.md }}>
        {recent === null ? <AppText variant="muted">Loading…</AppText> : null}
        {recent?.map((entry) => (
          <DiaryRow key={entry.id} entry={entry} />
        ))}
      </View>
    </Card>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ alignItems: "center", flex: 1 }}>
      <AppText variant="title">{value}</AppText>
      <AppText variant="caption" center>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  identity: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
  matchHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  statsRow: { flexDirection: "row", marginTop: spacing.md, gap: spacing.sm },
  listRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
});
