import MaterialIcons from "@/src/components/ui/icons";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import type { BottomTabNavigationProp } from "expo-router/tabs";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent, type TextInputInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TAB_HEADER_HEIGHT } from "@/src/components/AppChrome";
import { AutoHideBar, BARS_SCROLL_THROTTLE, useHideBarsOnScroll, useShowBars } from "@/src/components/AutoHideBars";
import { EditorsChoiceStrip } from "@/src/components/editorial/EditorsChoiceStrip";
import { ActiveFilters } from "@/src/components/movies/ActiveFilters";
import { DiscoverHeading } from "@/src/components/movies/DiscoverHeading";
import { ExploreDeck } from "@/src/components/movies/ExploreDeck";
import { FilterSheet } from "@/src/components/movies/FilterSheet";
import { LensRow } from "@/src/components/movies/LensRow";
import { MovieCard } from "@/src/components/movies/MovieCard";
import { SwipeHero } from "@/src/components/swipe/SwipeHero";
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
import { useExplore } from "@/src/hooks/useExplore";
import { useFilterLabels } from "@/src/hooks/useFilterLabels";
import { useMovieFeed } from "@/src/hooks/useMovieFeed";
import { useReferenceData } from "@/src/context/ReferenceDataContext";
import { usePublishedProgramme } from "@/src/hooks/useProgramme";
import { useResponsive } from "@/src/hooks/useResponsive";
import { completeSnapshot } from "@/src/hooks/useTogether";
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
import { onDiscoverReset, useTabNavigation } from "@/src/lib/navigation";
import { liveLenses, programmeHeading } from "@/src/lib/programme";
import { MIN_QUERY_LENGTH, SEARCH_SCAN_RESULTS } from "@/src/lib/search";
import { TAP_AFTER_SCROLL_MS } from "@/src/lib/swipeGesture";
import { orList, titleCase } from "@/src/lib/text";
import { namesLabel } from "@/src/lib/together";
import { radius, spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";
import { shadow } from "@/src/theme/shadow";
import type { MovieSummary } from "@/src/types/movies";

const GAP = 12;
const NO_MOVIES: MovieSummary[] = [];

/** The height of the deck's buttons and the space round them, under the card. */
const DECK_CHROME = 150;
const SEARCH_PLACEHOLDER = "Search movies by title…";

/** Discover's two ways to show films: one at a time to swipe (the default), or a grid. */
type DiscoverView = "cards" | "grid";
/** Order-independent key for a params object. */
function paramsKey(params: Record<string, string>): string {
  return JSON.stringify(Object.keys(params).sort().map((k) => [k, params[k]]));
}


export default function DiscoverScreen() {
  const rawParams = useLocalSearchParams<Record<string, string>>();
  const params = useMemo(() => cleanSearchParams(rawParams), [rawParams]);
  const router = useRouter();
  const { colors, hydrated } = useTheme();
  const { columns, contentWidth, width: windowWidth, height: windowHeight, isPhone } = useResponsive();
  const insets = useSafeAreaInsets();
  const curated = useCurated();
  // The editors' published programme sets the heading and the lenses; without
  // one, Discover shows its built-in heading and lenses.
  const programme = usePublishedProgramme();
  const published = programme.programme;
  const lenses = useMemo(() => (published ? liveLenses(published.lenses) : curated.lenses), [published, curated.lenses]);
  const lensesLoading = !programme.ready || (!published && curated.loading);
  const library = useLibrary();
  const { quickSave, savingId } = useSaveMovie();
  const explore = useExplore();
  const { user, initializing } = useAuth();
  // The cards wait for your library, so films you've saved aren't dealt.
  const cardsReady = hydrated && !initializing && (!user || library.ready);

  // Initial state is always the defaults so the statically rendered HTML and
  // the first client render match; URL params are applied right after mount.
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<MovieFilters>(defaultFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [view, setView] = useState<DiscoverView>("cards");
  const inputRef = useRef<TextInputInstance>(null);
  const listRef = useRef<FlatList<MovieSummary>>(null);
  const searching = query.trim().length >= MIN_QUERY_LENGTH;
  // A search shows its results as a grid.
  const showGrid = searching || view === "grid";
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
        setView("cards");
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

  // Undo is for the swipes on screen: new films (a search, a lens, a filter) start afresh.
  const { forget } = explore;
  useEffect(() => forget(), [forget, query, filters]);

  // Debounce typing (no request per keystroke).
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input), 350);
    return () => clearTimeout(timer);
  }, [input]);

  // Cards or grid, from the switch beside the search box or a second tap on
  // the Discover tab (which, during a search, goes back to the top instead).
  const chooseView = useCallback((next: DiscoverView) => {
    if (next === "cards") {
      setInput("");
      setQuery("");
    }
    setView(next);
  }, []);
  // The switch is drawn in both views, so the one pressed unmounts with its view. A keyboard user's focus would drop to
  // the top of the page (WCAG 2.4.3): when the switch changes the view, focus goes to the same choice in the switch that
  // replaces it. Other ways of changing view (a link, the tab, Search movies) move no focus here.
  const switchChoices = useRef<Partial<Record<DiscoverView, ViewSwitchChoice | null>>>({});
  const focusSwitchChoice = useRef<DiscoverView | null>(null);
  const chooseViewFromSwitch = useCallback(
    (next: DiscoverView) => {
      focusSwitchChoice.current = next !== (showGrid ? "grid" : "cards") ? next : null;
      chooseView(next);
    },
    [chooseView, showGrid],
  );
  const onTabPress = useRef(() => undefined as void);
  useLayoutEffect(() => {
    onTabPress.current = () => {
      if (searching) listRef.current?.scrollToOffset({ offset: 0, animated: true });
      else chooseView(view === "grid" ? "cards" : "grid");
    };
  });
  const navigation = useNavigation<BottomTabNavigationProp<Record<string, object | undefined>>>();
  useEffect(
    () =>
      navigation.addListener("tabPress", () => {
        if (navigation.isFocused()) onTabPress.current();
      }),
    [navigation],
  );

  // Over the cards the title bar floats (TabHeader), see-through, and the page
  // leaves it room at the top; over the grid it keeps its own place.
  const headerTransparent = view === "cards" && !searching;
  useLayoutEffect(() => {
    navigation.setOptions({ headerTransparent });
  }, [navigation, headerTransparent]);
  const headerRoom = headerTransparent ? insets.top + TAB_HEADER_HEIGHT : 0;

  // Two-way sync with the URL (shareable searches, refresh, back/forward).
  const current = useRef({ query, filters, view });
  useLayoutEffect(() => {
    current.current = { query, filters, view };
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
    const viewFromUrl: DiscoverView = params.view === "grid" ? "grid" : "cards";
    const changed = !sameFilters(current.current.filters, fromUrl) || current.current.query.trim() !== q.trim() || current.current.view !== viewFromUrl;
    if (!changed) return;
    skipNextUrlWrite.current = true;
    setFilters(fromUrl);
    setInput(q);
    setQuery(q);
    setView(viewFromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlKey]);

  useEffect(() => {
    // state -> URL (skipped once after applying the URL, when state is stale).
    if (skipNextUrlWrite.current) {
      skipNextUrlWrite.current = false;
      return;
    }
    const wanted: Record<string, string> = { ...(query.trim() ? { q: query.trim() } : {}), ...filtersToParams(filters), ...(view === "grid" ? { view } : {}) };
    const key = paramsKey(wanted);
    if (key === urlKey) return;
    lastUrlKey.current = key;
    const next: Record<string, string | undefined> = { q: undefined, view: undefined };
    for (const name of FILTER_PARAM_NAMES) next[name] = undefined;
    router.setParams({ ...next, ...wanted });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, filters, view]);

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
  const heading = programmeHeading(published);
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
                : [heading.eyebrow, heading.title];
  // The films before any search or filter: the programme's own heading and note.
  const atHome = !searching && !hasActiveCriteria(filters);
  const note = searching ? null : activeLens ? activeLens.blurb : atHome ? heading.note : null;

  const header = (
    <View style={{ gap: spacing.md, paddingBottom: spacing.md }}>
      {atHome ? <SwipeHero posters={movies.slice(0, 3).map((m) => m.posterPath)} /> : null}
      {atHome ? <EditorsChoiceStrip /> : null}
      {!searching ? (
        <LensRow
          lenses={lenses}
          loading={lensesLoading || !hydrated}
          active={activeLens?.id ?? null}
          onSelect={(lens) => setFilters(lens.id === activeLens?.id ? defaultFilters() : parseFilters(lens.params))}
        />
      ) : null}
      {hydrated && atHome ? <FriendsAreSaving width={tileWidth} onOpen={openMovie} /> : null}
      <DiscoverHeading
        eyebrow={eyebrow}
        title={title}
        note={note}
        pending={atHome && !programme.ready}
        aside={
          hydrated && feed.status === "ready" && feed.totalResults > 0 ? (
            <AppText variant="caption" testID="result-count">
              {feed.meta?.estimatedTotal ? "about " : ""}
              {feed.totalResults.toLocaleString()} {feed.totalResults === 1 ? "film" : "films"}
            </AppText>
          ) : null
        }
      />
      {feed.meta?.fuzzy ? <Notice>Few exact matches for “{query.trim()}”, so we included close spellings.</Notice> : null}
      {feed.meta?.truncated && feed.meta.mode === "search" ? (
        <AppText variant="caption" testID="search-truncated">
          Filtering the {SEARCH_SCAN_RESULTS.toLocaleString()} best matches for this search. Try a more specific title for more.
        </AppText>
      ) : null}
    </View>
  );

  const clearFilters = () => setFilters({ ...filters, ...parseFilters({}), sort: filters.sort });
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
        onAction={activeCount ? clearFilters : undefined}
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

  // The search field, the cards/grid switch and Filters, with the filters in force under them. Over
  // the cards (`inCards`) the row sits under the deck, with a button that looks like the field in its
  // place: pressing it opens the grid, where the field is at the top with the cursor in it.
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusTopField = useRef(false);
  const openSearch = () => {
    focusTopField.current = true;
    chooseView("grid");
  };
  // The cards and the grid each start with the top bars in view. Scrolled down to the search under
  // the cards, they've slid away, and the grid keeps the path (?view=grid), so nothing else would
  // bring them back in the app: the grid would open with no title bar and its field out of sight
  // (on the web, focus moving into the field does).
  const showBars = useShowBars();
  useLayoutEffect(() => {
    showBars();
  }, [showGrid, showBars]);
  useLayoutEffect(() => {
    if (!showGrid || !focusTopField.current) return;
    focusTopField.current = false;
    inputRef.current?.focus();
  }, [showGrid]);
  useLayoutEffect(() => {
    const choice = focusSwitchChoice.current;
    focusSwitchChoice.current = null;
    if (choice) switchChoices.current[choice]?.focus?.();
  }, [showGrid]);
  const searchRow = (inCards: boolean) => (
    <>
      <View style={styles.searchRow}>
        <View style={{ flex: 1 }}>
          {inCards ? (
            <SearchButton value={input} onPress={openSearch} />
          ) : (
            <TextField
              ref={inputRef}
              value={input}
              onChangeText={setInput}
              placeholder={SEARCH_PLACEHOLDER}
              icon="search"
              onClear={() => setInput("")}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              accessibilityLabel="Search movies"
              onFocus={() => {
                if (blurTimer.current) clearTimeout(blurTimer.current);
                setFocused(true);
              }}
              onBlur={() => {
                blurTimer.current = setTimeout(() => setFocused(false), 150);
              }}
              onSubmitEditing={() => {
                setFocused(false);
                inputRef.current?.blur();
              }}
              testID="search-input"
            />
          )}
        </View>
        <ViewSwitch value={showGrid ? "grid" : "cards"} onChange={chooseViewFromSwitch} choices={switchChoices} />
        <Button
          title={activeCount ? `Filters (${activeCount})` : "Filters"}
          icon="tune"
          variant={activeCount ? "primary" : "secondary"}
          onPress={() => setFiltersOpen(true)}
          testID="open-filters"
        />
      </View>
      <ActiveFilters filters={filters} onChange={setFilters} />
      {!inCards && suggestions.length ? (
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
    </>
  );

  // The cards: the lenses right above the deck, as big as the screen allows
  // (on phones, edge to edge), and the rest of the front page under it.
  const [cardsHeight, setCardsHeight] = useState(0);
  const [aboveDeck, setAboveDeck] = useState(0);
  // When the cards last moved: a touch that comes down on the card while the page scrolls (or just
  // after) stops the scroll, and isn't a tap that opens the film. In the app the scroll view takes
  // that touch itself; on the web the card keeps it, so the deck asks.
  const cardsMoved = useRef({ y: 0, at: 0 });
  const onCardsScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { y } = event.nativeEvent.contentOffset;
    if (y !== cardsMoved.current.y) cardsMoved.current = { y, at: Date.now() };
    hideBarsOnScroll?.(event);
  };
  const canTapCard = useCallback(() => Date.now() - cardsMoved.current.at >= TAP_AFTER_SCROLL_MS, []);
  const cardsViewport = cardsHeight || Math.max(0, windowHeight - 200);
  const cards = (
    <View style={{ gap: spacing.md, paddingBottom: spacing.md }}>
      {/* No heading between them: the lens row shows which lens is on. */}
      <View onLayout={(e) => setAboveDeck(Math.round(e.nativeEvent.layout.height))}>
        <LensRow
          lenses={lenses}
          loading={lensesLoading || !hydrated}
          active={activeLens?.id ?? null}
          onSelect={(lens) => setFilters(lens.id === activeLens?.id ? defaultFilters() : parseFilters(lens.params))}
          compact
        />
      </View>
      <ExploreDeck
        explore={explore}
        feed={feed}
        movies={movies}
        ready={cardsReady}
        width={contentWidth}
        bleed={isPhone ? (windowWidth - contentWidth) / 2 : 0}
        // What's left under the title bar's room and the lenses, less the gap, the buttons and the line under them.
        maxHeight={cardsViewport - headerRoom - (aboveDeck || 48) - DECK_CHROME}
        filtered={hasActiveCriteria(filters)}
        onClearFilters={clearFilters}
        onShowGrid={() => chooseView("grid")}
        onOpen={openMovie}
        canTap={canTapCard}
      />
      {searchRow(true)}
      {atHome ? <SwipeHero posters={movies.slice(0, 3).map((m) => m.posterPath)} /> : null}
      {atHome ? <EditorsChoiceStrip /> : null}
      {hydrated && atHome ? <FriendsAreSaving width={tileWidth} onOpen={openMovie} /> : null}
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
      {/* The grid keeps the search bar at the top, sliding away with the title bar; over the cards it sits under the deck. */}
      {showGrid ? (
        <AutoHideBar
          containerStyle={{ zIndex: 10 }}
          style={[styles.searchArea, { backgroundColor: colors.background, borderBottomColor: colors.border }]}
        >
          <Container>{searchRow(false)}</Container>
        </AutoHideBar>
      ) : null}
      {showGrid ? null : (
        <ScrollView
          testID="discover-cards"
          style={{ flex: 1 }}
          // The floating title bar's room at the top: the lenses start just under it.
          contentContainerStyle={[styles.listContent, { width: contentWidth, paddingTop: headerRoom }]}
          onScroll={onCardsScroll}
          scrollEventThrottle={BARS_SCROLL_THROTTLE}
          // As for the grid: the top bars sliding away don't resize the card.
          onLayout={(e) => {
            const height = e.nativeEvent.layout.height;
            setCardsHeight((previous) => (previous > 0 && Math.abs(height - previous) < 250 ? previous : height));
          }}
          keyboardShouldPersistTaps="handled"
        >
          {cards}
        </ScrollView>
      )}
      {showGrid ? (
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
      ) : null}
      <FilterSheet visible={filtersOpen} filters={filters} onApply={setFilters} onClose={() => setFiltersOpen(false)} />
    </View>
  );
}

/**
 * The search field's stand-in over the cards: a button that looks like the field. Pressing it (a tap,
 * a click, Enter or Space) opens the grid with the field at the top and the cursor in it. A field here
 * would vanish mid-typing when the search turned the cards into the grid, and focusing it must not
 * switch the view by itself: Tab goes through it to the switch and Filters.
 */
function SearchButton({ value, onPress }: { value: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Search movies"
      onPress={onPress}
      testID="open-search"
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.searchButton,
        { backgroundColor: colors.input, borderColor: hovered ? colors.primary : colors.border },
      ]}
    >
      <MaterialIcons name="search" size={20} color={colors.textMuted} style={{ marginRight: 8 }} />
      <AppText numberOfLines={1} color={value ? colors.text : colors.textMuted} style={styles.searchButtonText}>
        {value || SEARCH_PLACEHOLDER}
      </AppText>
    </Pressable>
  );
}

const VIEWS: { value: DiscoverView; icon: React.ComponentProps<typeof MaterialIcons>["name"]; label: string }[] = [
  { value: "cards", icon: "style", label: "Swipe cards" },
  { value: "grid", icon: "grid-view", label: "Grid" },
];

type ViewSwitchChoice = { focus?: () => void };

/** Cards or grid. Tapping the Discover tab again switches too. `choices` collects the choices' elements, to focus one. */
function ViewSwitch({
  value,
  onChange,
  choices,
}: {
  value: DiscoverView;
  onChange: (view: DiscoverView) => void;
  choices: React.MutableRefObject<Partial<Record<DiscoverView, ViewSwitchChoice | null>>>;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.viewSwitch, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
      accessibilityRole="radiogroup"
      accessibilityLabel="Show films as"
      testID="discover-view"
    >
      {VIEWS.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            ref={(element: ViewSwitchChoice | null) => {
              choices.current[option.value] = element;
            }}
            accessibilityRole="radio"
            aria-checked={active}
            accessibilityLabel={option.label}
            onPress={() => onChange(option.value)}
            testID={`discover-view-${option.value}`}
            style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.viewOption,
              { backgroundColor: active ? colors.primary : hovered ? colors.primarySoft : "transparent" },
            ]}
          >
            <MaterialIcons name={option.icon} size={20} color={active ? colors.primaryText : colors.textMuted} />
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Films your friends want (most-wanted first), with who wants each and a way
 * into Watch together, where they're matched against your own lists.
 */
function FriendsAreSaving({ width, onOpen }: { width: number; onOpen: (id: number) => void }) {
  const { user } = useAuth();
  const { friends } = useSocial();
  const library = useLibrary();
  const { quickSave, savingId } = useSaveMovie();
  const { colors } = useTheme();
  const { showTab } = useTabNavigation();
  const names = useMemo(() => new Map(friends.map((f) => [f.uid, f.profile?.displayName ?? "Friend"])), [friends]);
  const movies = useMemo(() => {
    const participants = friends.filter((f) => f.index).map((f) => participantFromSharedIndex(f.uid, f.profile?.displayName ?? "Friend", f.index));
    return popularAmongFriends(participants, 1).slice(0, 15);
  }, [friends]);
  if (!user || movies.length === 0) return null;
  const tile = Math.min(width, 150);
  return (
    <View style={{ gap: spacing.sm }} testID="friends-saving">
      <View style={styles.friendsHead}>
        <View style={{ flex: 1, minWidth: 200, gap: 2 }}>
          <AppText variant="eyebrow">From your friends</AppText>
          <AppText variant="title" accessibilityRole="header">
            Your friends want to watch
          </AppText>
        </View>
        <Button
          title="Find films you all want"
          icon="join-inner"
          size="sm"
          variant="ghost"
          onPress={() => showTab("/together")}
          testID="friends-saving-together"
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: GAP }}>
        {movies.map((m) => (
          <MovieCard
            key={m.movieId}
            width={tile}
            movie={{ id: m.movieId, title: m.title, posterPath: m.posterPath, year: m.year }}
            onPress={() => onOpen(m.movieId)}
            saved={library.isSaved(m.movieId)}
            busy={savingId === m.movieId}
            onQuickAdd={async () =>
              quickSave(
                // Friends' lists keep only the basics; look up the rest first.
                await completeSnapshot({
                  movieId: m.movieId,
                  title: m.title,
                  posterPath: m.posterPath,
                  releaseDate: null,
                  year: m.year,
                  genreIds: [],
                  voteAverage: 0,
                  originalLanguage: null,
                }),
              )
            }
            footnote={`${namesLabel(m.savedBy.map((uid) => names.get(uid) ?? "Friend"))} ${m.savedBy.length === 1 ? "wants" : "want"} it`}
          />
        ))}
      </ScrollView>
      <AppText variant="caption" style={{ color: colors.textMuted }}>
        Save the ones you like too, and they show up in Watch together as films you both want.
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  searchArea: { paddingTop: spacing.md, paddingBottom: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  searchRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: 4 },
  // As TextField's field looks.
  searchButton: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 12, minHeight: 46 },
  searchButtonText: { flex: 1, minWidth: 0, fontFamily: fonts.sans, fontSize: 16, lineHeight: 22 },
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
  listContent: { alignSelf: "center", paddingBottom: 48 },
  skeletonGrid: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  footer: { paddingVertical: 24, alignItems: "center", gap: 10 },
  friendsHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: spacing.sm },
  viewSwitch: { flexDirection: "row", borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, padding: 3, gap: 2 },
  viewOption: { width: 38, height: 34, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
});
