import { useRouter } from "expo-router";
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { RequireAccount } from "@/src/components/AppChrome";
import { ListEditorSheet } from "@/src/components/movies/ListEditorSheet";
import { Poster } from "@/src/components/movies/Poster";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import MaterialIcons from "@/src/components/ui/icons";
import { ScrollScreen, SectionHeader } from "@/src/components/ui/Layout";
import { LinkPressable } from "@/src/components/ui/LinkPressable";
import { EmptyState, LoadingState, Notice } from "@/src/components/ui/States";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useLibrary, type ListSummary } from "@/src/context/LibraryContext";
import { useTheme } from "@/src/context/ThemeContext";
import { useCollectionsWaiting } from "@/src/hooks/useCollectSends";
import { useResponsive } from "@/src/hooks/useResponsive";
import { collectionLine } from "@/src/lib/sends";
import { radius, spacing } from "@/src/theme/colors";

export default function ListsScreen() {
  return (
    <ScrollScreen testID="lists-screen">
      <RequireAccount icon="movie" title="Your watchlists live here" message="Create lists, rate films, track what you watch.">
        <ListsContent />
      </RequireAccount>
    </ScrollScreen>
  );
}

function ListsContent() {
  const library = useLibrary();
  const router = useRouter();
  const { toast } = useFeedback();
  const { columns, pageWidth } = useResponsive();
  const [creating, setCreating] = useState(false);
  const cols = Math.min(columns(260, 4, pageWidth), 4);
  const cardWidth = Math.floor((pageWidth - spacing.md * (cols - 1)) / cols);
  const waiting = useCollectionsWaiting();

  if (!library.ready) return library.error ? <Notice tone="danger">{library.error}</Notice> : <LoadingState label="Loading your lists…" />;

  const plain = library.lists.filter((l) => !l.collection);
  const hasCollections = library.collections.length > 0 || waiting > 0;
  const card = (list: ListSummary) => (
    <ListCard key={list.id} list={list} width={cardWidth} onPress={() => router.push({ pathname: "/list/[id]", params: { id: list.id } })} />
  );

  return (
    <View style={{ gap: spacing.lg }}>
      <SectionHeader
        title="My lists"
        subtitle={`${plain.length} list${plain.length === 1 ? "" : "s"}`}
        subtitleTestID="my-lists-count"
        action={<Button title="New list" icon="add" onPress={() => setCreating(true)} testID="create-list" />}
      />
      {library.error ? <Notice tone="danger">{library.error}</Notice> : null}
      {plain.length === 0 ? (
        // Someone who has only collections gets a line, not an empty page above them.
        hasCollections ? (
          <AppText variant="muted" testID="no-own-lists">
            No lists of your own yet.
          </AppText>
        ) : (
          <EmptyState icon="playlist-add" title="No lists yet" message="Tap New list, then add movies from Discover." />
        )
      ) : (
        <View style={styles.grid} testID="my-lists">
          {plain.map(card)}
        </View>
      )}
      {hasCollections ? (
        <View style={{ gap: spacing.md }} testID="collections-section">
          <SectionHeader title="Collections" subtitle="From lists you sent or were sent" />
          {waiting ? (
            <Notice tone="warning" testID="collections-waiting">
              {waiting === 1 ? "Remove a collection to add this one" : `${waiting} collections are waiting: remove a collection to add them`}
            </Notice>
          ) : null}
          <View style={styles.grid}>{library.collections.map(card)}</View>
        </View>
      ) : null}
      <ListEditorSheet
        visible={creating}
        title="New list"
        submitLabel="Create list"
        onClose={() => setCreating(false)}
        onSubmit={async (draft) => {
          const id = await library.createList(draft);
          toast(`Created “${draft.name.trim()}”`);
          router.push({ pathname: "/list/[id]", params: { id } });
        }}
      />
    </View>
  );
}

function ListCard({ list, width, onPress }: { list: ListSummary; width: number; onPress: () => void }) {
  const { colors } = useTheme();
  const posters = [...list.posters, null, null, null, null].slice(0, 4);
  return (
    <LinkPressable
      href={`/list/${encodeURIComponent(list.id)}`}
      accessibilityLabel={`${list.name}, ${list.count} movies, ${list.visibility === "friends" ? "shared with friends" : "private"}`}
      onPress={onPress}
      testID={`list-card-${list.name}`}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.card,
        { width, backgroundColor: colors.surface, borderColor: hovered ? colors.primary : colors.border, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <View style={styles.mosaic}>
        {posters.map((p, i) => (
          <View key={i} style={styles.mosaicCell}>
            {p ? <Poster path={p} title={list.name} size="w185" rounded={false} fill /> : <View style={[styles.mosaicEmpty, { backgroundColor: colors.surfaceAlt }]} />}
          </View>
        ))}
      </View>
      <View style={{ padding: spacing.md, gap: 4 }}>
        <View style={styles.titleRow}>
          <AppText variant="heading" numberOfLines={1} style={{ flex: 1 }}>
            {list.name}
          </AppText>
          <MaterialIcons name={list.visibility === "friends" ? "group" : "lock"} size={18} color={colors.textMuted} />
        </View>
        <AppText variant="caption">
          {list.count} movie{list.count === 1 ? "" : "s"}
        </AppText>
        {list.collection ? (
          <AppText variant="muted" numberOfLines={2}>
            {collectionLine(list.collection)}
          </AppText>
        ) : null}
        {list.description ? (
          <AppText variant="muted" numberOfLines={2}>
            {list.description}
          </AppText>
        ) : null}
      </View>
    </LinkPressable>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  card: { borderRadius: radius.lg, borderWidth: 1, overflow: "hidden" },
  mosaic: { flexDirection: "row", aspectRatio: 2.2 },
  mosaicCell: { flex: 1, overflow: "hidden" },
  mosaicEmpty: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
});
