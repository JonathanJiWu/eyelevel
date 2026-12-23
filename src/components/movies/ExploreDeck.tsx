/**
 * Discover's cards: its films one at a time, to swipe. Right adds the film to
 * your watchlist, left skips it (this device won't show it again), and Undo
 * takes back a wrong swipe. The films are Discover's own, with its filters and
 * lens, less the ones you've already saved or skipped.
 */
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { TrailerPlayer, type TrailerFilm } from "@/src/components/trailers/TrailerPlayer";
import { SwipeDeck, swipeArrowRoom, useFinePointer, type DeckLabels } from "@/src/components/swipe/SwipeDeck";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { EmptyState, ErrorState, Skeleton } from "@/src/components/ui/States";
import { useLibrary } from "@/src/context/LibraryContext";
import { useTabNavigation } from "@/src/lib/navigation";
import { useReferenceData } from "@/src/context/ReferenceDataContext";
import { snapshotFromMovie } from "@/src/data/library";
import type { Explore } from "@/src/hooks/useExplore";
import type { MovieFeed } from "@/src/hooks/useMovieFeed";
import type { RoundFilm } from "@/src/lib/swipe";
import { spacing } from "@/src/theme/colors";
import type { MovieSummary } from "@/src/types/movies";

const LABELS: DeckLabels = { like: "Add to watchlist", pass: "Not interested", likeIcon: "bookmark-add", likeStamp: "SAVE", passStamp: "SKIP" };

/** With fewer films than this left to swipe, the next page loads. */
const LOW_WATER = 8;
/** Pages in a row with nothing new to swipe before it stops looking on its own. */
const MAX_MISSES = 5;

interface Props {
  /** The swipes so far (Discover keeps them, so films swiped right signed out are saved on sign-in, even from the grid). */
  explore: Explore;
  feed: MovieFeed;
  /** The films so far (none until the page has hydrated). */
  movies: MovieSummary[];
  /**
   * Whether the films and sizes are real: the page has hydrated, and (signed
   * in) your library has loaded, so films you've saved aren't shown.
   */
  ready: boolean;
  /** The room for the deck: the content's width and the most the card can be tall. */
  width: number;
  maxHeight: number;
  /**
   * On phones: the page's side padding, which the card reaches past on both
   * sides to run the screen's width, edge to edge (the rest of the deck keeps
   * to `width`). 0 elsewhere.
   */
  bleed?: number;
  /** Filters or a lens are on (for what to suggest when none are left). */
  filtered: boolean;
  onClearFilters: () => void;
  onShowGrid: () => void;
  onOpen: (movieId: number) => void;
  /** Whether a touch on the card may be a tap now: not while the page scrolls, or just after (see SwipeDeck). */
  canTap?: () => boolean;
}

/**
 * The card's size, 2:3 like a poster where it fits. On a phone it is the
 * window's full `width`, and shorter (the poster cropped, not narrowed) where
 * the buttons wouldn't fit under it in `maxHeight`, but never shorter than 1.25
 * times its width: on a very short screen the buttons go below the fold
 * instead. Bigger screens: as big as fits beside the arrows, up to 520 px wide.
 */
export function exploreCardSize(width: number, maxHeight: number, fine: boolean, phone: boolean) {
  if (phone) return { width, height: Math.round(Math.max(width * 1.25, Math.min(width * 1.5, maxHeight))) };
  const room = Math.min(520, width - 2 * swipeArrowRoom(fine));
  const height = Math.max(280, Math.min(room * 1.5, maxHeight));
  return { width: Math.max(180, Math.min(room, Math.round(height / 1.5))), height };
}

function toFilm(movie: MovieSummary, genreName: (id: number) => string | undefined): RoundFilm {
  return {
    id: movie.id,
    title: movie.title,
    posterPath: movie.posterPath,
    year: movie.year,
    runtime: null,
    voteAverage: movie.voteAverage || null,
    genres: movie.genreIds.map(genreName).filter((name): name is string => !!name).slice(0, 3),
    overview: movie.overview,
  };
}

export function ExploreDeck({ explore, feed, movies, ready, width, maxHeight, bleed = 0, filtered, onClearFilters, onShowGrid, onOpen, canTap }: Props) {
  const router = useRouter();
  const { showTab } = useTabNavigation();
  const { defaultList } = useLibrary();
  const { genreName } = useReferenceData();
  const fine = useFinePointer();
  const [trailer, setTrailer] = useState<TrailerFilm | null>(null);
  // Phones (the only screens with a bleed): the card runs edge to edge.
  const fullBleed = bleed > 0;
  const size = exploreCardSize(width + 2 * bleed, maxHeight, fine, fullBleed);

  const { loaded, isDecided, like, pass } = explore;
  const films = useMemo(
    () => (loaded ? movies.filter((m) => !isDecided(m.id)).map((m) => toFilm(m, genreName)) : []),
    [loaded, movies, isDecided, genreName],
  );
  const byId = useMemo(() => new Map(movies.map((m) => [m.id, m])), [movies]);
  // Takes back the last swipe; says whether that brings a card back on top
  // (not when its film is showing already, after a save that failed).
  const { undo, lastSwiped } = explore;
  const onUndo = useCallback(() => {
    const back = lastSwiped !== null && byId.has(lastSwiped) && isDecided(lastSwiped);
    undo();
    return back;
  }, [undo, lastSwiped, byId, isDecided]);
  const onSwipe = useCallback(
    (film: RoundFilm, liked: boolean) => {
      const movie = byId.get(film.id);
      if (!movie) return;
      if (liked) like(snapshotFromMovie(movie));
      else pass(snapshotFromMovie(movie));
    },
    [byId, like, pass],
  );

  // Keep a few films in hand: load the next page when they run low. Pages that
  // bring nothing new to swipe (you've saved or skipped them all) count, and
  // after a few of those in a row it asks before looking further.
  const auto = useRef<{ asked: number | null; misses: number }>({ asked: null, misses: 0 });
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    const a = auto.current;
    if (feed.status === "loading") {
      a.asked = null;
      a.misses = 0;
      if (stalled) setStalled(false);
      return;
    }
    if (!ready || !loaded || feed.status !== "ready" || feed.loadingMore) return;
    if (a.asked !== null) {
      a.misses = films.length > a.asked ? 0 : a.misses + 1;
      a.asked = null;
    }
    if (feed.loadMoreError || !feed.hasMore || films.length >= LOW_WATER) return;
    if (a.misses >= MAX_MISSES) {
      if (!stalled) setStalled(true);
      return;
    }
    a.asked = films.length;
    feed.loadMore();
  }, [feed, ready, loaded, films.length, stalled]);
  const keepLooking = () => {
    auto.current = { asked: null, misses: 0 };
    setStalled(false);
  };

  const listName = defaultList?.name ?? "your watchlist";
  // A line over the button under the deck: the one explaining the swipes, until the first, or (signed out) what's kept on this device.
  const withLine = !explore.hasSwiped || (!explore.signedIn && explore.keptOnDevice > 0);
  // The card (or its placeholder) reaches past the page's side padding.
  const bleedStyle = fullBleed ? { marginHorizontal: -bleed } : null;
  let body: React.ReactNode;
  if (!ready || !loaded || feed.status === "loading" || (!films.length && (feed.loadingMore || (feed.hasMore && !stalled && !feed.loadMoreError)))) {
    body = (
      <View style={bleedStyle}>
        <DeckPlaceholder width={size.width} height={size.height} withKeys={fine} square={fullBleed} />
      </View>
    );
  } else if (feed.status === "error") {
    body = <ErrorState message={feed.error ?? undefined} onRetry={feed.retry} />;
  } else if (!films.length && feed.loadMoreError) {
    body = <ErrorState message={feed.loadMoreError} onRetry={feed.retry} />;
  } else if (!films.length && !movies.length) {
    body = (
      <EmptyState
        icon="search-off"
        title="No films match these filters"
        message="Try another lens, or remove a filter."
        actionLabel={filtered ? "Clear filters" : undefined}
        onAction={filtered ? onClearFilters : undefined}
        testID="explore-empty"
      />
    );
  } else if (!films.length) {
    body = (
      <View style={styles.done} testID="explore-done">
        <EmptyState
          icon="done-all"
          title={stalled ? "You've seen a lot of these" : "You've been through them all"}
          message={
            stalled
              ? "The next films here are ones you've already saved or skipped."
              : filtered
                ? "Every film here is saved or skipped. Try another lens, or clear the filters."
                : "Every film here is saved or skipped."
          }
        />
        <View style={styles.doneActions}>
          {explore.canUndo ? <Button title="Undo the last swipe" icon="undo" onPress={onUndo} testID="explore-undo-last" /> : null}
          {stalled && feed.hasMore ? <Button title="Keep looking" icon="search" onPress={keepLooking} testID="explore-keep-looking" /> : null}
          {explore.discardedCount ? (
            <Button title="Show the films I skipped" icon="replay" variant="secondary" onPress={explore.restoreDiscarded} testID="explore-restore" />
          ) : null}
          {filtered ? <Button title="Clear filters" variant="secondary" onPress={onClearFilters} /> : null}
          <Button title="Browse the grid" icon="grid-view" variant="ghost" onPress={onShowGrid} testID="explore-show-grid" />
        </View>
      </View>
    );
  } else {
    body = (
      <View style={bleedStyle}>
        <SwipeDeck
          films={films}
          index={0}
          onSwipe={onSwipe}
          width={size.width}
          height={size.height}
          arrows
          fullBleed={fullBleed}
          showKeys={fine}
          onUndo={onUndo}
          canUndo={explore.canUndo}
          labels={LABELS}
          onTap={(film) => onOpen(film.id)}
          canTap={canTap}
          onTrailer={(film) => setTrailer({ id: film.id, title: film.title, year: film.year })}
          testIDPrefix="explore"
        />
      </View>
    );
  }

  return (
    <View style={styles.wrap} testID="explore">
      {body}
      {/* The line and the button under the deck have their room from the start, so what's below doesn't jump when they
          appear (for a returning visitor too, whose line has gone): the button's always, and the line's while there's one. */}
      <View style={[styles.noteArea, withLine ? styles.lineRoom : null]}>
        {ready && loaded ? (
          explore.signedIn ? (
            <>
              {explore.hasSwiped ? null : (
                <AppText variant="caption" style={styles.note} testID="explore-note">
                  {`Right adds a film to ${listName}. Left skips it for good.`}
                </AppText>
              )}
              <Button title="My lists" size="sm" variant="ghost" onPress={() => showTab("/lists")} testID="explore-my-lists" />
            </>
          ) : (
            <View style={styles.signedOut} testID="explore-signed-out">
              {explore.keptOnDevice ? (
                <AppText variant="caption" style={styles.note}>
                  {`${explore.keptOnDevice === 1 ? "1 film" : `${explore.keptOnDevice} films`} kept on this device. Sign in and ${explore.keptOnDevice === 1 ? "it goes" : "they go"} on your watchlist.`}
                </AppText>
              ) : explore.hasSwiped ? null : (
                <AppText variant="caption" style={styles.note}>
                  Right keeps a film on this device until you sign in. Left skips it.
                </AppText>
              )}
              <Button title="Sign in" size="sm" variant="ghost" onPress={() => router.push({ pathname: "/login", params: { redirect: "/" } })} testID="explore-sign-in" />
            </View>
          )
        ) : null}
      </View>
      <TrailerPlayer film={trailer} onClose={() => setTrailer(null)} />
    </View>
  );
}

/** The deck's place while the films load, the same size: a card (square when it runs edge to edge), the buttons under it and (with a mouse) the line about keys. */
function DeckPlaceholder({ width, height, withKeys, square }: { width: number; height: number; withKeys: boolean; square: boolean }) {
  return (
    <View style={styles.placeholder} testID="explore-loading" aria-busy>
      <Skeleton width={width} height={height} style={{ borderRadius: square ? 0 : 16 }} />
      <View style={styles.placeholderButtons}>
        <Skeleton width={68} height={68} style={{ borderRadius: 34 }} />
        <Skeleton width={68} height={68} style={{ borderRadius: 34 }} />
      </View>
      {withKeys ? <View style={{ height: 16 }} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", gap: spacing.md },
  note: { textAlign: "center", maxWidth: 420 },
  signedOut: { alignItems: "center", gap: 2 },
  // A small button (Sign in, or My lists).
  noteArea: { alignItems: "center", gap: 2, alignSelf: "stretch", minHeight: 34 },
  // Two lines of caption and a small button.
  lineRoom: { minHeight: 70 },
  done: { alignItems: "center", gap: spacing.md, paddingVertical: spacing.lg },
  doneActions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: spacing.sm },
  placeholder: { alignItems: "center", gap: spacing.lg },
  placeholderButtons: { flexDirection: "row", gap: spacing.xl },
});
