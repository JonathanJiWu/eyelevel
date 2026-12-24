import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { RequireAccount } from "@/src/components/AppChrome";
import { HalfStarRating } from "@/src/components/diary/Stars";
import { ListEditorSheet } from "@/src/components/movies/ListEditorSheet";
import { SendSheet } from "@/src/components/send/SendSheet";
import { SentSection, useSentFrom } from "@/src/components/send/SentSection";
import { JustWatchCredit } from "@/src/components/movies/WhereToWatch";
import { Poster } from "@/src/components/movies/Poster";
import { StreamingBadge } from "@/src/components/movies/StreamingBadge";
import { AppText } from "@/src/components/ui/AppText";
import { Button, IconButton } from "@/src/components/ui/Button";
import { Chip, Segmented } from "@/src/components/ui/Chip";
import MaterialIcons from "@/src/components/ui/icons";
import { PageTitle, RowCard, ScrollScreen } from "@/src/components/ui/Layout";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { Menu, menuTriggerProps } from "@/src/components/ui/Menu";
import { EmptyState, LoadingState } from "@/src/components/ui/States";
import type { LibraryEntry } from "@/src/data/types";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useSaveMovie } from "@/src/context/SaveMovieContext";
import { useStreaming } from "@/src/context/StreamingContext";
import { useTheme } from "@/src/context/ThemeContext";
import { offersOn, useAvailability } from "@/src/hooks/useWatch";
import { collectionLine, stillOpen } from "@/src/lib/sends";
import { friendlyError } from "@/src/lib/errors";
import { spacing } from "@/src/theme/colors";

type SortKey = "added" | "title" | "year" | "rating" | "score";
type Show = "all" | "unwatched" | "watched";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "added", label: "Recently added" },
  { key: "title", label: "Title" },
  { key: "year", label: "Release year" },
  { key: "rating", label: "My rating" },
  { key: "score", label: "TMDB score" },
];

const ms = (t: { toMillis(): number } | null) => (t ? t.toMillis() : Number.MAX_SAFE_INTEGER);

function sortEntries(entries: LibraryEntry[], sort: SortKey): LibraryEntry[] {
  const list = [...entries];
  switch (sort) {
    case "title":
      return list.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));
    case "year":
      return list.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    case "rating":
      return list.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.title.localeCompare(b.title));
    case "score":
      return list.sort((a, b) => b.voteAverage - a.voteAverage);
    default:
      return list.sort((a, b) => ms(b.addedAt) - ms(a.addedAt));
  }
}

export default function ListScreen() {
  return (
    <ScrollScreen testID="list-scroll" column>
      <RequireAccount title="Sign in to see this list" message="Watchlists are private to your account.">
        <ListContent />
      </RequireAccount>
    </ScrollScreen>
  );
}

function ListContent() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const library = useLibrary();
  const { openPicker } = useSaveMovie();
  const { toast, confirm } = useFeedback();
  const [sort, setSort] = useState<SortKey>("added");
  const [show, setShow] = useState<Show>("all");
  const [onlyMine, setOnlyMine] = useState(false);
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [menuFor, setMenuFor] = useState<LibraryEntry | null>(null);
  const [busyMovie, setBusyMovie] = useState<number | null>(null);
  const list = library.lists.find((l) => l.id === id);
  const sends = useSentFrom(id ?? "");
  const streaming = useStreaming();

  const entries = useMemo(() => library.library.filter((e) => e.listIds.includes(id ?? "")), [library.library, id]);
  const ids = useMemo(() => entries.map((e) => e.movieId), [entries]);
  const watch = useAvailability(ids, streaming.region, streaming.ready && ids.length > 0);
  const hasServices = streaming.services.length > 0;
  const onMine = (movieId: number) => offersOn(watch.availability[movieId], streaming.services);
  const mineCount = entries.filter((e) => onMine(e.movieId).length).length;
  const visible = useMemo(() => {
    const filtered = entries.filter(
      (e) =>
        (show === "all" ? true : show === "watched" ? e.watched : !e.watched) &&
        (!onlyMine || offersOn(watch.availability[e.movieId], streaming.services).length > 0),
    );
    return sortEntries(filtered, sort);
  }, [entries, show, sort, onlyMine, watch.availability, streaming.services]);

  if (!library.ready) return <LoadingState label="Loading list…" />;
  if (!list) {
    return (
      <EmptyState
        icon="playlist-remove"
        title="List not found"
        message="It may have been deleted."
        actionLabel="Back to my lists"
        onAction={() => router.dismissTo("/lists")}
      />
    );
  }

  const watchedCount = entries.filter((e) => e.watched).length;

  const remove = async (entry: LibraryEntry) => {
    setBusyMovie(entry.movieId);
    try {
      await library.removeFromList(entry, list.id);
      toast(`Removed “${entry.title}” from ${list.name}`, {
        actionLabel: "Undo",
        onAction: () => {
          library.setMovieLists(entry, [...entry.listIds]).catch((e) => toast(friendlyError(e), { type: "error" }));
        },
      });
    } catch (e) {
      toast(friendlyError(e), { type: "error" });
    } finally {
      setBusyMovie(null);
    }
  };

  const toggleWatched = async (entry: LibraryEntry) => {
    setBusyMovie(entry.movieId);
    try {
      await library.setWatched(entry, !entry.watched);
    } catch (e) {
      toast(friendlyError(e), { type: "error" });
    } finally {
      setBusyMovie(null);
    }
  };

  const deleteList = async () => {
    // Deleting it stops its open links too (only this page shows them).
    const open = sends.filter((s) => stillOpen(s, new Date())).length;
    const links =
      open === 0
        ? ""
        : open === 1
          ? " Its open link stops taking new people. Anyone already going through it can finish."
          : ` Its ${open} open links stop taking new people. Anyone already going through one can finish.`;
    const ok = await confirm({
      title: `Delete “${list.name}”?`,
      message: `This removes the list and its ${entries.length} movie${entries.length === 1 ? "" : "s"} from it. Movies in your other lists, your ratings and watched history are kept.${links}`,
      confirmLabel: "Delete list",
      destructive: true,
    });
    if (!ok) return;
    try {
      await library.deleteList(list.id);
      toast(`Deleted “${list.name}”`);
      router.dismissTo("/lists");
    } catch (e) {
      toast(friendlyError(e), { type: "error" });
    }
  };

  const sortLabel = SORTS.find((x) => x.key === sort)?.label ?? "";

  return (
    <View style={{ gap: spacing.lg }} testID="list-detail">
      <Stack.Screen options={{ title: list.name }} />
      <View style={{ gap: spacing.sm }}>
        <View style={styles.headerRow}>
          <View style={styles.titleBox}>
            <PageTitle testID="list-title">{list.name}</PageTitle>
          </View>
          {entries.length ? <Button title="Send" icon="send" onPress={() => setSending(true)} testID="send-list" /> : null}
          <Button title="Edit" icon="edit" variant="secondary" onPress={() => setEditing(true)} testID="edit-list" />
        </View>
        <View style={styles.meta}>
          <MaterialIcons name={list.visibility === "friends" ? "group" : "lock"} size={16} color={colors.textMuted} />
          <AppText variant="muted" testID="list-visibility">
            {list.visibility === "friends" ? "Friends can see this list" : "Private"}
          </AppText>
        </View>
        {list.collection ? (
          <AppText variant="muted" testID="collection-from">
            {collectionLine(list.collection)}
            {list.createdAt ? ` · made ${list.createdAt.toDate().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}` : ""}
          </AppText>
        ) : null}
        {list.description ? <AppText>{list.description}</AppText> : null}
      </View>

      {entries.length ? (
        <View style={styles.controls}>
          {/* Scrolls sideways when it doesn't fit (a narrow phone, wider type, long counts), rather than run past the edge. */}
          <Segmented
            value={show}
            onChange={setShow}
            scrollable
            options={[
              { value: "all", label: "All", count: entries.length },
              { value: "unwatched", label: "To watch", count: entries.length - watchedCount },
              { value: "watched", label: "Watched", count: watchedCount },
            ]}
          />
          <Button title={`Sort: ${sortLabel}`} icon="sort" variant="secondary" onPress={() => setSorting(true)} testID="list-sort" {...menuTriggerProps(sorting)} />
          {hasServices ? (
            <Chip
              label={watch.loading ? "On my services" : `On my services (${mineCount})`}
              icon="live-tv"
              selected={onlyMine}
              disabled={watch.loading}
              onPress={() => setOnlyMine((v) => !v)}
              testID="list-only-mine"
            />
          ) : null}
        </View>
      ) : null}

      {entries.length === 0 ? (
        <EmptyState
          icon="movie-filter"
          title="This list is empty"
          message="Find movies in Discover and tap the bookmark to add them."
          actionLabel="Discover movies"
          onAction={() => router.dismissTo("/")}
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon="filter-list-off"
          title={onlyMine ? "Nothing here is on your services right now" : show === "watched" ? "Nothing watched yet" : "You've watched everything here"}
          actionLabel={onlyMine ? "Show everything" : undefined}
          onAction={onlyMine ? () => setOnlyMine(false) : undefined}
          testID="list-empty-filtered"
        />
      ) : (
        <RowCard>
          {visible.map((entry) => (
            <View key={entry.movieId} style={styles.row} testID={`list-item-${entry.movieId}`}>
              <LinkPressable
                href={`/movie/${entry.movieId}`}
                accessibilityLabel={entry.title}
                onPress={() => router.push({ pathname: "/movie/[id]", params: { id: String(entry.movieId) } })}
                style={styles.rowMain}
              >
                <View style={{ width: 48 }}>
                  <Poster path={entry.posterPath} title={entry.title} size="w154" />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <AppText variant="heading" style={styles.rowTitle} numberOfLines={2}>
                    {entry.title}
                  </AppText>
                  <AppText variant="caption">
                    {[entry.year, entry.voteAverage ? `★ ${entry.voteAverage.toFixed(1)} TMDB` : null].filter(Boolean).join(" · ")}
                  </AppText>
                  {entry.rating ? <HalfStarRating value={entry.rating} size={14} /> : null}
                  <StreamingBadge offers={watch.availability[entry.movieId]} services={streaming.services} testID={`list-streaming-${entry.movieId}`} />
                  {entry.watched ? (
                    <AppText variant="caption" color={colors.success}>
                      ✓ Watched
                    </AppText>
                  ) : null}
                </View>
              </LinkPressable>
              <View style={styles.rowActions}>
                <IconButton
                  icon={entry.watched ? "check-circle" : "radio-button-unchecked"}
                  label={entry.watched ? `Mark ${entry.title} as not watched` : `Mark ${entry.title} as watched`}
                  color={entry.watched ? colors.success : colors.textMuted}
                  disabled={busyMovie === entry.movieId}
                  onPress={() => toggleWatched(entry)}
                  testID={`watched-${entry.movieId}`}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`More for ${entry.title}`}
                  onPress={() => setMenuFor(entry)}
                  testID={`row-menu-${entry.movieId}`}
                  {...menuTriggerProps(menuFor?.movieId === entry.movieId)}
                  style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                    styles.more,
                    { backgroundColor: hovered ? colors.primarySoft : "transparent", opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  {/* The three dots are drawn, not a glyph: the icon font is trimmed to what the app uses. */}
                  <View style={styles.dots}>
                    {[0, 1, 2].map((i) => (
                      <View key={i} style={[styles.dot, { backgroundColor: colors.text }]} />
                    ))}
                  </View>
                </Pressable>
              </View>
            </View>
          ))}
        </RowCard>
      )}

      {entries.length && Object.keys(watch.availability).length ? <JustWatchCredit /> : null}

      <SentSection sends={sends} />

      <Menu
        visible={sorting}
        onClose={() => setSorting(false)}
        title="Sort by"
        testID="list-sort-menu"
        items={SORTS.map((x) => ({ key: x.key, label: x.label, selected: sort === x.key, onPress: () => setSort(x.key), testID: `list-sort-${x.key}` }))}
      />
      <Menu
        visible={!!menuFor}
        onClose={() => setMenuFor(null)}
        title={menuFor?.title ?? ""}
        testID="row-menu"
        items={
          menuFor
            ? [
                { key: "move", label: "Move or copy", icon: "playlist-add", onPress: () => openPicker(menuFor), testID: `move-${menuFor.movieId}` },
                { key: "remove", label: `Remove from ${list.name}`, icon: "remove-circle-outline", onPress: () => remove(menuFor), testID: `remove-${menuFor.movieId}` },
              ]
            : []
        }
      />
      <SendSheet visible={sending} list={list} entries={entries} onClose={() => setSending(false)} />

      <ListEditorSheet
        visible={editing}
        title="Edit list"
        submitLabel="Save changes"
        initial={{ name: list.name, description: list.description, visibility: list.visibility }}
        onClose={() => setEditing(false)}
        onDelete={deleteList}
        onSubmit={async (draft) => {
          await library.updateList(list.id, draft);
          toast("List updated");
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  // The title takes the row's room; on a narrow screen the buttons drop under it.
  titleBox: { flexGrow: 1, flexBasis: 200, minWidth: 0 },
  meta: { flexDirection: "row", alignItems: "center", gap: 8 },
  controls: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingVertical: spacing.sm },
  rowMain: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: spacing.md },
  rowTitle: { fontSize: 18, lineHeight: 22 },
  rowActions: { flexDirection: "row", alignItems: "center" },
  more: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  dots: { flexDirection: "row", gap: 4 },
  dot: { width: 4, height: 4, borderRadius: 2 },
});
