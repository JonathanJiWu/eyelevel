/**
 * An Editor's Choice list as the public sees it: cover, introduction,
 * progress, chapters and numbered films with the editor's notes. The editor
 * portal reuses it (with `preview`) to show a draft before publishing.
 */
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useRouter } from "expo-router";
import React, { memo, useCallback, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { BARS_SCROLL_THROTTLE, useHideBarsOnScroll } from "@/src/components/AutoHideBars";
import { Poster } from "@/src/components/movies/Poster";
import { StreamingBadge } from "@/src/components/movies/StreamingBadge";
import { JustWatchCredit } from "@/src/components/movies/WhereToWatch";
import { AppText } from "@/src/components/ui/AppText";
import { Button, IconButton } from "@/src/components/ui/Button";
import { Chip, ChipRow, Segmented } from "@/src/components/ui/Chip";
import { Container } from "@/src/components/ui/Layout";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { EmptyState } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useSaveMovie } from "@/src/context/SaveMovieContext";
import { useStreaming } from "@/src/context/StreamingContext";
import { useTheme } from "@/src/context/ThemeContext";
import type { EditorialFilm, EditorialList } from "@/src/data/types";
import { useResponsive } from "@/src/hooks/useResponsive";
import { offersOn, useAvailability } from "@/src/hooks/useWatch";
import { allFilms, filmSnapshot, hasChapters, roman } from "@/src/lib/editorial";
import { friendlyError } from "@/src/lib/errors";
import { spacing } from "@/src/theme/colors";
import type { WatchAvailability } from "@/src/types/movies";
import { ListCover, listMeta, SeenProgress, useSeenCount } from "./parts";

type Show = "all" | "unwatched" | "watched";

const pad = (n: number) => String(n).padStart(2, "0");

export function EditorialListView({ list, preview, banner }: { list: EditorialList; preview?: boolean; banner?: React.ReactNode }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { user } = useAuth();
  const library = useLibrary();
  const streaming = useStreaming();
  const { quickSave, savingId } = useSaveMovie();
  const { toast } = useFeedback();
  const { isPhone, width } = useResponsive();
  const [show, setShow] = useState<Show>("all");
  const [onlyMine, setOnlyMine] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const hideBarsOnScroll = useHideBarsOnScroll();
  const bodyTop = useRef(0);
  const chapterTops = useRef<Record<string, number>>({});

  const films = useMemo(() => allFilms(list), [list]);
  const numbers = useMemo(() => new Map(films.map((f, i) => [f.movieId, i + 1])), [films]);
  const ids = useMemo(() => films.map((f) => f.movieId), [films]);
  const watch = useAvailability(ids, streaming.region, streaming.ready && ids.length > 0);
  const seen = useSeenCount(list);
  const chapters = hasChapters(list);
  const hasServices = streaming.services.length > 0;

  const watched = useCallback((movieId: number) => Boolean(library.entryFor(movieId)?.watched), [library]);
  const visible = useCallback(
    (film: EditorialFilm) =>
      (show === "all" || (show === "watched") === watched(film.movieId)) &&
      (!onlyMine || offersOn(watch.availability[film.movieId], streaming.services).length > 0),
    [show, onlyMine, watched, watch.availability, streaming.services],
  );
  const shownCount = films.filter(visible).length;

  const open = useCallback((id: number) => router.push({ pathname: "/movie/[id]", params: { id: String(id) } }), [router]);
  const save = useCallback((film: EditorialFilm) => quickSave(filmSnapshot(film)), [quickSave]);
  const toggleWatched = useCallback(
    async (film: EditorialFilm) => {
      const next = !watched(film.movieId);
      setBusy(film.movieId);
      try {
        await library.setWatched(filmSnapshot(film), next);
        toast(next ? `Marked “${film.title}” as seen` : `Marked “${film.title}” as not seen`);
      } catch (e) {
        toast(friendlyError(e), { type: "error" });
      } finally {
        setBusy(null);
      }
    },
    [library, toast, watched],
  );

  const jumpTo = (sectionId: string) => {
    const y = bodyTop.current + (chapterTops.current[sectionId] ?? 0);
    scroll.current?.scrollTo({ y: Math.max(0, y - spacing.md), animated: true });
  };

  const coverHeight = Math.round(Math.min(width / 2.39, 420));
  const published = list.publishedAt ? list.publishedAt.toDate().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : null;

  return (
    <ScrollView
      ref={scroll}
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ paddingBottom: 56 }}
      onScroll={hideBarsOnScroll}
      scrollEventThrottle={BARS_SCROLL_THROTTLE}
      testID="editorial-list"
    >
      <ListCover list={list} size="w1280" fadeTo={colors.background} style={{ height: coverHeight }} />
      <Container style={{ marginTop: -Math.min(140, coverHeight * 0.45), gap: spacing.lg }}>
        {banner}
        <View style={{ gap: spacing.sm }}>
          <View style={styles.eyebrowRow}>
            <MaterialIcons name="workspace-premium" size={16} color={colors.primary} />
            <AppText variant="eyebrow" color={colors.primary} style={{ flexShrink: 1 }}>
              {list.kicker ? `Editor’s Choice · ${list.kicker}` : "Editor’s Choice"}
            </AppText>
          </View>
          <AppText variant="display" accessibilityRole="header" style={{ fontSize: isPhone ? 38 : 56, lineHeight: isPhone ? 42 : 60 }} testID="editorial-title">
            {list.title}
          </AppText>
          {list.dek ? <AppText style={[styles.dek, { color: colors.text }]}>{list.dek}</AppText> : null}
          <AppText variant="caption" testID="editorial-meta">
            {[listMeta(list), list.curator ? `Curated by ${list.curator}` : null].filter(Boolean).join(" · ")}
          </AppText>
        </View>

        {!preview && films.length ? (
          <View style={{ gap: spacing.md }}>
            {user ? (
              <View style={{ maxWidth: 420 }}>
                <SeenProgress seen={seen} total={films.length} testID="editorial-progress" />
              </View>
            ) : (
              <View style={styles.signInRow}>
                <AppText variant="muted" style={{ flexShrink: 1 }}>
                  Sign in to save these films and keep track of the ones you’ve seen.
                </AppText>
                <Button title="Sign in" size="sm" variant="secondary" onPress={() => router.push({ pathname: "/login", params: { redirect: `/editors-choice/${list.slug}` } })} />
              </View>
            )}
            {user || hasServices ? (
              <View style={{ gap: spacing.sm }}>
                {user ? (
                  <Segmented
                    value={show}
                    onChange={setShow}
                    testID="editorial-show"
                    options={[
                      { value: "all", label: "All", count: films.length },
                      { value: "unwatched", label: "To watch", count: films.length - seen },
                      { value: "watched", label: "Seen", count: seen },
                    ]}
                  />
                ) : null}
                {hasServices ? (
                  <ChipRow>
                    <Chip
                      label="On my services"
                      icon="live-tv"
                      selected={onlyMine}
                      disabled={watch.loading}
                      onPress={() => setOnlyMine((v) => !v)}
                      testID="editorial-only-mine"
                    />
                  </ChipRow>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}

        {chapters && list.sections.length > 1 ? (
          <View style={{ gap: spacing.sm }}>
            <AppText variant="eyebrow">Chapters</AppText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} testID="editorial-chapters">
              {list.sections.map((s, i) => (
                <Chip key={s.id} label={`${roman(i + 1)} · ${s.title || s.period || "Untitled"}`} onPress={() => jumpTo(s.id)} accessibilityLabel={`Go to chapter ${i + 1}: ${s.title}`} />
              ))}
            </ScrollView>
          </View>
        ) : null}

        <View
          onLayout={(e) => {
            bodyTop.current = e.nativeEvent.layout.y + Math.max(0, coverHeight - Math.min(140, coverHeight * 0.45));
          }}
          style={{ gap: spacing.xl }}
        >
          {films.length === 0 ? (
            <EmptyState icon="movie-filter" title="No films yet" message="Films added to this list will appear here." />
          ) : shownCount === 0 ? (
            <EmptyState
              icon="filter-list-off"
              title={onlyMine ? "Nothing here is on your services right now" : show === "watched" ? "You haven’t seen any of these yet" : "You’ve seen them all"}
              actionLabel="Show all films"
              onAction={() => {
                setShow("all");
                setOnlyMine(false);
              }}
              testID="editorial-empty-filtered"
            />
          ) : (
            list.sections.map((section, i) => {
              const rows = section.films.filter(visible);
              if (!rows.length) return null;
              return (
                <View
                  key={section.id}
                  testID={`editorial-chapter-${section.id}`}
                  onLayout={(e) => {
                    chapterTops.current[section.id] = e.nativeEvent.layout.y;
                  }}
                  style={{ gap: spacing.md }}
                >
                  {chapters ? (
                    <View style={[styles.chapterHead, { borderTopColor: colors.border }]}>
                      <AppText variant="eyebrow" color={colors.primary}>
                        {[`Chapter ${roman(i + 1)}`, section.period].filter(Boolean).join(" · ")}
                      </AppText>
                      {section.title ? (
                        <AppText variant="title" accessibilityRole="header" style={{ fontSize: isPhone ? 28 : 34, lineHeight: isPhone ? 32 : 38 }}>
                          {section.title}
                        </AppText>
                      ) : null}
                      {section.note ? <AppText style={[styles.chapterNote, { color: colors.textMuted }]}>{section.note}</AppText> : null}
                    </View>
                  ) : null}
                  <View>
                    {rows.map((film) => (
                      <FilmRow
                        key={film.movieId}
                        film={film}
                        number={numbers.get(film.movieId) ?? 0}
                        watched={watched(film.movieId)}
                        saved={library.isSaved(film.movieId)}
                        saving={savingId === film.movieId}
                        busy={busy === film.movieId}
                        offers={watch.availability[film.movieId]}
                        services={streaming.services}
                        posterWidth={isPhone ? 64 : 92}
                        actions={!preview}
                        signedIn={Boolean(user)}
                        onOpen={open}
                        onSave={save}
                        onToggleWatched={toggleWatched}
                      />
                    ))}
                  </View>
                </View>
              );
            })
          )}
        </View>

        {Object.keys(watch.availability).length ? <JustWatchCredit /> : null}
        {!preview ? (
          <View style={{ gap: spacing.sm, alignItems: "flex-start" }}>
            {published ? <AppText variant="caption">Published {published}</AppText> : null}
            <Button title="All Editor’s Choice lists" variant="ghost" icon="arrow-back" onPress={() => router.dismissTo("/editors-choice")} testID="editorial-back" />
          </View>
        ) : null}
      </Container>
    </ScrollView>
  );
}

interface FilmRowProps {
  film: EditorialFilm;
  number: number;
  watched: boolean;
  saved: boolean;
  saving: boolean;
  busy: boolean;
  offers: WatchAvailability | null | undefined;
  services: number[];
  posterWidth: number;
  actions: boolean;
  signedIn: boolean;
  onOpen: (id: number) => void;
  onSave: (film: EditorialFilm) => void;
  onToggleWatched: (film: EditorialFilm) => void;
}

const FilmRow = memo(function FilmRow({ film, number, watched, saved, saving, busy, offers, services, posterWidth, actions, signedIn, onOpen, onSave, onToggleWatched }: FilmRowProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.row} testID={`editorial-film-${film.movieId}`}>
      <View style={styles.rail}>
        <AppText variant="caption" color={watched ? colors.success : colors.primary} style={styles.number}>
          {pad(number)}
        </AppText>
        <View style={[styles.railLine, { backgroundColor: colors.border }]} />
      </View>
      <LinkPressable
        href={`/movie/${film.movieId}`}
        accessibilityLabel={`${number}. ${film.title}${film.year ? `, ${film.year}` : ""}`}
        onPress={() => onOpen(film.movieId)}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.rowMain, hovered && { opacity: 0.85 }]}
      >
        <View style={{ width: posterWidth }}>
          <Poster path={film.posterPath} title={film.title} size="w185" />
        </View>
        <View style={styles.rowText}>
          {film.depicts ? (
            <AppText variant="eyebrow" color={colors.textMuted} numberOfLines={2}>
              {film.depicts}
            </AppText>
          ) : null}
          <AppText variant="heading">{film.title}</AppText>
          <AppText variant="caption">{[film.year, film.voteAverage ? `★ ${film.voteAverage.toFixed(1)}` : null].filter(Boolean).join(" · ")}</AppText>
          {film.note ? <AppText style={styles.note}>{film.note}</AppText> : null}
          <StreamingBadge offers={offers} services={services} />
          {watched ? (
            <AppText variant="caption" color={colors.success}>
              ✓ Seen
            </AppText>
          ) : null}
        </View>
      </LinkPressable>
      {actions ? (
        <View style={styles.actions}>
          <IconButton
            icon={saved ? "bookmark-added" : "bookmark-add"}
            label={saved ? `${film.title} is in your lists. Edit lists` : `Add ${film.title} to watchlist`}
            color={saved ? colors.primary : colors.text}
            disabled={saving}
            onPress={() => onSave(film)}
            testID={`editorial-save-${film.movieId}`}
          />
          {signedIn ? (
            <IconButton
              icon={watched ? "check-circle" : "radio-button-unchecked"}
              label={watched ? `Mark ${film.title} as not seen` : `Mark ${film.title} as seen`}
              color={watched ? colors.success : colors.textMuted}
              disabled={busy}
              onPress={() => onToggleWatched(film)}
              testID={`editorial-seen-${film.movieId}`}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  eyebrowRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  dek: { fontSize: 17, lineHeight: 26, maxWidth: 760 },
  signInRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, flexWrap: "wrap" },
  chapterHead: { gap: 6, paddingTop: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth },
  chapterNote: { fontSize: 15, lineHeight: 23, maxWidth: 760 },
  row: { flexDirection: "row", alignItems: "stretch", gap: spacing.sm },
  rail: { width: 30, alignItems: "center", paddingTop: 2 },
  number: { fontSize: 13 },
  railLine: { flex: 1, width: StyleSheet.hairlineWidth, marginTop: 6, minHeight: 12 },
  rowMain: { flex: 1, flexDirection: "row", gap: spacing.md, paddingBottom: spacing.lg },
  rowText: { flex: 1, gap: 4 },
  note: { maxWidth: 680, marginTop: 2 },
  actions: { alignItems: "center" },
});
