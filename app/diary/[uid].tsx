import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import type { DocumentSnapshot } from "firebase/firestore";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { RequireAccount } from "@/src/components/AppChrome";
import { DiaryRow, ReviewCard, userHref } from "@/src/components/diary/EntryViews";
import { RatingSpread } from "@/src/components/diary/RatingSpread";
import { AppText } from "@/src/components/ui/AppText";
import { Avatar } from "@/src/components/ui/Avatar";
import { Button } from "@/src/components/ui/Button";
import { Segmented } from "@/src/components/ui/Chip";
import { PageTitle, ScrollScreen } from "@/src/components/ui/Layout";
import { TextLink } from "@/src/components/ui/LinkPressable";
import { EmptyState, ErrorState, LoadingState } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { diaryError } from "@/src/context/DiaryContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useSocial } from "@/src/context/SocialContext";
import { countDiary, fetchDiaryPage } from "@/src/data/diary";
import type { DiaryEntry } from "@/src/data/types";
import { useProfiles } from "@/src/hooks/useProfiles";
import { compareEntries, groupByMonth, todayIso } from "@/src/lib/diary";
import { errorCode } from "@/src/lib/errors";
import { loadFirebase } from "@/src/lib/firebase";
import { spacing } from "@/src/theme/colors";

const PAGE = 40;

export default function DiaryScreen() {
  return (
    <ScrollScreen narrow>
      <RequireAccount icon="menu-book" title="Sign in to see diaries" message="Diaries are shared between friends.">
        <DiaryContent />
      </RequireAccount>
    </ScrollScreen>
  );
}

type Status = "loading" | "ready" | "denied" | "error";

function DiaryContent() {
  const { uid: rawUid } = useLocalSearchParams<{ uid: string }>();
  const uid = rawUid ?? "";
  const { user, profile: myProfile } = useAuth();
  const social = useSocial();
  const library = useLibrary();
  const router = useRouter();
  const mine = uid === user?.uid;
  const people = useProfiles(mine ? [] : [uid]);
  const owner = mine ? myProfile : (people[uid] ?? social.friend(uid)?.profile ?? null);
  const [view, setView] = useState<"diary" | "reviews">("diary");
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [counts, setCounts] = useState<{ total: number; year: number } | null>(null);
  const cursor = useRef<DocumentSnapshot | null>(null);
  const loaded = useRef(0);

  /** Loads the first `size` entries again (at first, and when coming back to the page). */
  const reload = useCallback(
    async (size: number) => {
      if (!uid) return;
      try {
        const { db } = await loadFirebase();
        const page = await fetchDiaryPage(db, uid, { asFriend: !mine, pageSize: size });
        cursor.current = page.last;
        loaded.current = page.entries.length;
        setEntries(page.entries);
        setMore(page.more);
        setStatus("ready");
        const year = `${todayIso().slice(0, 4)}-01-01`;
        Promise.all([countDiary(db, uid, { asFriend: !mine }), countDiary(db, uid, { asFriend: !mine, from: year })])
          .then(([total, thisYear]) => setCounts({ total, year: thisYear }))
          .catch(() => setCounts(null));
      } catch (e) {
        if (errorCode(e) === "permission-denied" && !mine) setStatus("denied");
        else {
          setError(diaryError(e, library.feedStatus, "We couldn't load this diary."));
          setStatus("error");
        }
      }
    },
    // The feed status only words the error.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, mine],
  );

  useEffect(() => {
    setStatus("loading");
    setEntries([]);
    setCounts(null);
    reload(PAGE);
  }, [reload]);

  // Back from an entry (maybe edited or deleted): show what's there now.
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) reload(Math.max(PAGE, loaded.current));
      focused.current = true;
    }, [reload]),
  );

  const loadMore = async () => {
    if (!cursor.current) return;
    setLoadingMore(true);
    try {
      const { db } = await loadFirebase();
      const page = await fetchDiaryPage(db, uid, { asFriend: !mine, pageSize: PAGE, after: cursor.current });
      cursor.current = page.last ?? cursor.current;
      loaded.current += page.entries.length;
      setEntries((current) => [...current, ...page.entries.filter((e) => !current.some((c) => c.id === e.id))]);
      setMore(page.more);
    } catch (e) {
      setError(diaryError(e, library.feedStatus, "We couldn't load more."));
    } finally {
      setLoadingMore(false);
    }
  };

  const sorted = useMemo(() => [...entries].sort(compareEntries), [entries]);
  const months = useMemo(() => groupByMonth(sorted), [sorted]);
  const reviews = useMemo(() => sorted.filter((e) => e.review.trim()), [sorted]);
  // Ratings: your own, or what a friend shares.
  const ratings = useMemo(() => {
    if (mine) return library.library.map((e) => e.rating);
    return Object.values(social.friend(uid)?.index?.movies ?? {}).map((m) => (typeof m.r === "number" ? m.r : null));
  }, [mine, library.library, social, uid]);

  const name = mine ? "Your" : `${owner?.displayName ?? "Their"}’s`;
  const title = mine ? "Your diary" : `${owner?.displayName ?? "Diary"}’s diary`;

  if (status === "denied") {
    return (
      <EmptyState
        icon="lock"
        title="This diary is private"
        message="Become friends to see each other’s diaries."
        actionLabel="View profile"
        onAction={() => router.push({ pathname: "/user/[uid]", params: { uid } })}
        testID="diary-private"
      />
    );
  }
  if (status === "error") return <ErrorState message={error ?? undefined} onRetry={() => reload(PAGE)} />;
  if (status === "loading") return <LoadingState label="Loading diary…" />;

  return (
    <View style={{ gap: spacing.lg }} testID="diary-page">
      <Stack.Screen options={{ title }} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
        <Avatar name={owner?.displayName ?? "?"} color={owner?.avatarColor} size={44} />
        <View style={{ flex: 1 }}>
          <PageTitle>{title}</PageTitle>
          {!mine ? (
            <AppText variant="caption">
              <TextLink href={userHref(uid)} onPress={() => router.push({ pathname: "/user/[uid]", params: { uid } })}>
                @{owner?.username ?? "profile"}
              </TextLink>
            </AppText>
          ) : null}
        </View>
        {mine && entries.length ? <Button title="Import" icon="file-upload" variant="secondary" onPress={() => router.push("/import")} testID="open-import" /> : null}
      </View>

      {!entries.length ? (
        <EmptyState
          icon="menu-book"
          title={mine ? "Your diary is empty" : "Nothing here yet"}
          message={mine ? "Log a film from its page to start your diary, or bring your history over from Letterboxd or IMDb." : "Nothing in this diary is shared with friends yet."}
          actionLabel={mine ? "Import your history" : undefined}
          onAction={mine ? () => router.push("/import") : undefined}
          actionTestID="open-import"
          testID="diary-empty"
        />
      ) : (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xl, alignItems: "flex-end" }}>
            <Count value={counts?.total} label={counts?.total === 1 ? "log" : "logs"} testID="diary-count" />
            <Count value={counts?.year} label={`in ${todayIso().slice(0, 4)}`} />
            <View style={{ flex: 1, minWidth: 180 }}>
              <RatingSpread ratings={ratings} label={`${name} ratings`} />
            </View>
          </View>

          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: "diary", label: "Diary" },
              { value: "reviews", label: reviews.length ? `Reviews · ${reviews.length}${more ? "+" : ""}` : "Reviews" },
            ]}
            testID="diary-views"
          />

          {view === "diary" ? (
            months.map((month) => (
              <View key={month.month} testID={`diary-month-${month.month}`}>
                <AppText variant="eyebrow" style={{ marginBottom: 2 }}>
                  {month.label}
                </AppText>
                {month.entries.map((entry) => (
                  <DiaryRow key={entry.id} entry={entry} />
                ))}
              </View>
            ))
          ) : reviews.length ? (
            <View>
              {reviews.map((entry) => (
                <ReviewCard key={entry.id} entry={entry} author={owner} film />
              ))}
            </View>
          ) : (
            <AppText variant="muted">{more ? "No reviews among these logs yet. Load more to look further back." : "No reviews yet."}</AppText>
          )}
        </>
      )}

      {more ? <Button title="Load more" variant="secondary" loading={loadingMore} onPress={loadMore} testID="diary-more" style={{ alignSelf: "center" }} /> : null}
    </View>
  );
}

function Count({ value, label, testID }: { value: number | undefined; label: string; testID?: string }) {
  return (
    <View testID={testID}>
      <AppText variant="title">{value === undefined ? "—" : value.toLocaleString()}</AppText>
      <AppText variant="caption">{label}</AppText>
    </View>
  );
}
