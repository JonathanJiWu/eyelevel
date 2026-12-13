import { MaterialIcons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter, useScrollToTop } from "expo-router";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance, type TextInputInstance } from "react-native";
import { AutoHideBar, BARS_SCROLL_THROTTLE, useHideBarsOnScroll } from "@/src/components/AutoHideBars";
import { EditorsChoiceStrip } from "@/src/components/editorial/EditorsChoiceStrip";
import { ActiveFilters } from "@/src/components/movies/ActiveFilters";
import { FilterSheet } from "@/src/components/movies/FilterSheet";
import { MovieCard } from "@/src/components/movies/MovieCard";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Container } from "@/src/components/ui/Layout";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { snapshotFromMovie } from "@/src/data/library";
import { builtInList } from "@/src/editorial/builtIn";
import { useAuth } from "@/src/context/AuthContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useSaveMovie } from "@/src/context/SaveMovieContext";
import { useSocial } from "@/src/context/SocialContext";
import { useTheme } from "@/src/context/ThemeContext";
import { useCurated } from "@/src/hooks/useCurated";
import { useFilterLabels } from "@/src/hooks/useFilterLabels";
import { useMovieFeed } from "@/src/hooks/useMovieFeed";
import { useFinePointer } from "@/src/hooks/usePointer";
import { useReferenceData } from "@/src/context/ReferenceDataContext";
import { useResponsive } from "@/src/hooks/useResponsive";
import { useProvidersLabel } from "@/src/hooks/useWatch";
import { participantFromSharedIndex, popularAmongFriends } from "@/src/lib/compare";
import {
  countActiveFilters,
  defaultFilters,
  FILTER_PARAM_NAMES,
  filtersToParams,
  hasActiveCriteria,
  parseFilters,
  personFilterLabel,
  sameFilters,
  type MovieFilters,
} from "@/src/lib/filters";
import { cleanSearchParams } from "@/src/lib/params";
import { onDiscoverReset } from "@/src/lib/navigation";
import { MIN_QUERY_LENGTH, SEARCH_SCAN_RESULTS } from "@/src/lib/search";
import { orList, titleCase } from "@/src/lib/text";
import { radius, spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";
import { shadow } from "@/src/theme/shadow";
import type { Lens, MovieSummary } from "@/src/types/movies";

const GAP = 12;
const NO_MOVIES: MovieSummary[] = [];
/** Order-independent key for a params object. */
function paramsKey(params: Record<string, string>): string {
  return JSON.stringify(Object.keys(params).sort().map((k) => [k, params[k]]));
}


export default function DiscoverScreen() {
  const rawParams = useLocalSearchParams<Record<string, string>>();
  const params = useMemo(() => cleanSearchParams(rawParams), [rawParams]);
  const router = useRouter();
  const { colors, hydrated } = useTheme();
  const { columns, contentWidth, isPhone } = useResponsive();
  const { lenses, loading: lensesLoading } = useCurated();
  const library = useLibrary();
  const { quickSave, savingId } = useSaveMovie();

  // Initial state is always the defaults so the statically rendered HTML and
  // the first client render match; URL params are applied right after mount.
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<MovieFilters>(defaultFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<TextInputInstance>(null);
  // Tapping the Discover tab again scrolls back to the top.
  const listRef = useRef<FlatList<MovieSummary>>(null);
  useScrollToTop(listRef);
  const searching = query.trim().length >= MIN_QUERY_LENGTH;
  const feed = useMovieFeed(query, filters);
  // On phones the header and this search bar slide away while scrolling down
  // (not while typing a search).
  const hideBarsOnScroll = useHideBarsOnScroll(focused || filtersOpen);

  // The logo starts Discover over: no search, no filters, back at the top.
  useEffect(
    () =>
      onDiscoverReset(() => {
        setInput("");
        setQuery("");
        setFilters(defaultFilters());
        setFocused(false);
        listRef.current?.scrollToOffset({ offset: 0, animated: false });
      }),
    [],
  );

  // Hand-picked lists used to be a Discover filter (?collection=…); they are
  // Editor's Choice lists now, so old links go to the list.
  const oldCollection = rawParams.collection;
  useEffect(() => {
    if (typeof oldCollection === "string" && builtInList(oldCollection)) {
      router.replace({ pathname: "/editors-choice/[slug]", params: { slug: oldCollection } });
    }
  }, [oldCollection, router]);

  // Debounce typing (no request per keystroke).
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input), 350);
    return () => clearTimeout(timer);
  }, [input]);

  // Two-way sync with the URL (shareable searches, refresh, back/forward).
  const current = useRef({ query, filters });
  useLayoutEffect(() => {
    current.current = { query, filters };
  });
  const lastUrlKey = useRef<string | null>(null);
  const skipNextUrlWrite = useRef(false);
  const urlKey = paramsKey(params);

  useEffect(() => {
    // URL -> state, unless this URL is the one we just wrote ourselves.
    if (lastUrlKey.current === urlKey) return;
    lastUrlKey.current = urlKey;
    const fromUrl = parseFilters(params);
    const q = params.q ?? "";
    const changed = !sameFilters(current.current.filters, fromUrl) || current.current.query.trim() !== q.trim();
    if (!changed) return;
    skipNextUrlWrite.current = true;
    setFilters(fromUrl);
    setInput(q);
    setQuery(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlKey]);

  useEffect(() => {
    // state -> URL (skipped once after applying the URL, when state is stale).
    if (skipNextUrlWrite.current) {
      skipNextUrlWrite.current = false;
      return;
    }
    const wanted: Record<string, string> = { ...(query.trim() ? { q: query.trim() } : {}), ...filtersToParams(filters) };
    const key = paramsKey(wanted);
    if (key === urlKey) return;
    lastUrlKey.current = key;
    const next: Record<string, string | undefined> = { q: undefined };
    for (const name of FILTER_PARAM_NAMES) next[name] = undefined;
    router.setParams({ ...next, ...wanted });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, filters]);

  const numColumns = columns(150, 7);
  const tileWidth = Math.floor((contentWidth - GAP * (numColumns - 1)) / numColumns);
  // Until the page has hydrated it is laid out for the static HTML's default
  // window size, and once the real size changes the number of columns the
  // grid is rebuilt (a FlatList can't change columns in place). Films that
  // arrived first would jump and be swapped out from under a click, so they,
  // and the links above them, wait in placeholders of the same size until the
  // real size is known.
  const movies = hydrated ? feed.movies : NO_MOVIES;
  const activeCount = countActiveFilters(filters);

  const suggestions = focused && input.trim().length >= MIN_QUERY_LENGTH && input === query && feed.status === "ready" ? feed.movies.slice(0, 6) : [];

  const openMovie = useCallback((id: number) => router.push({ pathname: "/movie/[id]", params: { id: String(id) } }), [router]);

  const renderItem = useCallback(
    ({ item }: { item: MovieSummary }) => (
      <MovieCard
        movie={item}
        width={tileWidth}
        onPress={() => openMovie(item.id)}
        saved={library.isSaved(item.id)}
        busy={savingId === item.id}
        onQuickAdd={() => quickSave(snapshotFromMovie(item))}
      />
    ),
    [tileWidth, openMovie, library, savingId, quickSave],
  );

  const labels = useFilterLabels(filters);
  const activeLens = useMemo(() => lenses.find((l) => sameFilters(parseFilters(l.params), filters)) ?? null, [lenses, filters]);
  // One facet on its own (e.g. a link from a movie page) gets its own heading.
  const single = countActiveFilters(filters) === 1 && filters.sort === "relevance";
  const { countryName } = useReferenceData();
  const providersLabel = useProvidersLabel(filters);
  const [eyebrow, title] = searching
    ? ["Search", `Results for “${query.trim()}”`]
    : activeLens
      ? ["Lens", activeLens.title]
      : single && filters.people.length === 1
        ? ["Filmography", personFilterLabel(filters.people[0], labels.person(filters.people[0].id))]
        : single && filters.keywords.length === 1 && labels.keyword(filters.keywords[0])
          ? ["Theme", titleCase(labels.keyword(filters.keywords[0])!)]
          : single && filters.companies.length === 1 && labels.company(filters.companies[0])
            ? ["Studio", labels.company(filters.companies[0])!]
            : single && filters.countries.length
              ? ["World cinema", `Made in ${orList(filters.countries.map((c) => countryName(c) ?? c), "countries")}`]
              : single && providersLabel
                ? ["Streaming tonight", providersLabel]
                : hasActiveCriteria(filters)
                ? ["Programme", "Your selection"]
                : ["Tonight’s programme", "Now showing"];

  const header = (
    <View style={{ gap: spacing.md, paddingBottom: spacing.md }}>
      {!searching && !hasActiveCriteria(filters) ? <EditorsChoiceStrip /> : null}
      {!searching ? (
        <LensRow
          lenses={lenses}
          loading={lensesLoading || !hydrated}
          active={activeLens?.id ?? null}
          onSelect={(lens) => setFilters(lens.id === activeLens?.id ? defaultFilters() : parseFilters(lens.params))}
        />
      ) : null}
      {hydrated && !searching && !hasActiveCriteria(filters) ? <FriendsAreSaving width={tileWidth} onOpen={openMovie} /> : null}
      <View style={{ gap: 2, marginTop: spacing.sm }}>
        <AppText variant="eyebrow">{eyebrow}</AppText>
        <View style={styles.titleRow}>
          <AppText variant="display" accessibilityRole="header" style={{ flex: 1, fontSize: isPhone ? 32 : 40, lineHeight: isPhone ? 36 : 44 }} numberOfLines={2}>
            {title}
          </AppText>
          {hydrated && feed.status === "ready" && feed.totalResults > 0 ? (
            <AppText variant="caption" testID="result-count">
              {feed.meta?.estimatedTotal ? "about " : ""}
              {feed.totalResults.toLocaleString()} {feed.totalResults === 1 ? "film" : "films"}
            </AppText>
          ) : null}
        </View>
        {!searching && activeLens ? <AppText variant="muted">{activeLens.blurb}</AppText> : null}
      </View>
      {feed.meta?.fuzzy ? <Notice>Few exact matches for “{query.trim()}”, so we included close spellings.</Notice> : null}
      {feed.meta?.truncated && feed.meta.mode === "search" ? (
        <AppText variant="caption" testID="search-truncated">
          Filtering the {SEARCH_SCAN_RESULTS.toLocaleString()} best matches for this search. Try a more specific title for more.
        </AppText>
      ) : null}
    </View>
  );

  const empty =
    !hydrated || feed.status === "loading" ? (
      <View style={styles.skeletonGrid}>
        {Array.from({ length: numColumns * 2 }, (_, i) => (
          <View key={i} style={{ width: tileWidth, gap: 6 }}>
            <Skeleton height={(tileWidth * 3) / 2} />
            <Skeleton height={12} width="80%" />
          </View>
        ))}
      </View>
    ) : feed.status === "error" ? (
      <ErrorState message={feed.error ?? undefined} onRetry={feed.retry} />
    ) : (
      <EmptyState
        icon="search-off"
        title={searching ? "No films match your search" : "No films match these filters"}
        message={activeCount ? "Try removing a filter or widening the year range." : "Check the spelling or try a different title."}
        actionLabel={activeCount ? "Clear filters" : undefined}
        onAction={activeCount ? () => setFilters({ ...filters, ...parseFilters({}), sort: filters.sort }) : undefined}
        testID="discover-empty"
      />
    );

  const footer =
    movies.length === 0 ? undefined : feed.loadingMore ? (
      <View style={styles.footer}>
        <ActivityIndicator color={colors.primary} />
      </View>
    ) : feed.loadMoreError ? (
      <View style={styles.footer}>
        <AppText variant="muted">{feed.loadMoreError}</AppText>
        <Button title="Retry" size="sm" variant="secondary" onPress={feed.retry} />
      </View>
    ) : !feed.hasMore ? (
      <View style={styles.footer}>
        <AppText variant="eyebrow" testID="end-of-results" accessibilityLabel="You've reached the end.">
          — Fin —
        </AppText>
      </View>
    ) : (
      <View style={styles.footer}>
        <Button title="Show more films" variant="secondary" size="sm" onPress={feed.loadMore} testID="load-more" />
      </View>
    );

  // Tall screens: if the loaded movies don't fill the viewport there is
  // nothing to scroll, so keep loading pages until they do.
  const [listHeight, setListHeight] = useState(0);
  // Content height together with the number of movies it was measured for:
  // a measurement of the loading skeleton (or of fewer movies) must not
  // trigger loading another page.
  const [content, setContent] = useState({ height: 0, count: -1 });
  const contentHeight = content.count === feed.movies.length ? content.height : 0;
  useEffect(() => {
    if (feed.status !== "ready" || !feed.hasMore || feed.loadingMore || feed.loadMoreError) return;
    if (listHeight > 0 && contentHeight > 0 && contentHeight < listHeight + 200) feed.loadMore();
  }, [feed, listHeight, contentHeight]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AutoHideBar containerStyle={{ zIndex: 10 }} style={[styles.searchArea, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <Container>
          <View style={styles.searchRow}>
            <View style={{ flex: 1 }}>
              <TextField
                ref={inputRef}
                value={input}
                onChangeText={setInput}
                placeholder="Search movies by title…"
                icon="search"
                onClear={() => setInput("")}
                returnKeyType="search"
                autoCorrect={false}
                autoCapitalize="none"
                accessibilityLabel="Search movies"
                onFocus={() => setFocused(true)}
                onBlur={() => setTimeout(() => setFocused(false), 150)}
                onSubmitEditing={() => {
                  setFocused(false);
                  inputRef.current?.blur();
                }}
                testID="search-input"
              />
            </View>
            <Button
              title={activeCount ? `Filters (${activeCount})` : "Filters"}
              icon="tune"
              variant={activeCount ? "primary" : "secondary"}
              onPress={() => setFiltersOpen(true)}
              testID="open-filters"
            />
          </View>
          <ActiveFilters filters={filters} onChange={setFilters} />
          {suggestions.length ? (
            <View style={[styles.suggestions, { backgroundColor: colors.surface, borderColor: colors.border }]} testID="search-suggestions">
              {suggestions.map((m) => (
                <Pressable
                  key={m.id}
                  accessibilityRole="link"
                  onPress={() => {
                    setFocused(false);
                    openMovie(m.id);
                  }}
                  style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.suggestion, (hovered || pressed) && { backgroundColor: colors.primarySoft }]}
                >
                  <MaterialIcons name="movie" size={18} color={colors.textMuted} />
                  <AppText numberOfLines={1} style={{ flex: 1 }}>
                    {m.title}
                  </AppText>
                  <AppText variant="caption">{m.year ?? ""}</AppText>
                </Pressable>
              ))}
            </View>
          ) : null}
        </Container>
      </AutoHideBar>
      <FlatList
        ref={listRef}
        key={`grid-${numColumns}`}
        testID="movie-grid"
        data={movies}
        keyExtractor={(m) => String(m.id)}
        renderItem={renderItem}
        numColumns={numColumns}
        columnWrapperStyle={numColumns > 1 ? { gap: GAP } : undefined}
        contentContainerStyle={[styles.listContent, { width: contentWidth }]}
        style={{ flex: 1 }}
        ItemSeparatorComponent={() => <View style={{ height: spacing.lg }} />}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        // Ignore end-reached events until the list has been measured with the
        // current movies: right after a page arrives FlatList still holds the
        // loading skeleton's (shorter) content size and would fire at once.
        onEndReached={() => {
          if (content.count === feed.movies.length) feed.loadMore();
        }}
        onEndReachedThreshold={0.6}
        // FlatList's onEndReached can miss on web; also check the distance to
        // the end on every scroll (loadMore ignores duplicate calls).
        onScroll={(e) => {
          hideBarsOnScroll?.(e);
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
          if (contentSize.height - (contentOffset.y + layoutMeasurement.height) < layoutMeasurement.height * 0.6) feed.loadMore();
        }}
        scrollEventThrottle={BARS_SCROLL_THROTTLE}
        // Only big changes matter for filling the screen. Ignoring small ones
        // (such as the top bars sliding away) avoids re-rendering on every frame.
        onLayout={(e) => {
          const height = e.nativeEvent.layout.height;
          setListHeight((previous) => (previous > 0 && Math.abs(height - previous) < 250 ? previous : height));
        }}
        onContentSizeChange={(_w, h) => setContent({ height: h, count: movies.length })}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={numColumns * 4}
        windowSize={7}
        removeClippedSubviews={false}
      />
      <FilterSheet visible={filtersOpen} filters={filters} onApply={setFilters} onClose={() => setFiltersOpen(false)} />
    </View>
  );
}

const LENS_WIDTH = 178;
const LENS_GAP = 10;
/**
 * Every lens is as tall as the tallest can be (border, padding, eyebrow, two
 * lines of title and two of blurb), so the row's height is known before the
 * lenses arrive.
 */
const LENS_HEIGHT = 2 + 24 + 14 + 4 + 2 * 26 + 4 + 2 * 16;

/**
 * Curated one-tap presets ("lenses"), styled like a festival programme. The
 * row scrolls sideways; with a mouse (no swipe), arrows at its ends scroll
 * it a page at a time. Until the lenses arrive, empty ones hold their place,
 * so the films below don't jump when they do.
 */
function LensRow({ lenses, loading, active, onSelect }: { lenses: Lens[]; loading: boolean; active: string | null; onSelect: (lens: Lens) => void }) {
  const { colors } = useTheme();
  const finePointer = useFinePointer();
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Where the row is scrolled to, how wide it shows and how wide its lenses are.
  const [view, setView] = useState({ x: 0, width: 0, content: 0 });
  const measure = useCallback(
    (patch: Partial<typeof view>) =>
      setView((current) => {
        const next = { ...current, ...patch };
        return next.x === current.x && next.width === current.width && next.content === current.content ? current : next;
      }),
    [],
  );
  if (loading) {
    return (
      <View style={{ gap: spacing.sm, marginTop: spacing.sm }} testID="lenses-loading" aria-hidden>
        <AppText variant="eyebrow">Lenses</AppText>
        <View style={styles.lensPlaceholders}>
          {Array.from({ length: 8 }, (_, i) => (
            <View key={i} style={[styles.lens, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <Skeleton height={10} width={48} />
              <Skeleton height={18} width="80%" style={{ marginTop: 6 }} />
              <Skeleton height={10} width="65%" style={{ marginTop: 10 }} />
            </View>
          ))}
        </View>
      </View>
    );
  }
  if (!lenses.length) return null;
  const maxX = Math.max(0, view.content - view.width);
  const canGoBack = view.x > 1;
  const canGoForward = maxX - view.x > 1;
  /** A page of lenses at a time, keeping the last one in view for context. */
  const scrollBy = (direction: -1 | 1) => {
    const step = Math.max(LENS_WIDTH + LENS_GAP, view.width - (LENS_WIDTH + LENS_GAP));
    scrollRef.current?.scrollTo({ x: Math.min(maxX, Math.max(0, view.x + direction * step)), animated: true });
  };
  return (
    <View style={{ gap: spacing.sm, marginTop: spacing.sm }} testID="lens-row">
      <AppText variant="eyebrow">Lenses</AppText>
      <View>
        {finePointer && canGoBack ? <ScrollArrow direction="back" onPress={() => scrollBy(-1)} /> : null}
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: LENS_GAP, paddingVertical: 2 }}
          onScroll={(e) => measure({ x: e.nativeEvent.contentOffset.x })}
          scrollEventThrottle={32}
          onLayout={(e) => measure({ width: e.nativeEvent.layout.width })}
          onContentSizeChange={(width) => measure({ content: width })}
          testID="lenses"
        >
          {lenses.map((lens, i) => {
            const on = lens.id === active;
            return (
              <Pressable
                key={lens.id}
                testID={`lens-${lens.id}`}
                accessibilityRole="button"
                aria-selected={on}
                accessibilityLabel={`${lens.title}: ${lens.blurb}`}
                onPress={() => onSelect(lens)}
                style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => [
                  styles.lens,
                  {
                    borderColor: on ? colors.primary : colors.border,
                    backgroundColor: on ? colors.primarySoft : hovered ? colors.surfaceAlt : colors.surface,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <AppText variant="eyebrow" color={on ? colors.primary : colors.textMuted}>
                  {`No. ${String(i + 1).padStart(2, "0")}`}
                </AppText>
                <AppText style={[styles.lensTitle, { color: colors.textStrong }]} numberOfLines={2}>
                  {lens.title}
                </AppText>
                <AppText variant="caption" numberOfLines={2}>
                  {lens.blurb}
                </AppText>
              </Pressable>
            );
          })}
        </ScrollView>
        {finePointer && canGoForward ? <ScrollArrow direction="forward" onPress={() => scrollBy(1)} /> : null}
      </View>
    </View>
  );
}

/** A round button over one end of a sideways row that scrolls it. */
function ScrollArrow({ direction, onPress }: { direction: "back" | "forward"; onPress: () => void }) {
  const { colors } = useTheme();
  const back = direction === "back";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={back ? "Scroll back to earlier lenses" : "Scroll to more lenses"}
      onPress={onPress}
      testID={back ? "lenses-back" : "lenses-forward"}
      style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => [
        styles.scrollArrow,
        back ? { left: -10 } : { right: -10 },
        { backgroundColor: hovered ? colors.surfaceAlt : colors.surface, borderColor: colors.border, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <MaterialIcons name={back ? "chevron-left" : "chevron-right"} size={26} color={colors.textStrong} />
    </Pressable>
  );
}

/** Horizontal row of movies saved by friends (most-saved first). */
function FriendsAreSaving({ width, onOpen }: { width: number; onOpen: (id: number) => void }) {
  const { user } = useAuth();
  const { friends } = useSocial();
  const library = useLibrary();
  const { quickSave } = useSaveMovie();
  const movies = useMemo(() => {
    const participants = friends.filter((f) => f.index).map((f) => participantFromSharedIndex(f.uid, f.profile?.displayName ?? "Friend", f.index));
    return popularAmongFriends(participants, 1).slice(0, 15);
  }, [friends]);
  if (!user || movies.length === 0) return null;
  const tile = Math.min(width, 150);
  return (
    <View style={{ gap: spacing.sm }} testID="friends-saving">
      <AppText variant="eyebrow">From your friends</AppText>
      <AppText variant="title" accessibilityRole="header">
        Your friends want to watch
      </AppText>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: GAP }}>
        {movies.map((m) => (
          <MovieCard
            key={m.movieId}
            width={tile}
            movie={{ id: m.movieId, title: m.title, posterPath: m.posterPath, year: m.year }}
            onPress={() => onOpen(m.movieId)}
            saved={library.isSaved(m.movieId)}
            onQuickAdd={() =>
              quickSave({ movieId: m.movieId, title: m.title, posterPath: m.posterPath, releaseDate: null, year: m.year, genreIds: [], voteAverage: 0, originalLanguage: null })
            }
            footnote={`${m.savedBy.length} friend${m.savedBy.length === 1 ? "" : "s"}`}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  searchArea: { paddingTop: spacing.md, paddingBottom: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  searchRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: 4 },
  suggestions: {
    position: "absolute",
    top: 52,
    left: spacing.lg,
    right: spacing.lg,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 4,
    zIndex: 20,
    ...shadow("lg"),
  },
  suggestion: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10 },
  titleRow: { flexDirection: "row", alignItems: "baseline", gap: 12 },
  lens: { width: LENS_WIDTH, minHeight: LENS_HEIGHT, padding: 12, borderWidth: 1, borderRadius: radius.md, gap: 4 },
  // Same height as the real row (a ScrollView with this padding).
  lensPlaceholders: { flexDirection: "row", gap: LENS_GAP, paddingVertical: 2, overflow: "hidden" },
  lensTitle: { fontFamily: fonts.display, fontSize: 22, lineHeight: 26 },
  scrollArrow: {
    position: "absolute",
    top: "50%",
    marginTop: -20,
    zIndex: 1,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    ...shadow("md"),
  },
  listContent: { alignSelf: "center", paddingBottom: 48 },
  skeletonGrid: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  footer: { paddingVertical: 24, alignItems: "center", gap: 10 },
});
