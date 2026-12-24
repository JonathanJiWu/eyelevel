/**
 * App-wide diary actions: the "Log a film" sheet, for a new viewing or to
 * change one (date, half-star rating, heart, rewatch, review, tags and who
 * can see it).
 */
import { usePathname, useRouter } from "expo-router";
import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { DateField } from "@/src/components/diary/DateField";
import { HalfStarRating, LikeHeart } from "@/src/components/diary/Stars";
import { Poster } from "@/src/components/movies/Poster";
import { RulesAgreementText, useRulesAgreement, useRulesAgreementStep } from "@/src/components/safety/RulesAgreement";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Chip, ChipRow, Segmented } from "@/src/components/ui/Chip";
import { Sheet } from "@/src/components/ui/Sheet";
import { Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { DIARY_LIMITS, DEFAULT_PRIVACY, type DiaryEntry, type DiaryInput, type MovieSnapshot, type Visibility } from "@/src/data/types";
import { addDays, cleanTags, todayIso, watchedOnProblem } from "@/src/lib/diary";
import { errorCode, friendlyError } from "@/src/lib/errors";
import { ratingWords } from "@/src/lib/ratings";
import { spacing } from "@/src/theme/colors";
import { useAuth } from "./AuthContext";
import { useFeedback } from "./FeedbackContext";
import { useLibrary, type FeedStatus } from "./LibraryContext";

type Film = Pick<MovieSnapshot, "movieId" | "title" | "posterPath" | "year">;

interface DiaryValue {
  /** Opens the sheet to log a viewing (asks the visitor to sign in first). */
  openLog: (movie: MovieSnapshot) => Promise<void>;
  /** Opens the sheet to change a log. `onDeleted` runs if it's deleted instead. */
  editLog: (entry: DiaryEntry, options?: { onDeleted?: () => void }) => void;
}

const DiaryContext = createContext<DiaryValue | null>(null);

type Target = { mode: "new"; movie: MovieSnapshot } | { mode: "edit"; entry: DiaryEntry; onDeleted?: () => void };

/** What went wrong saving a log, for people. */
export function diaryError(error: unknown, feedStatus: FeedStatus, fallback = "Couldn't save that. Please try again."): string {
  // Before the database rules with the diary are published, writes are refused.
  if (errorCode(error) === "permission-denied" && feedStatus === "blocked") return "The diary isn’t available yet. Please try again later.";
  return friendlyError(error, fallback);
}

export function DiaryProvider({ children }: { children: React.ReactNode }) {
  const { user, userDoc, waitForAuth } = useAuth();
  const library = useLibrary();
  const { toast, confirm } = useFeedback();
  const router = useRouter();
  const pathname = usePathname();
  const [target, setTarget] = useState<Target | null>(null);
  // Bumped each time the sheet opens, so the form starts fresh.
  const [openCount, setOpenCount] = useState(0);

  const openLog = useCallback(
    async (movie: MovieSnapshot) => {
      if (!(await waitForAuth())) {
        toast("Sign in to keep a diary of what you watch.", { type: "info" });
        router.push({ pathname: "/login", params: { redirect: pathname } });
        return;
      }
      setTarget({ mode: "new", movie });
      setOpenCount((n) => n + 1);
    },
    [waitForAuth, toast, router, pathname],
  );

  const editLog = useCallback((entry: DiaryEntry, options?: { onDeleted?: () => void }) => {
    setTarget({ mode: "edit", entry, onDeleted: options?.onDeleted });
    setOpenCount((n) => n + 1);
  }, []);

  const close = useCallback(() => setTarget(null), []);

  const remove = useCallback(
    async (entry: DiaryEntry, onDeleted?: () => void) => {
      setTarget(null);
      const ok = await confirm({
        title: "Delete this log?",
        message: `Your log of “${entry.title}” and any comments on it will be deleted. The film stays marked as watched.`,
        confirmLabel: "Delete",
        destructive: true,
      });
      if (!ok) return;
      try {
        await library.deleteLog(entry);
        toast("Log deleted");
        onDeleted?.();
      } catch (e) {
        toast(diaryError(e, library.feedStatus, "Couldn't delete that log."), { type: "error" });
      }
    },
    [confirm, library, toast],
  );

  const value = useMemo(() => ({ openLog, editLog }), [openLog, editLog]);
  const privacy = userDoc?.privacy ?? DEFAULT_PRIVACY;

  return (
    <DiaryContext.Provider value={value}>
      {children}
      {target ? (
        <LogSheet
          key={openCount}
          target={target}
          defaultVisibility={privacy.shareWatched ? "friends" : "private"}
          onClose={close}
          onDelete={target.mode === "edit" ? () => remove(target.entry, target.onDeleted) : undefined}
          onSaved={(entryId, film) => {
            setTarget(null);
            if (target.mode === "new" && user) {
              toast(`Logged “${film.title}”`, {
                actionLabel: "View",
                onAction: () => router.push({ pathname: "/log/[uid]/[id]", params: { uid: user.uid, id: entryId } }),
              });
            } else toast("Log updated");
          }}
        />
      ) : null}
    </DiaryContext.Provider>
  );
}

function LogSheet({
  target,
  defaultVisibility,
  onClose,
  onDelete,
  onSaved,
}: {
  target: Target;
  defaultVisibility: Visibility;
  onClose: () => void;
  onDelete?: () => void;
  onSaved: (entryId: string, film: Film) => void;
}) {
  const library = useLibrary();
  const { ensureAgreed } = useRulesAgreement();
  // The community rules are asked about in this sheet: iOS can't open a second one over it.
  const rules = useRulesAgreementStep();
  const film: Film = target.mode === "new" ? target.movie : target.entry;
  const current = library.entryFor(film.movieId);
  // A new log starts from what's known about the film: its rating and heart,
  // and "rewatch" if it was already watched.
  const start: DiaryInput =
    target.mode === "edit"
      ? target.entry
      : {
          watchedOn: todayIso(),
          rating: current?.rating ?? null,
          liked: current?.liked ?? false,
          rewatch: current?.watched ?? false,
          review: "",
          spoilers: false,
          tags: [],
          visibility: defaultVisibility,
        };
  const [watchedOn, setWatchedOn] = useState(start.watchedOn);
  const [rating, setRating] = useState(start.rating);
  const [liked, setLiked] = useState(start.liked);
  const [rewatch, setRewatch] = useState(start.rewatch);
  const [review, setReview] = useState(start.review);
  const [spoilers, setSpoilers] = useState(start.spoilers);
  const [tags, setTags] = useState(start.tags.join(", "));
  const [visibility, setVisibility] = useState<Visibility>(start.visibility);
  const [dateError, setDateError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const today = todayIso();
  const yesterday = addDays(today, -1);

  const save = async () => {
    const problem = watchedOnProblem(watchedOn, today);
    if (problem) {
      setDateError(problem);
      return;
    }
    const input: DiaryInput = { watchedOn, rating, liked, rewatch, review, spoilers: spoilers && Boolean(review.trim()), tags: cleanTags(tags), visibility };
    setSaving(true);
    setError(null);
    try {
      // A review is a post: an account from before the community rules agrees to them first, once.
      if (input.review.trim() && !(await ensureAgreed(rules.ask))) return;
      if (target.mode === "new") onSaved(await library.logFilm(target.movie, input), film);
      else {
        await library.updateLog(target.entry, input);
        onSaved(target.entry.id, film);
      }
    } catch (e) {
      setError(diaryError(e, library.feedStatus));
    } finally {
      setSaving(false);
    }
  };

  // While they're asked about, the rules take the form's place in this same
  // sheet (updated, not opened again); what's been entered stays for Cancel.
  if (rules.step) {
    return (
      <Sheet visible onClose={rules.step.onClose} title={rules.step.title} testID="log-sheet" footer={rules.step.footer}>
        <RulesAgreementText testID="rules-agreement" />
      </Sheet>
    );
  }

  return (
    <Sheet
      visible
      onClose={onClose}
      title={target.mode === "new" ? "Log a film" : "Edit log"}
      testID="log-sheet"
      footer={
        <>
          {onDelete ? <Button title="Delete" icon="delete-outline" variant="quiet" tone="danger" onPress={onDelete} testID="log-delete" style={{ marginRight: "auto" }} /> : null}
          <Button title="Cancel" variant="secondary" onPress={onClose} testID="log-cancel" />
          <Button title={target.mode === "new" ? "Save" : "Save changes"} icon="check" loading={saving} onPress={save} testID="log-save" />
        </>
      }
    >
      <View style={styles.film}>
        <View style={{ width: 54 }}>
          <Poster path={film.posterPath} title={film.title} size="w185" />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <AppText variant="heading" numberOfLines={2}>
            {film.title}
          </AppText>
          {film.year ? <AppText variant="caption">{film.year}</AppText> : null}
        </View>
      </View>

      <View style={{ gap: spacing.sm }}>
        <DateField
          label="Watched on"
          value={watchedOn}
          max={addDays(today, 1)}
          min="1870-01-01"
          error={dateError}
          onChange={(v) => {
            setWatchedOn(v);
            setDateError(null);
          }}
          testID="log-date"
        />
        <ChipRow>
          <Chip label="Today" selected={watchedOn === today} onPress={() => setWatchedOn(today)} testID="log-today" />
          <Chip label="Yesterday" selected={watchedOn === yesterday} onPress={() => setWatchedOn(yesterday)} testID="log-yesterday" />
          <Chip label="Seen it before" icon="replay" selected={rewatch} onPress={() => setRewatch((v) => !v)} testID="log-rewatch" />
        </ChipRow>
      </View>

      <View style={styles.rateRow}>
        <View style={{ gap: 4 }}>
          <AppText variant="label">{rating ? `Rating · ${ratingWords(rating)}` : "Rating"}</AppText>
          <HalfStarRating value={rating} onChange={setRating} size={32} testIDPrefix="log-rate" name="Rating" />
        </View>
        <View style={{ gap: 4, alignItems: "center" }}>
          <AppText variant="label">Like</AppText>
          <LikeHeart liked={liked} onToggle={() => setLiked((v) => !v)} size={32} testID="log-like" label="Like this film" />
        </View>
      </View>

      <TextField
        label="Review"
        value={review}
        onChangeText={setReview}
        placeholder="Add a review…"
        multiline
        maxLength={DIARY_LIMITS.review}
        helper={review.length > DIARY_LIMITS.review * 0.8 ? `${DIARY_LIMITS.review - review.length} characters left` : null}
        testID="log-review"
      />
      {review.trim() ? (
        <ChipRow>
          <Chip label="Contains spoilers" icon="visibility-off" selected={spoilers} onPress={() => setSpoilers((v) => !v)} testID="log-spoilers" />
        </ChipRow>
      ) : null}

      <TextField
        label="Tags"
        value={tags}
        onChangeText={setTags}
        placeholder="e.g. cinema, with friends"
        helper="Separate tags with commas."
        autoCapitalize="none"
        testID="log-tags"
      />

      <View style={{ gap: 8 }}>
        <AppText variant="label">Who can see this</AppText>
        <Segmented
          value={visibility}
          onChange={setVisibility}
          options={[
            { value: "friends", label: "Friends" },
            { value: "private", label: "Only me" },
          ]}
          testID="log-visibility"
        />
      </View>
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </Sheet>
  );
}

export function useDiary(): DiaryValue {
  const value = useContext(DiaryContext);
  if (!value) throw new Error("useDiary must be used inside DiaryProvider");
  return value;
}

const styles = StyleSheet.create({
  film: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  rateRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: spacing.xl },
});
