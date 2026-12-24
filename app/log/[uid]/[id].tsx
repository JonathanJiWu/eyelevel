import MaterialIcons from "@/src/components/ui/icons";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { RequireAccount } from "@/src/components/AppChrome";
import { EntryMarks, ReviewText, userHref, movieHref } from "@/src/components/diary/EntryViews";
import { LikeHeart, StarText } from "@/src/components/diary/Stars";
import { Poster } from "@/src/components/movies/Poster";
import { commentTarget, ReportSheet, reviewTarget, type ReportTarget } from "@/src/components/safety/ReportSheet";
import { useRulesAgreement } from "@/src/components/safety/RulesAgreement";
import { AppText } from "@/src/components/ui/AppText";
import { Avatar } from "@/src/components/ui/Avatar";
import { Button, IconButton } from "@/src/components/ui/Button";
import { Chip, ChipRow } from "@/src/components/ui/Chip";
import { ScrollScreen } from "@/src/components/ui/Layout";
import { LinkPressable, TextLink } from "@/src/components/ui/LinkPressable";
import { EmptyState, ErrorState, LoadingState, Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { useAuth } from "@/src/context/AuthContext";
import { diaryError, useDiary } from "@/src/context/DiaryContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useSocial } from "@/src/context/SocialContext";
import { withoutBlocked } from "@/src/lib/blocking";
import { useTheme } from "@/src/context/ThemeContext";
import { addComment, deleteComment, setEntryLike, subscribeComments, subscribeEntry } from "@/src/data/diary";
import { DIARY_LIMITS, type DiaryComment, type DiaryEntry, type Profile } from "@/src/data/types";
import { useProfiles } from "@/src/hooks/useProfiles";
import { useResponsive } from "@/src/hooks/useResponsive";
import { parseIsoDay } from "@/src/lib/diary";
import { errorCode } from "@/src/lib/errors";
import { timeAgo } from "@/src/lib/feed";
import { getFirebase, withFirebase } from "@/src/lib/firebase";
import { spacing } from "@/src/theme/colors";

export default function EntryScreen() {
  return (
    <ScrollScreen narrow>
      <RequireAccount icon="menu-book" title="Sign in to read diaries" message="Diaries are shared between friends.">
        <EntryContent />
      </RequireAccount>
    </ScrollScreen>
  );
}

function longDate(iso: string) {
  const date = parseIsoDay(iso);
  return date ? date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : iso;
}

/** "Liked by you, Ana and 2 others". */
function likedBy(uids: string[], me: string | undefined, names: Record<string, Profile | null>) {
  const known = uids.map((uid) => (uid === me ? "you" : names[uid]?.displayName)).filter((n): n is string => Boolean(n));
  const others = uids.length - Math.min(known.length, 2);
  const shown = known.slice(0, 2);
  if (!shown.length) return uids.length === 1 ? "1 like" : `${uids.length} likes`;
  if (others <= 0) return `Liked by ${shown.join(" and ")}`;
  return `Liked by ${shown.join(", ")} and ${others} other${others === 1 ? "" : "s"}`;
}

function EntryContent() {
  const { uid: rawUid, id: rawId } = useLocalSearchParams<{ uid: string; id: string }>();
  const uid = rawUid ?? "";
  const id = rawId ?? "";
  const { user, profile: myProfile } = useAuth();
  const social = useSocial();
  const library = useLibrary();
  const diary = useDiary();
  const router = useRouter();
  const { toast, confirm } = useFeedback();
  const { ensureAgreed } = useRulesAgreement();
  const { colors } = useTheme();
  const { isPhone } = useResponsive();
  const [entry, setEntry] = useState<DiaryEntry | null | undefined>(undefined);
  const [denied, setDenied] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [allComments, setComments] = useState<DiaryComment[]>([]);
  const [draft, setDraft] = useState("");
  const [posting, setPosting] = useState(false);
  const [liking, setLiking] = useState(false);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const me = user?.uid;
  const mine = uid === me;
  const relation = social.relationship(uid);

  useEffect(() => {
    if (!uid || !id) return;
    setEntry(undefined);
    setDenied(false);
    setLoadError(null);
    const onError = (e: unknown) => {
      if (errorCode(e) === "permission-denied") setDenied(true);
      else setLoadError(diaryError(e, library.feedStatus, "We couldn't load this log."));
    };
    return withFirebase(({ db }) => subscribeEntry(db, uid, id, setEntry, onError), onError);
    // The feed status only words the error.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, id]);

  const exists = Boolean(entry);
  useEffect(() => {
    setComments([]);
    if (!uid || !id || !exists) return;
    return withFirebase(({ db }) => subscribeComments(db, uid, id, setComments, () => setComments([])));
  }, [uid, id, exists]);

  const comments = useMemo(() => withoutBlocked(allComments, (c) => c.author, social.blocked), [allComments, social.blocked]);
  const likers = useMemo(
    () =>
      withoutBlocked(
        Object.entries(entry?.likes ?? {}).sort(([, a], [, b]) => b - a).map(([liker]) => liker),
        (liker) => liker,
        social.blocked,
      ),
    [entry, social.blocked],
  );
  const people = useProfiles([uid, ...likers, ...comments.map((c) => c.author)]);
  const owner = mine ? myProfile : (people[uid] ?? social.friend(uid)?.profile ?? null);
  const ownerName = mine ? "You" : (owner?.displayName ?? "Someone");

  if (denied) {
    return (
      <EmptyState
        icon="lock"
        title="This log is private"
        message={relation === "friend" ? "It’s only visible to the person who wrote it." : "Become friends to see each other’s diaries."}
        testID="entry-private"
      />
    );
  }
  if (loadError) return <ErrorState message={loadError} />;
  if (entry === undefined) return <LoadingState label="Loading…" />;
  if (entry === null) {
    return <EmptyState icon="menu-book" title="This log isn’t here" message="It may have been deleted." actionLabel="Back" onAction={() => router.back()} testID="entry-missing" />;
  }

  const iLiked = Boolean(me && entry.likes[me]);
  const toggleLike = async () => {
    if (!me) return;
    setLiking(true);
    try {
      await setEntryLike(getFirebase().db, uid, entry.id, me, !iLiked);
    } catch (e) {
      toast(diaryError(e, library.feedStatus, "Couldn't like that."), { type: "error" });
    } finally {
      setLiking(false);
    }
  };
  const post = async () => {
    const text = draft;
    if (!me || !text.trim()) return;
    setPosting(true);
    let cleared = false;
    try {
      // An account from before the community rules agrees to them first, once.
      if (!(await ensureAgreed())) return;
      // The comment shows as soon as it's written, before the server confirms it:
      // the box empties now, so what's typed next is a new comment.
      setDraft((current) => (current === text ? "" : current));
      cleared = true;
      await addComment(getFirebase().db, uid, entry.id, me, text);
    } catch (e) {
      // Not posted: put it back, unless something new has been typed.
      if (cleared) setDraft((current) => (current.trim() ? current : text));
      toast(diaryError(e, library.feedStatus, "Couldn't post that comment."), { type: "error" });
    } finally {
      setPosting(false);
    }
  };
  const removeComment = async (comment: DiaryComment) => {
    const ok = await confirm({ title: "Delete this comment?", confirmLabel: "Delete", destructive: true });
    if (!ok) return;
    try {
      await deleteComment(getFirebase().db, uid, entry.id, comment.id);
    } catch (e) {
      toast(diaryError(e, library.feedStatus, "Couldn't delete that comment."), { type: "error" });
    }
  };
  const openFilm = () => router.push({ pathname: "/movie/[id]", params: { id: String(entry.movieId) } });
  const canComment = mine || relation === "friend";
  const canReportReview = !mine && relation === "friend" && Boolean(entry.review.trim());

  return (
    <View style={{ gap: spacing.lg }} testID="diary-entry">
      <Stack.Screen options={{ title: `${entry.title} · ${mine ? "Your diary" : (owner?.displayName ?? "Diary")}` }} />
      <View style={styles.byline}>
        <Avatar name={owner?.displayName ?? "?"} color={owner?.avatarColor} size={28} />
        <AppText variant="muted" style={{ flex: 1 }}>
          {mine ? (
            "Your diary"
          ) : (
            <>
              <AppText variant="label">
                <TextLink href={userHref(uid)} onPress={() => router.push({ pathname: "/user/[uid]", params: { uid } })}>
                  {ownerName}
                </TextLink>
              </AppText>
              ’s diary
            </>
          )}
        </AppText>
        {mine ? <Button title="Edit" icon="edit" variant="secondary" onPress={() => diary.editLog(entry, { onDeleted: () => router.back() })} testID="edit-entry" /> : null}
      </View>

      <View style={[styles.head, isPhone && { flexDirection: "column" }]}>
        <LinkPressable href={movieHref(entry.movieId)} onPress={openFilm} style={{ width: isPhone ? 120 : 150 }} accessibilityLabel={entry.title}>
          <Poster path={entry.posterPath} title={entry.title} size="w342" />
        </LinkPressable>
        <View style={{ flex: 1, gap: 8 }}>
          <AppText variant="display" style={{ fontSize: 34, lineHeight: 38 }} testID="entry-title">
            <TextLink href={movieHref(entry.movieId)} onPress={openFilm} style={{ textDecorationLine: "none" }}>
              {entry.title}
            </TextLink>
            {entry.year ? <AppText variant="caption" style={{ fontSize: 15 }}> {entry.year}</AppText> : null}
          </AppText>
          <View style={styles.meta}>
            {entry.rating ? <StarText rating={entry.rating} style={{ fontSize: 22, lineHeight: 26 }} testID="entry-rating" /> : null}
            <EntryMarks entry={{ ...entry, review: "" }} size={18} />
          </View>
          <AppText variant="caption" testID="entry-date">
            {entry.rewatch ? "Rewatched" : "Watched"} {longDate(entry.watchedOn)}
          </AppText>
          {entry.source !== "eyelevel" ? <AppText variant="caption">Imported from {entry.source === "letterboxd" ? "Letterboxd" : "IMDb"}</AppText> : null}
        </View>
      </View>

      {entry.review.trim() ? (
        <View testID="entry-review">
          <ReviewText entry={entry} />
        </View>
      ) : null}
      {canReportReview ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Report review"
          onPress={() => setReporting(reviewTarget(entry, ownerName))}
          style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.report, { opacity: pressed ? 0.7 : hovered ? 0.85 : 1 }]}
          testID="report-review"
        >
          <MaterialIcons name="outlined-flag" size={18} color={colors.textMuted} />
          <AppText variant="label" color={colors.textMuted}>
            Report review
          </AppText>
        </Pressable>
      ) : null}
      {entry.tags.length ? (
        <ChipRow>
          {entry.tags.map((tag) => (
            <Chip key={tag} label={tag} icon="sell" />
          ))}
        </ChipRow>
      ) : null}
      {mine && entry.visibility === "private" ? <Notice icon="lock-outline">Only you can see this log.</Notice> : null}

      <View style={[styles.likes, { borderColor: colors.border }]}>
        {!mine && relation === "friend" ? (
          <LikeHeart liked={iLiked} onToggle={toggleLike} disabled={liking} testID="like-entry" label={iLiked ? "Unlike this review" : "Like this review"} />
        ) : (
          <MaterialIcons name="favorite" size={22} color={likers.length ? colors.danger : colors.textMuted} />
        )}
        <AppText variant="muted" testID="entry-likes">
          {likers.length ? likedBy(likers, me, people) : mine ? "No likes yet" : "Be the first to like this"}
        </AppText>
      </View>

      <View style={{ gap: spacing.md }} testID="entry-comments">
        <AppText variant="eyebrow">{comments.length ? `${comments.length} comment${comments.length === 1 ? "" : "s"}` : "Comments"}</AppText>
        {comments.map((comment) => {
          const author = comment.author === me ? myProfile : people[comment.author];
          const canDelete = comment.author === me || mine;
          const canReport = Boolean(me) && comment.author !== me;
          return (
            <View key={comment.id} style={styles.comment} testID={`comment-${comment.id}`}>
              <Avatar name={author?.displayName ?? "?"} color={author?.avatarColor} size={30} />
              <View style={{ flex: 1, gap: 4 }}>
                <AppText variant="label">
                  {author?.displayName ?? "Someone"}
                  <AppText variant="caption"> · {comment.createdAt ? timeAgo(comment.createdAt.toMillis()) : "now"}</AppText>
                </AppText>
                <AppText>{comment.text}</AppText>
              </View>
              {canReport ? (
                <IconButton
                  icon="outlined-flag"
                  label="Report comment"
                  size={18}
                  color={colors.textMuted}
                  onPress={() => setReporting(commentTarget(entry, comment, author?.displayName ?? "Someone"))}
                  testID={`comment-report-${comment.id}`}
                />
              ) : null}
              {canDelete ? <IconButton icon="delete-outline" label="Delete comment" onPress={() => removeComment(comment)} /> : null}
            </View>
          );
        })}
        {canComment ? (
          <View style={{ gap: spacing.sm }}>
            <TextField
              value={draft}
              onChangeText={setDraft}
              placeholder={mine ? "Reply…" : `Say something to ${owner?.displayName ?? "them"}…`}
              multiline
              maxLength={DIARY_LIMITS.comment}
              accessibilityLabel="Comment"
              testID="comment-input"
            />
            <Button title="Post" icon="send" onPress={post} loading={posting} disabled={!draft.trim()} style={{ alignSelf: "flex-end" }} testID="comment-post" />
          </View>
        ) : null}
      </View>
      <ReportSheet target={reporting} onClose={() => setReporting(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  byline: { flexDirection: "row", alignItems: "center", gap: 12 },
  head: { flexDirection: "row", gap: spacing.lg, alignItems: "flex-start" },
  meta: { flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap" },
  likes: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  // Report review: a muted Quiet button (no fill, no edge), 44 high.
  report: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44, alignSelf: "flex-start" },
  comment: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
});
