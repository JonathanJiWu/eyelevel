import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { RequireAccount } from "@/src/components/AppChrome";
import { FriendFeed } from "@/src/components/diary/FriendFeed";
import { Incoming } from "@/src/components/diary/Incoming";
import { FindFriends } from "@/src/components/social/FindFriends";
import { InPerson } from "@/src/components/social/InPerson";
import { UserRow } from "@/src/components/social/UserRow";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Segmented } from "@/src/components/ui/Chip";
import { Card, ScrollScreen, SectionHeader } from "@/src/components/ui/Layout";
import { EmptyState, LoadingState, Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { searchProfiles } from "@/src/data/profile";
import type { Profile } from "@/src/data/types";
import { useAuth } from "@/src/context/AuthContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useSocial } from "@/src/context/SocialContext";
import { withoutBlocked } from "@/src/lib/blocking";
import { useTheme } from "@/src/context/ThemeContext";
import { useDebouncedValue } from "@/src/hooks/useDebouncedValue";
import { participantFromLibrary, participantFromSharedIndex, sharedSavedCount } from "@/src/lib/compare";
import { friendlyError } from "@/src/lib/errors";
import { loadFirebase } from "@/src/lib/firebase";
import { MAX_GROUP } from "@/src/lib/together";
import { spacing } from "@/src/theme/colors";

export default function FriendsScreen() {
  return (
    <ScrollScreen testID="friends-screen">
      <RequireAccount icon="group" title="Watch with friends" message="Sign in to add friends, see what they want to watch and find the films you all want.">
        <FriendsContent />
      </RequireAccount>
    </ScrollScreen>
  );
}

type FriendsView = "activity" | "incoming" | "people";
const VIEWS: FriendsView[] = ["activity", "incoming", "people"];

/**
 * Activity (what friends have been watching), likes and comments on your
 * logs, and the people: friends, requests and finding more.
 */
function FriendsContent() {
  const social = useSocial();
  const router = useRouter();
  const params = useLocalSearchParams<{ view?: string }>();
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const chosen = VIEWS.find((v) => v === params.view);
  // Activity first once there are friends (and no requests waiting). Decided
  // once per visit, so accepting a request doesn't swap the view away.
  const [initial, setInitial] = useState<{ uid: string; view: FriendsView } | null>(null);
  if (social.ready && initial?.uid !== uid) setInitial({ uid, view: social.friends.length && !social.incoming.length ? "activity" : "people" });
  const view: FriendsView = chosen ?? (initial?.uid === uid ? initial.view : "people");
  const setView = (next: FriendsView) => router.setParams({ view: next });

  if (!social.ready) return social.error ? <Notice tone="danger">{social.error}</Notice> : <LoadingState label="Loading friends…" />;
  return (
    <View style={{ gap: spacing.lg }}>
      <Segmented
        value={view}
        onChange={setView}
        testID="friends-views"
        options={[
          { value: "activity", label: "Activity" },
          { value: "incoming", label: "Likes & comments" },
          { value: "people", label: social.incoming.length ? `Friends · ${social.incoming.length} new` : "Friends" },
        ]}
      />
      {view === "activity" ? <FriendFeed onFindFriends={() => setView("people")} /> : view === "incoming" ? <Incoming /> : <People />}
    </View>
  );
}

function People() {
  const social = useSocial();
  const library = useLibrary();
  const { user, profile } = useAuth();
  const router = useRouter();

  const me = useMemo(
    () => participantFromLibrary(user?.uid ?? "", profile?.displayName ?? "You", library.library, library.lists),
    [user, profile, library.library, library.lists],
  );
  const overlap = (uid: string) => {
    const f = social.friend(uid);
    if (!f?.index) return null;
    return sharedSavedCount(me, participantFromSharedIndex(uid, "", f.index));
  };

  return (
    <View style={{ gap: spacing.xl }}>
      <FindPeople />
      <InPerson />
      <FindFriends />

      {social.incoming.length ? (
        <View style={{ gap: spacing.sm }} testID="incoming-requests">
          <SectionHeader title="Friend requests" subtitle={`${social.incoming.length} waiting for you`} />
          {social.incoming.map((r) => (r.profile ? <UserRow key={r.uid} profile={r.profile} subtitle="wants to be friends" /> : null))}
        </View>
      ) : null}

      <View style={{ gap: spacing.sm }} testID="friends-list">
        <SectionHeader
          title="Friends"
          subtitle={social.friends.length ? `${social.friends.length} friend${social.friends.length === 1 ? "" : "s"}` : undefined}
          action={
            social.friends.length > 1 ? (
              <Button
                title="Watch with everyone"
                icon="join-inner"
                variant="secondary"
                onPress={() => router.navigate({ pathname: "/together", params: { with: social.friends.slice(0, MAX_GROUP).map((f) => f.uid).join(",") } })}
                testID="open-together"
              />
            ) : null
          }
        />
        {social.friends.length === 0 ? (
          <EmptyState
            icon="person-add"
            title="No friends yet"
            message="Search for people above by username or name, look for friends you know, or invite them with a link. Then find the films you both want to watch."
          />
        ) : (
          social.friends.map((f) => {
            const shared = overlap(f.uid);
            return f.profile ? (
              <UserRow
                key={f.uid}
                profile={f.profile}
                subtitle={shared === null ? "nothing shared yet" : shared ? `${shared} film${shared === 1 ? "" : "s"} you both want` : "no films in common yet"}
                right={
                  <Button
                    title="Watch together"
                    icon="join-inner"
                    size="sm"
                    variant="outline"
                    onPress={() => router.navigate({ pathname: "/together", params: { with: f.uid } })}
                    testID={`together-with-${f.profile.username}`}
                  />
                }
              />
            ) : null;
          })
        )}
      </View>

      {social.outgoing.length ? (
        <View style={{ gap: spacing.sm }} testID="outgoing-requests">
          <SectionHeader title="Sent requests" />
          {social.outgoing.map((r) => (r.profile ? <UserRow key={r.uid} profile={r.profile} subtitle="request sent" /> : null))}
        </View>
      ) : null}
    </View>
  );
}

function FindPeople() {
  const { user } = useAuth();
  const { blocked } = useSocial();
  const { colors } = useTheme();
  const [term, setTerm] = useState("");
  const query = useDebouncedValue(term.trim(), 300);
  const [allResults, setResults] = useState<Profile[]>([]);
  const results = useMemo(() => withoutBlocked(allResults, (p) => p.uid, blocked), [allResults, blocked]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (query.replace(/^@/, "").length < 2) {
      setResults([]);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    loadFirebase()
      .then(({ db }) => searchProfiles(db, query, user?.uid))
      .then((r) => !cancelled && setResults(r))
      .catch((e) => !cancelled && setError(friendlyError(e, "Search failed. Please try again.")))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [query, user]);

  return (
    <Card>
      <View style={{ gap: spacing.md }}>
        <AppText variant="title" accessibilityRole="header">
          Find people
        </AppText>
        <TextField
          value={term}
          onChangeText={setTerm}
          placeholder="Search by username or name"
          icon="person-search"
          onClear={() => setTerm("")}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Search people"
          testID="people-search"
        />
        {loading ? <ActivityIndicator color={colors.primary} /> : null}
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {!loading && query.replace(/^@/, "").length >= 2 && results.length === 0 && !error ? (
          <AppText variant="muted" testID="people-no-results">
            No one found for “{query}”. People who turned off discoverability won&apos;t appear.
          </AppText>
        ) : null}
        <View style={{ gap: spacing.sm }} testID="people-results">
          {results.map((p) => (
            <UserRow key={p.uid} profile={p} />
          ))}
        </View>
      </View>
    </Card>
  );
}
