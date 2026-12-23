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
import { RowCard, Row, ScrollScreen, SectionHeader } from "@/src/components/ui/Layout";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { Menu, menuTriggerProps } from "@/src/components/ui/Menu";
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
import { spacing } from "@/src/theme/colors";

export default function UserScreen() {
  return (
    <ScrollScreen narrow>
      <RequireAccount icon="person" title="Sign in to view profiles" message="Profiles are for signed-in members.">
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
  const [moreOpen, setMoreOpen] = useState(false);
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
  // Blocking turns the menu's Block into Unblock as soon as the block is written.
  const block = () => blockPerson(profile.uid, profile.displayName);
  // Unblocking needs no confirmation, and doesn't make them friends again.
  const unblock = async () => {
    try {
      await social.unblock(profile.uid);
      toast(`Unblocked ${profile.displayName}`);
    } catch (e) {
      toast(friendlyError(e, `We couldn't unblock ${profile.displayName}. Please try again.`), { type: "error" });
    }
  };

  return (
    <View style={{ gap: spacing.lg }} testID="user-profile">
      <Stack.Screen options={{ title: profile.displayName }} />
      <View style={{ gap: spacing.md }}>
        <View style={styles.identity}>
          <Avatar name={profile.displayName} color={profile.avatarColor} size={64} />
          <View style={{ flex: 1 }}>
            <AppText variant="title" accessibilityRole="header">
              {profile.displayName}
            </AppText>
            <AppText variant="muted">@{profile.username}</AppText>
          </View>
        </View>
        {profile.bio ? <AppText>{profile.bio}</AppText> : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm }}>
          {/* Nobody can send a request while either has blocked the other: unblock first. */}
          {blocked ? null : <RelationshipActions uid={profile.uid} name={profile.displayName} />}
          {relation === "friend" ? (
            <Button title="Watch together" icon="join-inner" variant="main" onPress={() => showTab("/together", { with: profile.uid })} testID="together-with-user" />
          ) : null}
          <Button title="More" variant="quiet" onPress={() => setMoreOpen(true)} testID="user-more" {...menuTriggerProps(moreOpen)} />
        </View>
      </View>
      <Menu
        visible={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="More"
        items={[
          { key: "report-person", label: "Report", icon: "outlined-flag", onPress: () => setReporting(true), testID: "user-report" },
          blocked
            ? { key: "unblock-person", label: "Unblock", onPress: unblock, testID: "user-unblock" }
            : { key: "block-person", label: "Block", icon: "person-off", tone: "danger", onPress: block, testID: "user-block" },
        ]}
      />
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
                <View testID="taste-match" style={[styles.taste, pressed && { opacity: 0.85 }]}>
                  <View style={styles.matchHead}>
                    <AppText variant="subtitle" color={hovered ? colors.primary : undefined} style={{ flex: 1 }}>
                      You and {profile.displayName}
                    </AppText>
                    <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} />
                  </View>
                  <View style={styles.statsRow}>
                    <Stat value={`${comparison.matchScore}%`} label="match" />
                    <Stat value={String(comparison.everyone.length)} label="both want to watch" />
                    <Stat value={String(sharedMovies)} label="movies shared" />
                  </View>
                </View>
              )}
            </LinkPressable>
          ) : null}
          <FriendDiary uid={profile.uid} name={profile.displayName} />
          <View style={{ gap: spacing.sm }} testID="shared-lists">
            <SectionHeader title="Shared lists" subtitle={lists.length ? undefined : "Nothing shared yet."} />
            {lists.length === 0 ? (
              <EmptyState icon="visibility-off" title="No shared lists" message={`${profile.displayName} hasn't shared any lists with friends yet.`} />
            ) : (
              <RowCard>
                {lists.map(([listId, list]) => (
                  <Row
                    key={listId}
                    href={`/shared/${encodeURIComponent(profile.uid)}/${encodeURIComponent(listId)}`}
                    onPress={() => router.push({ pathname: "/shared/[uid]/[listId]", params: { uid: profile.uid, listId } })}
                    left={<MaterialIcons name="movie" size={24} color={colors.primary} />}
                    title={list.n}
                    subtitle={`${list.c} movie${list.c === 1 ? "" : "s"}${list.d ? ` · ${list.d}` : ""}`}
                    chevron
                    testID={`shared-list-${list.n}`}
                  />
                ))}
              </RowCard>
            )}
          </View>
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
    <View style={{ gap: spacing.sm }} testID="friend-diary">
      <SectionHeader
        title="Diary"
        action={
          recent?.length ? <Button title={more ? "See all" : "Open"} variant="quiet" onPress={() => router.push({ pathname: "/diary/[uid]", params: { uid } })} testID="friend-diary-open" /> : null
        }
      />
      <RatingSpread ratings={ratings} label={`${name}’s ratings`} />
      <View>
        {recent === null ? <AppText variant="muted">Loading…</AppText> : null}
        {recent?.map((entry) => (
          <DiaryRow key={entry.id} entry={entry} />
        ))}
      </View>
    </View>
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
  taste: { gap: spacing.sm },
});
