import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { RequireAccount } from "@/src/components/AppChrome";
import { ActiveFilters } from "@/src/components/movies/ActiveFilters";
import { FilterSheet } from "@/src/components/movies/FilterSheet";
import { MovieCard } from "@/src/components/movies/MovieCard";
import { StreamingBadge } from "@/src/components/movies/StreamingBadge";
import { FindFriends } from "@/src/components/social/FindFriends";
import { PickCard } from "@/src/components/together/PickCard";
import { TogetherPitch } from "@/src/components/together/TogetherPitch";
import { AppText } from "@/src/components/ui/AppText";
import { AvatarStack } from "@/src/components/ui/Avatar";
import { Button } from "@/src/components/ui/Button";
import { Chip, ChipRow, Segmented } from "@/src/components/ui/Chip";
import { Card, ScrollScreen } from "@/src/components/ui/Layout";
import { EmptyState, ErrorState, LoadingState, Notice, Skeleton } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useSaveMovie } from "@/src/context/SaveMovieContext";
import { useSocial, type FriendInfo } from "@/src/context/SocialContext";
import { useStreaming } from "@/src/context/StreamingContext";
import { useTheme } from "@/src/context/ThemeContext";
import { snapshotFromMovie } from "@/src/data/library";
import { useResponsive } from "@/src/hooks/useResponsive";
import { completeSnapshot, useFilmFacts, useFilmographies, useFilmOffers, useGroupRecommendations, useRecentGroups } from "@/src/hooks/useTogether";
import { participantFromLibrary, participantFromSharedIndex, sharedSavedCount } from "@/src/lib/compare";
import {
  countActiveFilters,
  DEFAULT_WATCH_REGION,
  defaultFilters,
  FILTER_PARAM_NAMES,
  filtersToParams,
  needsMovieFacts,
  needsWatchLookup,
  parseFilters,
  sameFilters,
  type MovieFilters,
  type SortKey,
} from "@/src/lib/filters";
import { cleanSearchParams } from "@/src/lib/params";
import { starText } from "@/src/lib/ratings";
import { formatRuntime } from "@/src/lib/text";
import {
  buildGroup,
  compareFilms,
  filterFilms,
  filtersNeedFacts,
  groupLabel,
  matchesSuggestion,
  matchScore,
  MAX_GROUP,
  namesLabel,
  newToGroup,
  pickForUs,
  recommendationSeeds,
  sortNeedsFacts,
  TOGETHER_VIEWS,
  viewCounts,
  viewFilms,
  viewLabel,
  type FilmLookups,
  type Group,
  type GroupFilm,
  type TogetherView,
} from "@/src/lib/together";
import { spacing } from "@/src/theme/colors";
import type { FilmFacts } from "@/src/types/movies";

const GAP = 12;
/** Cards shown at first, and added by "Show more". */
const PAGE = 30;
const SUGGESTIONS_PAGE = 12;
/** Most films checked against filters that need lookups: the ones most of the group want. */
const MAX_CHECKED = 1500;
/** In a group, "relevance" means the films more of you want. */
const SORT_LABELS: Partial<Record<SortKey, string>> = { relevance: "Most wanted" };
const NO_FACTS = new Map<number, FilmFacts | null>();
const NO_SEEDS: number[] = [];

const isView = (value: unknown): value is TogetherView => TOGETHER_VIEWS.includes(value as TogetherView);
const displayName = (friend: FriendInfo | undefined) => friend?.profile?.displayName ?? "Friend";
/** Whether a friend's shared index has any films to match. */
const sharesFilms = (friend: FriendInfo) => Object.keys(friend.index?.movies ?? {}).length > 0;

/** Order-independent key for a params object. */
function paramsKey(params: Record<string, string>): string {
  return JSON.stringify(
    Object.keys(params)
      .sort()
      .map((k) => [k, params[k]]),
  );
}

export default function TogetherScreen() {
  return (
    <ScrollScreen testID="together-screen">
      <RequireAccount
        icon="groups"
        title="Watch together"
        message="Sign in to find the films you and your friends all want to watch."
        signedOut={<TogetherPitch />}
      >
        <TogetherContent />
      </RequireAccount>
    </ScrollScreen>
  );
}

function TogetherContent() {
  const { user, profile } = useAuth();
  const uid = user?.uid ?? "";
  const social = useSocial();
  const library = useLibrary();
  const streaming = useStreaming();
  const { quickSave, savingId } = useSaveMovie();
  const router = useRouter();
  const { colors } = useTheme();
  const { columns, pageWidth } = useResponsive();
  const rawParams = useLocalSearchParams<Record<string, string>>();
  const params = useMemo(() => cleanSearchParams(rawParams), [rawParams]);
  const urlKey = paramsKey(params);
  const recent = useRecentGroups(uid || null);

  // Who's watching: null until decided (from the link, the last group or the best match).
  const [selected, setSelected] = useState<string[] | null>(null);
  const [view, setView] = useState<TogetherView>("all");
  const [filters, setFilters] = useState<MovieFilters>(defaultFilters);
  const [hideSeen, setHideSeen] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [shownSuggestions, setShownSuggestions] = useState(SUGGESTIONS_PAGE);
  const [pickId, setPickId] = useState<number | null>(null);

  // Two-way sync with the URL (shareable, refresh, back/forward, links from other screens).
  const current = useRef({ selected, view, filters, hideSeen });
  useLayoutEffect(() => {
    current.current = { selected, view, filters, hideSeen };
  });
  const lastUrlKey = useRef<string | null>(null);
  const skipNextUrlWrite = useRef(false);

  useEffect(() => {
    // URL -> state, unless this URL is the one we just wrote ourselves.
    if (lastUrlKey.current === urlKey) return;
    lastUrlKey.current = urlKey;
    const now = current.current;
    const nextSelected = params.with ? Array.from(new Set(params.with.split(",").filter(Boolean))).slice(0, MAX_GROUP) : now.selected;
    const nextView = isView(params.view) ? params.view : "all";
    const nextHideSeen = params.seen !== "show";
    const nextFilters = parseFilters(params);
    const changed =
      (nextSelected ?? []).join(",") !== (now.selected ?? []).join(",") ||
      (nextSelected === null) !== (now.selected === null) ||
      nextView !== now.view ||
      nextHideSeen !== now.hideSeen ||
      !sameFilters(nextFilters, now.filters);
    if (!changed) return;
    skipNextUrlWrite.current = true;
    setSelected(nextSelected);
    setView(nextView);
    setHideSeen(nextHideSeen);
    setFilters(nextFilters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlKey]);

  useEffect(() => {
    // state -> URL (skipped once after applying the URL, when state is stale).
    if (skipNextUrlWrite.current) {
      skipNextUrlWrite.current = false;
      return;
    }
    if (selected === null) return;
    const wanted: Record<string, string> = {
      ...(selected.length ? { with: selected.join(",") } : {}),
      ...(view !== "all" ? { view } : {}),
      ...(hideSeen ? {} : { seen: "show" }),
      ...filtersToParams(filters),
    };
    const key = paramsKey(wanted);
    if (key === urlKey) return;
    lastUrlKey.current = key;
    const cleared: Record<string, string | undefined> = { with: undefined, view: undefined, seen: undefined };
    for (const name of FILTER_PARAM_NAMES) cleared[name] = undefined;
    router.setParams({ ...cleared, ...wanted });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, view, hideSeen, filters]);

  const friendsById = useMemo(() => new Map(social.friends.map((f) => [f.uid, f])), [social.friends]);

  // Without a link: the group picked last time, else the friend you share the most films with.
  useEffect(() => {
    if (selected !== null || params.with || !social.ready || !recent.loaded) return;
    const remembered = recent.groups.map((g) => g.filter((id) => friendsById.has(id))).find((g) => g.length);
    if (remembered) {
      setSelected(remembered);
      return;
    }
    if (!social.friends.length) {
      setSelected([]);
      return;
    }
    if (!library.ready || social.friends.some((f) => !f.indexLoaded)) return;
    const me = participantFromLibrary(uid, "You", library.library, library.lists);
    let best = social.friends[0];
    let bestCount = -1;
    for (const friend of social.friends) {
      const count = sharedSavedCount(me, participantFromSharedIndex(friend.uid, displayName(friend), friend.index));
      if (count > bestCount) [best, bestCount] = [friend, count];
    }
    setSelected([best.uid]);
  }, [selected, params.with, social.ready, social.friends, recent.loaded, recent.groups, friendsById, library.ready, library.library, library.lists, uid]);

  const chosen = useMemo(() => (selected ?? []).map((id) => friendsById.get(id)).filter((f): f is FriendInfo => !!f), [selected, friendsById]);
  const chosenKey = chosen.map((f) => f.uid).join(",");
  const chosenIds = useMemo(() => new Set(chosen.map((f) => f.uid)), [chosen]);
  const indexesLoading = chosen.some((f) => !f.indexLoaded);
  // Friends who haven't shared any films have nothing to match: they're left
  // out (and the screen says so) rather than emptying "all want".
  const matched = useMemo(() => chosen.filter(sharesFilms), [chosen]);
  const unshared = chosen.filter((f) => f.indexLoaded && !sharesFilms(f));
  const friendNames = matched.map((f) => displayName(f));
  const pair = matched.length === 1;

  // Remember the group as soon as it's used (a film picked, opened or saved
  // for it), or once it has stayed the group for a moment.
  const { remember } = recent;
  const rememberChosen = useCallback(() => {
    if (chosenKey) remember(chosenKey.split(","));
  }, [chosenKey, remember]);
  useEffect(() => {
    if (!recent.loaded) return;
    const timer = setTimeout(rememberChosen, 1500);
    return () => clearTimeout(timer);
  }, [rememberChosen, recent.loaded]);

  const participants = useMemo(
    () => [participantFromLibrary(uid, "You", library.library, library.lists), ...matched.map((f) => participantFromSharedIndex(f.uid, displayName(f), f.index))],
    [uid, library.library, library.lists, matched],
  );
  const group = useMemo(() => buildGroup(participants), [participants]);
  const names = useMemo(() => new Map<string, string>([[uid, "You"], ...matched.map((f): [string, string] => [f.uid, displayName(f)])]), [uid, matched]);
  const avatarColors = useMemo(
    () => new Map<string, string | undefined>([[uid, profile?.avatarColor], ...matched.map((f): [string, string | undefined] => [f.uid, f.profile?.avatarColor])]),
    [uid, profile, matched],
  );
  const nameOf = useCallback((id: string) => names.get(id) ?? "Someone", [names]);

  const counts = useMemo(() => viewCounts(group, hideSeen), [group, hideSeen]);
  const activeView: TogetherView = counts.some((c) => c.view === view) ? view : "all";
  const countOf = (v: TogetherView) => counts.find((c) => c.view === v)?.count ?? 0;

  // What the filters and the order need looked up, for the films in the view.
  const needFacts = filtersNeedFacts(filters) || sortNeedsFacts(filters.sort);
  const needOffers = needsWatchLookup(filters);
  const needLookups = needFacts || needOffers || filters.people.length > 0;
  const candidates = useMemo(() => viewFilms(group, activeView, hideSeen).sort(compareFilms("relevance", activeView, NO_FACTS)), [group, activeView, hideSeen]);
  const capped = needLookups && candidates.length > MAX_CHECKED;
  const checked = useMemo(() => (capped ? candidates.slice(0, MAX_CHECKED) : candidates), [candidates, capped]);
  const checkedIds = useMemo(() => checked.map((f) => f.id), [checked]);
  const region = filters.providers.length ? (filters.watchRegion ?? DEFAULT_WATCH_REGION) : streaming.region;
  const showStreaming = streaming.ready && streaming.services.length > 0;

  const filterFacts = useFilmFacts(checkedIds, needFacts && !indexesLoading);
  const filterOffers = useFilmOffers(checkedIds, region, needOffers && !indexesLoading);
  const people = useFilmographies(filters.people);
  const lookups: FilmLookups = useMemo(
    () => ({ facts: filterFacts.values, offers: filterOffers.values, filmographies: people.films }),
    [filterFacts.values, filterOffers.values, people.films],
  );
  const selection = useMemo(() => filterFilms(checked, activeView, filters, lookups), [checked, activeView, filters, lookups]);
  // Orders that need every film's rating or popularity wait for them, rather
  // than reshuffling the cards as they arrive. If some can't be looked up,
  // those go last.
  const unsorted = sortNeedsFacts(filters.sort) ? selection.films.filter((f) => !filterFacts.values.has(f.id)).length : 0;
  const sorting = (selection.pending > 0 || unsorted > 0) && sortNeedsFacts(filters.sort) && filterFacts.loading;
  const visible = useMemo(() => selection.films.slice(0, shown), [selection.films, shown]);
  const pick = pickId !== null ? (selection.films.find((f) => f.id === pickId) ?? null) : null;
  const visibleIds = useMemo(() => [...visible.map((f) => f.id), ...(pick ? [pick.id] : [])], [visible, pick]);

  // Details on the cards (rating, running time, where it streams).
  const displayFacts = useFilmFacts(visibleIds, !needFacts);
  const displayOffers = useFilmOffers(visibleIds, region, !needOffers && showStreaming);
  const facts = needFacts ? filterFacts.values : displayFacts.values;
  const offers = needOffers ? filterOffers.values : displayOffers.values;

  // Films new to everyone, like the ones the group wants. The seeds (and
  // what counts as new) are set once per group, so saving a suggestion keeps
  // it where it is, ticked, instead of reshuffling the suggestions.
  const groupReady = library.ready && social.ready && matched.length > 0 && !indexesLoading;
  const basisKey = groupReady ? `${uid}|${matched.map((f) => f.uid).join(",")}` : "";
  const [basis, setBasis] = useState<{ key: string; seeds: number[]; known: Group } | null>(null);
  if (basisKey && basis?.key !== basisKey) setBasis({ key: basisKey, seeds: recommendationSeeds(group), known: group });
  const activeBasis = basis?.key === basisKey ? basis : null;
  const seeds = activeBasis?.seeds ?? NO_SEEDS;
  const recs = useGroupRecommendations(seeds, groupReady);
  const fresh = useMemo(() => (activeBasis ? newToGroup(recs.results, activeBasis.known) : []), [recs.results, activeBasis]);
  const freshIds = useMemo(() => fresh.map((m) => m.id), [fresh]);
  const recFacts = useFilmFacts(freshIds, needsMovieFacts(filters));
  const recOffers = useFilmOffers(freshIds, region, needOffers || showStreaming);
  const recLookups: FilmLookups = useMemo(
    () => ({ facts: recFacts.values, offers: recOffers.values, filmographies: people.films }),
    [recFacts.values, recOffers.values, people.films],
  );
  const verdicts = useMemo(() => fresh.map((m) => matchesSuggestion(m, filters, recLookups)), [fresh, filters, recLookups]);
  const suggestions = useMemo(() => fresh.filter((_, i) => verdicts[i] === true), [fresh, verdicts]);
  const suggestionsPending = verdicts.some((v) => v === undefined);
  const suggestionsChecking = suggestionsPending && (recFacts.loading || recOffers.loading || people.loading);
  const suggestionsError = suggestionsPending && !suggestionsChecking ? (recFacts.error ?? recOffers.error ?? people.error) : null;

  // Start over at the top of the list when what's shown changes.
  useEffect(() => setShown(PAGE), [chosenKey, activeView, hideSeen, filters]);
  useEffect(() => setShownSuggestions(SUGGESTIONS_PAGE), [chosenKey, filters]);
  useEffect(() => setPickId(null), [chosenKey]);

  const openMovie = useCallback(
    (id: number) => {
      rememberChosen();
      router.push({ pathname: "/movie/[id]", params: { id: String(id) } });
    },
    [rememberChosen, router],
  );
  const saveFilm = useCallback(
    async (film: GroupFilm) => {
      rememberChosen();
      const known = facts.get(film.id);
      const snapshot = known
        ? snapshotFromMovie(known)
        : await completeSnapshot({
            movieId: film.id,
            title: film.title,
            posterPath: film.posterPath,
            releaseDate: null,
            year: film.year,
            genreIds: film.genreIds,
            voteAverage: 0,
            originalLanguage: null,
          });
      await quickSave(snapshot);
    },
    [facts, quickSave, rememberChosen],
  );

  const toggleFriend = (id: string) => {
    const base = chosen.map((f) => f.uid);
    setSelected(base.includes(id) ? base.filter((s) => s !== id) : [...base, id].slice(0, MAX_GROUP));
  };
  const everyone = social.friends.length > 1 && social.friends.length <= MAX_GROUP;
  const allChosen = everyone && social.friends.every((f) => chosenIds.has(f.uid));
  const recentGroups = recent.groups
    .map((g) => g.filter((id) => friendsById.has(id)))
    .filter((g) => g.length && [...g].sort().join(",") !== [...chosenKey.split(",")].sort().join(","))
    .slice(0, 3);

  if (social.error && !social.ready) return <Notice tone="danger">{social.error}</Notice>;
  if (!social.ready || !library.ready || selected === null) return <LoadingState label="Lining up your watchlists…" />;
  if (!social.friends.length) return <NoFriends />;

  const tileCols = columns(140, 6, pageWidth);
  const tileWidth = Math.floor((pageWidth - GAP * (tileCols - 1)) / tileCols);
  const activeCount = countActiveFilters(filters);
  const both = pair ? "both" : "all";
  const lookupError = filterFacts.error ?? filterOffers.error ?? people.error;
  const checking = selection.pending > 0 && (filterFacts.loading || filterOffers.loading || people.loading);

  const wantLabel = (film: GroupFilm) => {
    if (film.wantedBy.length === group.members.length) return pair ? "You both want it" : "You all want it";
    return `${namesLabel(film.wantedBy.map(nameOf))} ${film.wantedBy.length === 1 && film.wantedBy[0] !== uid ? "wants" : "want"} it`;
  };
  const footnote = (film: GroupFilm): string | undefined => {
    if (activeView === "seen") {
      const rated = group.members.filter((m) => film.ratings[m]);
      return rated.length ? rated.map((m) => `${nameOf(m)} ${starText(film.ratings[m])}`).join(" · ") : `Seen by ${namesLabel(film.seenBy.map(nameOf))}`;
    }
    if (activeView === "some" || (activeView === "theirs" && !pair)) return wantLabel(film);
    return film.seenBy.length ? `${namesLabel(film.seenBy.map(nameOf))} saw it` : undefined;
  };
  const avatars = (film: GroupFilm) =>
    activeView === "some" || (activeView === "theirs" && !pair) ? (
      <AvatarStack people={film.wantedBy.map((m) => ({ name: nameOf(m), color: avatarColors.get(m) }))} size={22} max={3} />
    ) : undefined;

  const onPick = () => {
    rememberChosen();
    setPickId(pickForUs(selection.films, Math.random, pick?.id ?? null)?.id ?? null);
  };

  const empty = (() => {
    switch (activeView) {
      case "all":
        return {
          title: pair ? `Nothing you and ${friendNames[0]} both want yet` : "Nothing you all want yet",
          message: "See what the others want and add the ones you like — or try the suggestions below.",
          action: countOf("theirs") ? { label: pair ? `See what ${friendNames[0]} wants` : "See what your friends want", view: "theirs" as TogetherView } : null,
        };
      case "some":
        return { title: "No overlaps yet", message: "Films two or more of you want show up here.", action: null };
      case "mine":
        return { title: "Nothing only you want", message: "Everything on your lists, someone here wants too. (Private lists don’t count here.)", action: null };
      case "theirs":
        return { title: pair ? `Nothing new from ${friendNames[0]}` : "Nothing new from your friends", message: "You already have everything they want on your lists.", action: null };
      case "seen":
        return {
          title: pair ? "Nothing you’ve both seen yet" : "Nothing two of you have seen yet",
          message: "Films marked as watched show up here with everyone’s ratings (from friends who share what they’ve seen).",
          action: null,
        };
    }
  })();

  const skeletons = (
    <View style={styles.grid}>
      {Array.from({ length: tileCols }, (_, i) => (
        <View key={i} style={{ width: tileWidth, gap: 6 }}>
          <Skeleton height={(tileWidth * 3) / 2} />
          <Skeleton height={12} width="80%" />
        </View>
      ))}
    </View>
  );

  const seedTitles = seeds
    .slice(0, 3)
    .map((id) => group.byId.get(id)?.title)
    .filter((t): t is string => !!t);

  return (
    <View style={{ gap: spacing.lg }}>
      <Card testID="together-group">
        <View style={{ gap: spacing.md }}>
          <View style={{ gap: 4 }}>
            <AppText variant="eyebrow" color={colors.primary}>
              Watch together
            </AppText>
            <AppText variant="title" accessibilityRole="header" testID="together-title">
              {groupLabel(chosen.map((f) => displayName(f)))}
            </AppText>
            <AppText variant="muted">Pick who’s watching — one friend or a few. You’ll see the films you all want, then narrow them down.</AppText>
          </View>
          <ChipRow>
            {social.friends.map((f) => {
              const on = chosenIds.has(f.uid);
              return (
                <Chip
                  key={f.uid}
                  label={displayName(f)}
                  icon={on ? "check" : undefined}
                  selected={on}
                  disabled={!on && chosen.length >= MAX_GROUP}
                  onPress={() => toggleFriend(f.uid)}
                  accessibilityLabel={`${on ? "Remove" : "Add"} ${displayName(f)}`}
                  testID={`pick-${f.profile?.username ?? f.uid}`}
                />
              );
            })}
            {everyone ? (
              <Chip
                label="Everyone"
                icon="groups"
                selected={allChosen}
                onPress={() => setSelected(allChosen ? [] : social.friends.map((f) => f.uid))}
                testID="pick-everyone"
              />
            ) : null}
            <Chip label="Add friends" icon="person-add" onPress={() => router.navigate({ pathname: "/friends", params: { view: "people" } })} testID="together-add-friends" />
          </ChipRow>
          {recentGroups.length ? (
            <View style={styles.recent}>
              <AppText variant="caption">Recent</AppText>
              <ChipRow>
                {recentGroups.map((g, i) => (
                  <Chip
                    key={g.join(",")}
                    icon="history"
                    label={namesLabel(g.map((id) => displayName(friendsById.get(id))))}
                    onPress={() => setSelected(g)}
                    testID={`recent-group-${i}`}
                  />
                ))}
              </ChipRow>
            </View>
          ) : null}
        </View>
      </Card>

      {chosen.length === 0 ? (
        <EmptyState icon="groups" title="Who’s watching?" message="Pick one friend, or a few, to see the films you all want." testID="together-choose" />
      ) : indexesLoading ? (
        <LoadingState label={`Loading ${namesLabel(chosen.filter((f) => !f.indexLoaded).map((f) => displayName(f)))}’s lists…`} />
      ) : matched.length === 0 ? (
        <EmptyState
          icon="visibility-off"
          title={`${namesLabel(unshared.map((f) => displayName(f)))} ${unshared.length === 1 ? "hasn’t" : "haven’t"} shared any films yet`}
          message="Once they add films to a list their friends can see, the ones you all want show up here. Pick someone else in the meantime."
          testID="together-unshared"
        />
      ) : (
        <>
          <View style={styles.summary} testID="together-summary">
            <AvatarStack people={group.members.map((m) => ({ name: nameOf(m), color: avatarColors.get(m) }))} size={36} max={5} />
            <View style={{ flex: 1, minWidth: 180 }}>
              <AppText variant="title" testID="match-score">
                {matchScore(group)}% match
              </AppText>
              <AppText variant="caption" testID="together-headline">
                {countOf("all")} {countOf("all") === 1 ? "film" : "films"} you {both} want
                {countOf("seen") ? ` · ${countOf("seen")} ${pair ? "you’ve both seen" : "seen by two or more of you"}` : ""}
              </AppText>
            </View>
            <Button title="Pick for us" icon="casino" onPress={onPick} disabled={!selection.films.length || sorting} testID="pick-for-us" />
          </View>

          {unshared.length ? (
            <Notice>
              {namesLabel(unshared.map((f) => displayName(f)))} {unshared.length === 1 ? "hasn’t" : "haven’t"} shared any films with friends yet, so they’re left out
              of the matching for now.
            </Notice>
          ) : null}

          {pick ? (
            <PickCard
              film={pick}
              facts={facts.get(pick.id)}
              offers={offers.get(pick.id)}
              services={showStreaming ? streaming.services : []}
              who={pick.wantedBy.length ? wantLabel(pick) : `Seen by ${namesLabel(pick.seenBy.map(nameOf))}`}
              saved={library.isSaved(pick.id)}
              saving={savingId === pick.id}
              onOpen={() => openMovie(pick.id)}
              onSave={() => void saveFilm(pick)}
              onAgain={onPick}
              onClose={() => setPickId(null)}
              canPickAgain={selection.films.length > 1}
            />
          ) : null}

          <Segmented
            value={activeView}
            onChange={(v) => setView(v)}
            options={counts.map(({ view: v, count }) => ({ value: v, label: viewLabel(v, friendNames), count }))}
            testID="together-views"
            scrollable
          />
          <View style={styles.controls}>
            <Button
              title={activeCount ? `Filters (${activeCount})` : "Filters"}
              icon="tune"
              size="sm"
              variant={activeCount ? "primary" : "secondary"}
              onPress={() => setFiltersOpen(true)}
              testID="open-filters"
            />
            {activeView !== "seen" ? (
              <Chip
                label="Hide films any of you have seen"
                icon={hideSeen ? "visibility-off" : "visibility"}
                selected={hideSeen}
                onPress={() => setHideSeen(!hideSeen)}
                testID="toggle-hide-seen"
              />
            ) : null}
          </View>
          <ActiveFilters filters={filters} onChange={setFilters} sortLabels={SORT_LABELS} />

          <View style={{ gap: spacing.md }}>
            <View style={styles.status}>
              <AppText variant="caption" testID="together-count">
                {sorting
                  ? `Sorting ${selection.total.toLocaleString()} films…`
                  : `${selection.films.length.toLocaleString()} ${selection.films.length === 1 ? "film" : "films"}${
                      selection.pending ? (checking ? ` · checking ${selection.pending.toLocaleString()} more…` : ` · ${selection.pending.toLocaleString()} not checked`) : ""
                    }`}
              </AppText>
              {checking ? <ActivityIndicator size="small" color={colors.primary} /> : null}
            </View>
            {capped ? <AppText variant="caption">Checking the {MAX_CHECKED.toLocaleString()} films most of you want.</AppText> : null}
            {lookupError && !checking ? (
              <View style={styles.errorRow}>
                <AppText variant="muted" style={{ flex: 1 }}>
                  {lookupError}
                </AppText>
                <Button
                  title="Try again"
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    filterFacts.retry();
                    filterOffers.retry();
                    people.retry();
                  }}
                />
              </View>
            ) : null}
            {sorting ? (
              skeletons
            ) : selection.total === 0 ? (
              <EmptyState
                icon="movie-filter"
                title={empty.title}
                message={empty.message}
                actionLabel={empty.action?.label}
                onAction={empty.action ? () => setView(empty.action!.view) : undefined}
                testID="together-empty"
              />
            ) : selection.films.length === 0 && !selection.pending ? (
              <EmptyState
                icon="filter-alt-off"
                title="No films match these filters"
                message="Try removing a filter."
                actionLabel="Clear filters"
                onAction={() => setFilters({ ...defaultFilters(), sort: filters.sort })}
                testID="together-no-matches"
              />
            ) : selection.films.length === 0 ? (
              skeletons
            ) : (
              <View style={styles.grid} testID="together-results">
                {visible.map((film) => (
                  <MovieCard
                    key={film.id}
                    width={tileWidth}
                    movie={{ id: film.id, title: film.title, posterPath: film.posterPath, year: film.year, voteAverage: facts.get(film.id)?.voteAverage }}
                    onPress={() => openMovie(film.id)}
                    saved={library.isSaved(film.id)}
                    busy={savingId === film.id}
                    onQuickAdd={() => void saveFilm(film)}
                    detail={formatRuntime(facts.get(film.id)?.runtime) ?? undefined}
                    footnote={footnote(film)}
                    extra={showStreaming ? <StreamingBadge offers={offers.get(film.id)} services={streaming.services} /> : null}
                    badge={avatars(film)}
                  />
                ))}
              </View>
            )}
            {!sorting && selection.films.length > shown ? (
              <View style={styles.center}>
                <Button title="Show more" variant="secondary" size="sm" onPress={() => setShown((n) => n + PAGE)} testID="together-more" />
              </View>
            ) : null}
          </View>

          <View style={[styles.suggestions, { borderTopColor: colors.border }]} testID="together-suggestions">
            <View style={{ gap: 4 }}>
              <AppText variant="eyebrow" color={colors.primary}>
                Discover together
              </AppText>
              <AppText variant="title" accessibilityRole="header">
                New to all of you
              </AppText>
              <AppText variant="muted">
                {seedTitles.length
                  ? `Films like ${seedTitles.join(", ")}${seeds.length > seedTitles.length ? " and more" : ""} that none of you has saved or seen. Your filters apply here too.`
                  : "Save a few films to your watchlists and suggestions for all of you show up here."}
              </AppText>
            </View>
            {!seeds.length ? null : recs.error ? (
              <ErrorState title="Couldn’t load suggestions" message={recs.error} onRetry={recs.retry} />
            ) : recs.loading || (suggestionsChecking && !suggestions.length) ? (
              skeletons
            ) : suggestionsError && !suggestions.length ? (
              <ErrorState
                title="Couldn’t check the suggestions against your filters"
                message={suggestionsError}
                onRetry={() => {
                  recFacts.retry();
                  recOffers.retry();
                  people.retry();
                }}
              />
            ) : suggestions.length === 0 ? (
              <AppText variant="muted" testID="together-no-suggestions">
                No suggestions match these filters.
              </AppText>
            ) : (
              <View style={styles.grid} testID="together-suggestion-grid">
                {suggestions.slice(0, shownSuggestions).map((m) => (
                  <MovieCard
                    key={m.id}
                    width={tileWidth}
                    movie={m}
                    onPress={() => openMovie(m.id)}
                    saved={library.isSaved(m.id)}
                    busy={savingId === m.id}
                    onQuickAdd={() => {
                      rememberChosen();
                      void quickSave(snapshotFromMovie(m));
                    }}
                    footnote={group.byId.get(m.because[0]) ? `Like ${group.byId.get(m.because[0])!.title}` : undefined}
                    extra={showStreaming ? <StreamingBadge offers={recOffers.values.get(m.id)} services={streaming.services} /> : null}
                  />
                ))}
              </View>
            )}
            <View style={styles.controls}>
              {suggestions.length > shownSuggestions ? (
                <Button
                  title="More suggestions"
                  variant="secondary"
                  size="sm"
                  onPress={() => setShownSuggestions((n) => n + SUGGESTIONS_PAGE)}
                  testID="together-more-suggestions"
                />
              ) : null}
              <Button
                title={activeCount ? "Browse every film with these filters" : "Browse every film"}
                variant="ghost"
                size="sm"
                icon="explore"
                onPress={() => router.navigate({ pathname: "/", params: filtersToParams(filters) })}
                testID="together-browse"
              />
            </View>
          </View>
        </>
      )}
      <FilterSheet
        visible={filtersOpen}
        filters={filters}
        onApply={setFilters}
        onClose={() => setFiltersOpen(false)}
        sortLabels={SORT_LABELS}
        discoverLimits={false}
      />
    </View>
  );
}

/** Before any friends: what this is for, and the ways to find them. */
function NoFriends() {
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <View style={{ gap: spacing.lg }} testID="together-no-friends">
      <Card>
        <View style={{ gap: spacing.sm }}>
          <AppText variant="eyebrow" color={colors.primary}>
            Watch together
          </AppText>
          <AppText variant="title" accessibilityRole="header">
            Who are you watching with?
          </AppText>
          <AppText variant="muted">
            Add a friend and eyelevel lines up your watchlists: the films you both want, what only one of you has found, and new films for the two of you. It works
            for a whole group, too.
          </AppText>
          <View style={styles.controls}>
            <Button title="Find people" icon="person-search" onPress={() => router.navigate({ pathname: "/friends", params: { view: "people" } })} testID="together-find-people" />
          </View>
        </View>
      </Card>
      <FindFriends />
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP, rowGap: spacing.lg },
  summary: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.md },
  controls: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  recent: { gap: 6 },
  status: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 20 },
  errorRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  center: { alignItems: "center" },
  suggestions: { gap: spacing.md, paddingTop: spacing.xl, marginTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
});
