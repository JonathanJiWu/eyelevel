import MaterialIcons from "@/src/components/ui/icons";
import { LinearGradient } from "expo-linear-gradient";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { BARS_SCROLL_THROTTLE, useHideBarsOnScroll } from "@/src/components/AutoHideBars";
import { FriendReviews, MyFilmLogs } from "@/src/components/diary/FilmDiary";
import { TMDB_NOTICE } from "@/src/components/TmdbCredit";
import { HalfStarRating, LikeHeart } from "@/src/components/diary/Stars";
import { MovieCard } from "@/src/components/movies/MovieCard";
import { Poster } from "@/src/components/movies/Poster";
import { SaveButton } from "@/src/components/movies/SaveButton";
import { WhereToWatch } from "@/src/components/movies/WhereToWatch";
import { TrailerPlayer } from "@/src/components/trailers/TrailerPlayer";
import { AppText } from "@/src/components/ui/AppText";
import { AvatarStack } from "@/src/components/ui/Avatar";
import { Button, ExternalLinkButton } from "@/src/components/ui/Button";
import { Chip, ChipRow } from "@/src/components/ui/Chip";
import { Container, SectionHeader } from "@/src/components/ui/Layout";
import { LinkPressable, TextLink } from "@/src/components/ui/LinkPressable";
import { ErrorState, LoadingState } from "@/src/components/ui/States";
import { snapshotFromMovie } from "@/src/data/library";
import { useAuth } from "@/src/context/AuthContext";
import { useDiary } from "@/src/context/DiaryContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useReferenceData } from "@/src/context/ReferenceDataContext";
import { useSaveMovie } from "@/src/context/SaveMovieContext";
import { useSocial } from "@/src/context/SocialContext";
import { useTheme } from "@/src/context/ThemeContext";
import { rememberLabel } from "@/src/hooks/useFilterLabels";
import { useResponsive } from "@/src/hooks/useResponsive";
import { ApiError, moviesApi } from "@/src/lib/api";
import { friendlyError } from "@/src/lib/errors";
import { CERTIFICATIONS, maxYear, MIN_YEAR } from "@/src/lib/filters";
import { tmdbImage } from "@/src/lib/images";
import { discoverHref, useTabNavigation } from "@/src/lib/navigation";
import { ratingWords, starText } from "@/src/lib/ratings";
import { MAX_GROUP } from "@/src/lib/together";
import { formatRuntime, titleCase } from "@/src/lib/text";
import { radius, spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";
import type { CrewCredit, MovieDetails } from "@/src/types/movies";

const CREDIT_TITLES: Record<CrewCredit["role"], string> = {
  director: "Directed by",
  writer: "Written by",
  cinematography: "Cinematography",
  composer: "Music by",
  editor: "Edited by",
};

function formatMoney(value: number | null) {
  if (!value) return null;
  return value >= 1_000_000 ? `$${(value / 1_000_000).toFixed(value >= 100_000_000 ? 0 : 1)}M` : `$${value.toLocaleString()}`;
}

function formatDate(date: string | null) {
  if (!date) return null;
  const d = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

export default function MovieScreen() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = Number(rawId);
  const valid = Number.isInteger(id) && id > 0;
  const router = useRouter();
  const { openDiscover, showTab } = useTabNavigation();
  const { colors, hydrated } = useTheme();
  const { isWide, columns, pageWidth, width } = useResponsive();
  const { user, waitForAuth } = useAuth();
  const library = useLibrary();
  const social = useSocial();
  const { openPicker, quickSave, savingId } = useSaveMovie();
  const diary = useDiary();
  const { toast } = useFeedback();
  const { languageName, countryName } = useReferenceData();
  const [movie, setMovie] = useState<MovieDetails | null>(null);
  const [error, setError] = useState<{ message: string; notFound: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<"watched" | "rating" | "like" | null>(null);
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const hideBarsOnScroll = useHideBarsOnScroll();

  useEffect(() => {
    if (!valid || typeof window === "undefined") return;
    const controller = new AbortController();
    setMovie(null);
    setError(null);
    moviesApi
      .details(id, controller.signal)
      .then(setMovie)
      .catch((e) => {
        if (controller.signal.aborted || e?.name === "AbortError") return;
        setError({ message: friendlyError(e, "We couldn't load this movie."), notFound: e instanceof ApiError && e.status === 404 });
      });
    return () => controller.abort();
  }, [id, valid, attempt]);

  // Statically rendered HTML for /movie/[id] is a template (the id is only
  // known in the browser), so render the loading state until hydrated.
  if (!hydrated) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <LoadingState label="Loading movie…" />
      </View>
    );
  }
  if (!valid) {
    return <ErrorState title="Movie not found" message="That link doesn't point to a valid movie." />;
  }
  if (error) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <Stack.Screen options={{ title: error.notFound ? "Not found" : "Movie" }} />
        <ErrorState
          title={error.notFound ? "Movie not found" : "Couldn't load this movie"}
          message={error.notFound ? "It may have been removed from the movie database." : error.message}
          onRetry={error.notFound ? undefined : () => setAttempt((n) => n + 1)}
        />
      </View>
    );
  }
  if (!movie) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <LoadingState label="Loading movie…" />
      </View>
    );
  }

  const snapshot = snapshotFromMovie(movie);
  const entry = library.entryFor(movie.id);
  const savedLists = (entry?.listIds ?? []).map((lid) => library.lists.find((l) => l.id === lid)).filter((l) => l !== undefined);
  const friendSaves = user ? social.friendsWhoSaved(movie.id) : [];
  // Friends with it on a list want to see it: plan it with them in Watch together.
  const wanters = friendSaves.filter((s) => s.listNames.length > 0).slice(0, MAX_GROUP);
  const backdrop = tmdbImage(movie.backdropPath, "w1280");
  // Year, age rating and language open Discover filtered to match; the length doesn't.
  const language = movie.originalLanguage ? languageName(movie.originalLanguage) : undefined;
  const facts: { key: string; label: string; params?: Record<string, string>; description?: string }[] = [];
  if (movie.year) {
    const year = String(movie.year);
    const known = movie.year >= MIN_YEAR && movie.year <= maxYear();
    facts.push({ key: "year", label: year, ...(known ? { params: { yearFrom: year, yearTo: year }, description: `More films from ${year}` } : {}) });
  }
  if (movie.certification) {
    const known = (CERTIFICATIONS as readonly string[]).includes(movie.certification);
    facts.push({ key: "rating", label: movie.certification, ...(known ? { params: { certification: movie.certification }, description: `More films rated ${movie.certification}` } : {}) });
  }
  const runtime = formatRuntime(movie.runtime);
  if (runtime) facts.push({ key: "runtime", label: runtime });
  if (movie.originalLanguage && language) {
    const code = /^[a-z]{2}$/.test(movie.originalLanguage) ? movie.originalLanguage : null;
    facts.push({ key: "language", label: language, ...(code ? { params: { language: code }, description: `More films in ${language}` } : {}) });
  }
  // A 300 px column from 900 px; below, 120 px beside the title.
  const posterWidth = isWide ? 300 : 120;
  // CinemaScope frame (2.39:1) for the backdrop, fading into the page.
  const backdropHeight = Math.round(Math.min(width / 2.39, 480));
  const origins = movie.originCountries
    .map((code) => ({ code: code.toUpperCase(), name: countryName(code) }))
    .filter((c): c is { code: string; name: string } => Boolean(c.name))
    .slice(0, 2);

  /** Browse with one filter set (people, theme, studio…), from this page. */
  const browse = openDiscover;
  const openPerson = (id: number, name: string, role: string) => {
    rememberLabel("people", id, name);
    browse({ people: `${id}-${role}` });
  };
  const recColumns = columns(140, 6, pageWidth);
  const recWidth = Math.floor((pageWidth - 12 * (recColumns - 1)) / recColumns);

  const requireUser = async () => {
    if (!(await waitForAuth())) {
      router.push({ pathname: "/login", params: { redirect: `/movie/${movie.id}` } });
      return false;
    }
    return true;
  };

  const toggleWatched = async () => {
    if (!(await requireUser())) return;
    setBusy("watched");
    try {
      await library.setWatched(snapshot, !entry?.watched);
      toast(entry?.watched ? "Marked as not watched" : "Marked as watched");
    } catch (e) {
      toast(friendlyError(e), { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  const rate = async (value: number | null) => {
    if (!(await requireUser())) return;
    setBusy("rating");
    try {
      await library.setRating(snapshot, value);
      toast(value ? `Rated ${ratingWords(value)}` : "Rating cleared");
    } catch (e) {
      toast(friendlyError(e), { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  const toggleLike = async () => {
    if (!(await requireUser())) return;
    setBusy("like");
    try {
      const liked = !entry?.liked;
      await library.setLiked(snapshot, liked);
      toast(liked ? `Liked “${movie.title}”` : "Like removed");
    } catch (e) {
      toast(friendlyError(e), { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  const poster = (
    <View testID="movie-poster" style={{ width: posterWidth }}>
      <Poster path={movie.posterPath} title={movie.title} size="w500" />
    </View>
  );

  // The country, the title and the facts: beside the poster on phones.
  const head = (
    <View style={{ gap: spacing.md }}>
      <View style={{ gap: 8 }}>
        {origins.length ? (
          <AppText variant="eyebrow" testID="movie-origin">
            {origins.map((c, i) => (
              <React.Fragment key={c.code}>
                {i ? " / " : ""}
                {/^[A-Z]{2}$/.test(c.code) ? (
                  <TextLink
                    href={discoverHref({ country: c.code })}
                    onPress={() => browse({ country: c.code })}
                    accessibilityLabel={`More films from ${c.name}`}
                    testID={`movie-country-${c.code}`}
                  >
                    {c.name}
                  </TextLink>
                ) : (
                  c.name
                )}
              </React.Fragment>
            ))}
          </AppText>
        ) : null}
        <AppText variant="display" testID="movie-title" style={isWide ? { fontSize: 54, lineHeight: 58 } : { fontSize: 30, lineHeight: 34 }}>
          {movie.title}
        </AppText>
        {movie.originalTitle ? <AppText style={[styles.italic, { color: colors.textMuted }]}>{movie.originalTitle}</AppText> : null}
      </View>
      <AppText variant="caption" style={styles.facts} testID="movie-facts">
        {facts.map((f, i) => (
          <React.Fragment key={f.key}>
            {i ? "  ·  " : ""}
            {f.params ? (
              <TextLink href={discoverHref(f.params)} onPress={() => browse(f.params!)} accessibilityLabel={f.description} testID={`movie-fact-${f.key}`}>
                {f.label}
              </TextLink>
            ) : (
              f.label
            )}
          </React.Fragment>
        ))}
      </AppText>
    </View>
  );

  const body = (
    <>
      {movie.tagline ? <AppText style={[styles.italic, { color: colors.text }]}>“{movie.tagline}”</AppText> : null}
      <View style={styles.scoreRow}>
        <MaterialIcons name="star" size={18} color={colors.star} />
        <AppText style={[styles.score, { color: colors.textStrong }]}>{movie.voteAverage ? movie.voteAverage.toFixed(1) : "—"}</AppText>
        <AppText variant="caption">
          /10 on TMDB{movie.voteCount ? ` · ${movie.voteCount.toLocaleString()} votes` : ""}
        </AppText>
      </View>
      {movie.genres.length ? (
        <ChipRow>
          {movie.genres.map((g) => (
            <Chip
              key={g.id}
              label={g.name}
              href={discoverHref({ genres: String(g.id) })}
              onPress={() => browse({ genres: String(g.id) })}
              testID={`movie-genre-${g.id}`}
            />
          ))}
        </ChipRow>
      ) : null}

      <View style={styles.actions} testID="film-actions">
        <SaveButton
          snapshot={snapshot}
          lists={savedLists}
          loading={savingId === movie.id}
          onQuickSave={() => quickSave(snapshot)}
          onOpenPicker={() => openPicker(snapshot)}
        />
        <Button
          title={entry?.watched ? "Watched" : "Mark watched"}
          icon={entry?.watched ? "check-circle" : "radio-button-unchecked"}
          variant="secondary"
          loading={busy === "watched"}
          onPress={toggleWatched}
          testID="toggle-watched"
        />
        {/* Every film: the layer looks the trailer up when pressed (TMDB, then a YouTube search). */}
        <Button title="Watch trailer" icon="play-circle-outline" variant="secondary" onPress={() => setTrailerOpen(true)} />
      </View>

      <View style={[styles.yours, { borderColor: colors.border }]} testID="your-film">
        <View style={{ gap: 4 }}>
          <AppText variant="label">{entry?.rating ? `Your rating · ${ratingWords(entry.rating)}` : "Your rating"}</AppText>
          <HalfStarRating value={entry?.rating ?? null} onChange={rate} disabled={busy === "rating"} />
        </View>
        <View style={{ gap: 4, alignItems: "center" }}>
          <AppText variant="label">{entry?.liked ? "Liked" : "Like"}</AppText>
          <LikeHeart liked={entry?.liked ?? false} onToggle={toggleLike} disabled={busy === "like"} testID="like-film" label={entry?.liked ? "Unlike this film" : "Like this film"} />
        </View>
        <Button title="Log or review" icon="edit-calendar" variant="secondary" onPress={() => diary.openLog(snapshot)} testID="log-film" style={{ marginLeft: "auto" }} />
      </View>

      {user ? <MyFilmLogs movieId={movie.id} /> : null}

      <WhereToWatch movieId={movie.id} title={movie.title} />

      {friendSaves.length ? (
        <View testID="friends-section">
          <SectionHeader title="Friends" />
          <View testID="friends-who-saved" style={styles.friendsSaved}>
            <View style={styles.friendsHeader}>
              <AvatarStack people={friendSaves.map((s) => ({ name: s.friend.profile?.displayName ?? "Friend", color: s.friend.profile?.avatarColor }))} />
              <AppText variant="subtitle" style={{ flex: 1 }}>
                {friendSaves.length === 1 ? "1 friend has this" : `${friendSaves.length} friends have this`}
              </AppText>
            </View>
            {friendSaves.map((s) => (
              <AppText key={s.friend.uid} variant="muted">
                <AppText variant="label">
                  <TextLink
                    href={`/user/${encodeURIComponent(s.friend.uid)}`}
                    onPress={() => router.push({ pathname: "/user/[uid]", params: { uid: s.friend.uid } })}
                    testID={`friend-saved-${s.friend.uid}`}
                  >
                    {s.friend.profile?.displayName ?? "Friend"}
                  </TextLink>
                </AppText>
                {s.listNames.length ? ` · in ${s.listNames.join(", ")}` : ""}
                {s.watched ? " · watched" : ""}
                {s.rating ? ` · rated ${starText(s.rating)}` : ""}
              </AppText>
            ))}
            {wanters.length ? (
              <View style={styles.friendsAction}>
                <Button
                  title={wanters.length === 1 ? `Watch together with ${wanters[0].friend.profile?.displayName ?? "your friend"}` : "Watch together with them"}
                  icon="join-inner"
                  variant="secondary"
                  onPress={() => showTab("/together", { with: wanters.map((s) => s.friend.uid).join(",") })}
                  testID="friends-saved-together"
                />
              </View>
            ) : null}
          </View>
          <FriendReviews movieId={movie.id} />
        </View>
      ) : user ? (
        <FriendReviews movieId={movie.id} heading />
      ) : null}

      <View>
        <SectionHeader title="About" />
        {movie.overview ? <AppText style={{ fontSize: 16, lineHeight: 25 }}>{movie.overview}</AppText> : <AppText variant="muted">No overview available.</AppText>}
      </View>

      {movie.crew.length ? (
        <View style={styles.credits} testID="credits">
          {(Object.keys(CREDIT_TITLES) as CrewCredit["role"][]).map((role) => {
            const people = movie.crew.filter((c) => c.role === role);
            if (!people.length) return null;
            return (
              <View key={role} style={styles.credit}>
                <AppText variant="eyebrow">{CREDIT_TITLES[role]}</AppText>
                {people.map((p) => (
                  <CreditLink
                    key={p.id}
                    label={p.name}
                    href={discoverHref({ people: `${p.id}-${role}` })}
                    accessibilityLabel={`${p.name}: films ${CREDIT_TITLES[role].toLowerCase()} them`}
                    onPress={() => openPerson(p.id, p.name, role)}
                    testID={`credit-${role}-${p.id}`}
                  />
                ))}
              </View>
            );
          })}
        </View>
      ) : null}

      {movie.keywords.length ? (
        <View style={{ gap: 8 }}>
          <AppText variant="label" color={colors.textMuted}>
            Themes
          </AppText>
          <ChipRow>
            {movie.keywords.map((k) => (
              <Chip
                key={k.id}
                label={titleCase(k.name)}
                href={discoverHref({ keywords: String(k.id) })}
                onPress={() => {
                  rememberLabel("keywords", k.id, k.name);
                  browse({ keywords: String(k.id) });
                }}
                testID={`movie-theme-${k.id}`}
              />
            ))}
          </ChipRow>
        </View>
      ) : null}

      {movie.companies.length ? (
        <View style={{ gap: 4 }}>
          <AppText variant="label" color={colors.textMuted}>
            Studios
          </AppText>
          <View style={styles.linkRow}>
            {movie.companies.map((c) => (
              <CreditLink
                key={c.id}
                small
                label={c.name}
                href={discoverHref({ companies: String(c.id) })}
                accessibilityLabel={`More films from ${c.name}`}
                onPress={() => {
                  rememberLabel("companies", c.id, c.name);
                  browse({ companies: String(c.id) });
                }}
                testID={`movie-studio-${c.id}`}
              />
            ))}
          </View>
        </View>
      ) : null}

      <View>
        <Pressable
          testID="movie-details-toggle"
          accessibilityRole="button"
          aria-expanded={detailsOpen}
          onPress={() => setDetailsOpen((open) => !open)}
          style={({ pressed }: { pressed: boolean }) => [styles.detailsToggle, { borderColor: colors.border, opacity: pressed ? 0.7 : 1 }]}
        >
          <AppText variant="subtitle" style={{ flex: 1 }}>
            Details
          </AppText>
          {/* "Expand less" turned over when closed: the font has no down chevron. */}
          <MaterialIcons name="expand-less" size={22} color={colors.text} style={{ transform: [{ rotate: detailsOpen ? "0deg" : "180deg" }] }} />
        </Pressable>
        {detailsOpen ? (
          <View testID="movie-details" style={{ gap: spacing.md, paddingTop: spacing.sm }}>
            <View style={styles.factsGrid}>
              <Fact label="Released" value={formatDate(movie.releaseDate)} />
              <Fact label="Status" value={movie.status} />
              <Fact label="Languages" value={movie.spokenLanguages.join(", ")} />
              <Fact label="Countries" value={movie.productionCountries.join(", ")} />
              <Fact label="Budget" value={formatMoney(movie.budget)} />
              <Fact label="Box office" value={formatMoney(movie.revenue)} />
            </View>
            {movie.imdbId ? (
              <ExternalLinkButton title="IMDb" icon="open-in-new" variant="quiet" url={`https://www.imdb.com/title/${movie.imdbId}/`} style={{ alignSelf: "flex-start" }} />
            ) : null}
          </View>
        ) : null}
      </View>
    </>
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ paddingBottom: 48 }}
      onScroll={hideBarsOnScroll}
      scrollEventThrottle={BARS_SCROLL_THROTTLE}
      testID="movie-detail"
    >
      <Stack.Screen options={{ title: movie.title }} />
      {backdrop ? (
        <View style={[styles.backdropWrap, { height: backdropHeight }]}>
          <Image source={{ uri: backdrop }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
          <LinearGradient
            colors={[`${colors.background}33`, `${colors.background}00`, `${colors.background}D9`, colors.background]}
            locations={[0, 0.35, 0.8, 1]}
            style={StyleSheet.absoluteFill}
          />
        </View>
      ) : null}
      <Container style={{ marginTop: backdrop ? -Math.min(120, backdropHeight * 0.35) : spacing.lg }}>
        {isWide ? (
          <View style={[styles.hero, { flexDirection: "row", alignItems: "flex-start", gap: spacing.xl }]}>
            {poster}
            <View
              style={{ flex: 1, gap: spacing.md, marginTop: backdrop ? 120 : 0 }} // spacing-ok: clears the backdrop the page rises into
            >
              {head}
              {body}
            </View>
          </View>
        ) : (
          <View style={styles.hero}>
            <View style={styles.phoneHead}>
              {poster}
              <View style={{ flex: 1, minWidth: 0 }}>{head}</View>
            </View>
            <View style={{ gap: spacing.md }}>{body}</View>
          </View>
        )}

        {movie.cast.length ? (
          <View style={styles.section}>
            <SectionHeader title="Cast" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
              {movie.cast.map((c) => (
                <LinkPressable
                  key={c.id}
                  href={discoverHref({ people: `${c.id}-cast` })}
                  style={({ pressed }) => ({ width: 96, opacity: pressed ? 0.8 : 1 })}
                  accessibilityLabel={`${c.name}${c.character ? ` as ${c.character}` : ""}: films starring them`}
                  onPress={() => openPerson(c.id, c.name, "cast")}
                  testID={`cast-${c.id}`}
                >
                  <View style={[styles.castPhoto, { backgroundColor: colors.posterFallback, borderColor: colors.border }]}>
                    {c.profilePath ? (
                      <Image source={{ uri: tmdbImage(c.profilePath, "w185")! }} style={StyleSheet.absoluteFill} accessibilityLabel={c.name} />
                    ) : (
                      <MaterialIcons name="person" size={36} color={colors.textMuted} />
                    )}
                  </View>
                  <AppText variant="label" numberOfLines={2} style={{ marginTop: 8 }}>
                    {c.name}
                  </AppText>
                  {c.character ? (
                    <AppText variant="caption" numberOfLines={2}>
                      {c.character}
                    </AppText>
                  ) : null}
                </LinkPressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {movie.recommendations.length ? (
          <View style={styles.section}>
            <SectionHeader title="More like this" />
            <View style={styles.recGrid}>
              {movie.recommendations.slice(0, recColumns * 2).map((m) => (
                <MovieCard
                  key={m.id}
                  movie={m}
                  width={recWidth}
                  onPress={() => router.push({ pathname: "/movie/[id]", params: { id: String(m.id) } })}
                  saved={library.isSaved(m.id)}
                  busy={savingId === m.id}
                  onQuickAdd={() => quickSave(snapshotFromMovie(m))}
                />
              ))}
            </View>
          </View>
        ) : null}
        <AppText variant="muted" style={{ marginTop: spacing.xl }}>
          Movie data and images from TMDB. {TMDB_NOTICE}
        </AppText>
      </Container>
      <TrailerPlayer
        film={trailerOpen ? { id: movie.id, title: movie.title, year: movie.year, vimeoKey: movie.trailer?.site === "Vimeo" ? movie.trailer.key : null } : null}
        onClose={() => setTrailerOpen(false)}
      />
    </ScrollView>
  );
}

function Fact({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <View style={styles.fact}>
      <AppText variant="eyebrow">{label}</AppText>
      <AppText variant="label">{value}</AppText>
    </View>
  );
}

/** A name in the credits that opens the matching filmography / filter: at least 44 × 44, its box the target (the web ignores hitSlop). */
function CreditLink({
  label,
  href,
  onPress,
  accessibilityLabel,
  testID,
  small,
}: {
  label: string;
  href: string;
  onPress: () => void;
  accessibilityLabel: string;
  testID?: string;
  small?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <LinkPressable href={href} accessibilityLabel={accessibilityLabel} onPress={onPress} testID={testID} style={styles.creditLink}>
      {({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => (
        <AppText
          style={[
            small ? styles.creditSmall : styles.creditName,
            { color: hovered || pressed ? colors.primary : colors.textStrong, textDecorationLine: hovered ? "underline" : "none" },
          ]}
        >
          {label}
        </AppText>
      )}
    </LinkPressable>
  );
}

const styles = StyleSheet.create({
  backdropWrap: { width: "100%", overflow: "hidden" },
  hero: { gap: spacing.lg },
  phoneHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing.lg },
  italic: { fontFamily: fonts.displayItalic, fontSize: 21, lineHeight: 27 },
  facts: { textTransform: "uppercase", letterSpacing: 1.2, fontSize: 12.5 },
  scoreRow: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  score: { fontFamily: fonts.display, fontSize: 30, lineHeight: 32 },
  credits: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.xl, rowGap: spacing.md, paddingVertical: spacing.sm },
  credit: { minWidth: 150, gap: 4 },
  creditLink: { minWidth: 44, minHeight: 44, justifyContent: "center" },
  creditName: { fontFamily: fonts.display, fontSize: 21, lineHeight: 26 },
  creditSmall: { fontFamily: fonts.sansSemiBold, fontSize: 14, lineHeight: 20 },
  linkRow: { flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 4 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  // 12 between its parts, so the stars, the heart (44 wide) and Log or review share a line on a 412 px phone.
  yours: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-end",
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  friendsSaved: { gap: spacing.sm, marginBottom: spacing.md },
  friendsHeader: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  friendsAction: { flexDirection: "row", flexWrap: "wrap" },
  detailsToggle: { flexDirection: "row", alignItems: "center", minHeight: 44, borderTopWidth: StyleSheet.hairlineWidth },
  factsGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  fact: { minWidth: 140, flexGrow: 1, flexBasis: 160, gap: 4 },
  section: { marginTop: spacing.xxl },
  castPhoto: { width: 96, height: 128, borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  recGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
});
