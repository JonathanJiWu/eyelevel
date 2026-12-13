/**
 * The editor's desk: the Discover programme (everything above the films on
 * Discover), every Editor's Choice list (drafts and published), the shelf
 * order, new lists, and copies of the built-in lists to edit.
 */
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { EditorGate } from "@/src/components/editorial/EditorGate";
import { NewListSheet, type NewListInput } from "@/src/components/editorial/EditorSheets";
import { ListCover, listMeta, StatusPill } from "@/src/components/editorial/parts";
import { AppText } from "@/src/components/ui/AppText";
import { Button, IconButton } from "@/src/components/ui/Button";
import { Card, ScrollScreen } from "@/src/components/ui/Layout";
import { EmptyState, ErrorState, LoadingState, Notice } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useTheme } from "@/src/context/ThemeContext";
import { createDraft, RANK_STEP, setShelfOrder } from "@/src/data/editorial";
import type { EditorialList } from "@/src/data/types";
import { BUILT_IN_LISTS, type BuiltInList } from "@/src/editorial/builtIn";
import { useCurated } from "@/src/hooks/useCurated";
import { useDrafts, usePublishedLists } from "@/src/hooks/useEditorial";
import { useProgrammeDraft, usePublishedProgramme, useStartProgramme } from "@/src/hooks/useProgramme";
import { useResponsive } from "@/src/hooks/useResponsive";
import { contentOf, countFilms, listStatus, type ListStatus } from "@/src/lib/editorial";
import { liveLenses, programmeHeading, programmeStatus } from "@/src/lib/programme";
import { friendlyError } from "@/src/lib/errors";
import { getFirebase } from "@/src/lib/firebase";
import { radius, spacing } from "@/src/theme/colors";

export default function EditorDeskScreen() {
  return (
    <EditorGate>
      <ScrollScreen>
        <Desk />
      </ScrollScreen>
    </EditorGate>
  );
}

function Desk() {
  const router = useRouter();
  const { profile } = useAuth();
  const { toast } = useFeedback();
  const { colors } = useTheme();
  const drafts = useDrafts(true);
  const shelf = usePublishedLists();
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const published = useMemo(() => new Map(shelf.lists.map((l) => [l.slug, l])), [shelf.lists]);
  const starters = BUILT_IN_LISTS.filter((s) => !drafts.lists.some((d) => d.slug === s.slug));
  const hidden = usePublishedProgramme().programme?.hiddenLists ?? [];
  const nextRank = drafts.lists.reduce((max, l) => Math.max(max, l.rank + RANK_STEP), 0);
  const curator = profile?.displayName ?? "";

  const create = async (input: NewListInput) => {
    const { db } = getFirebase();
    await createDraft(db, {
      slug: input.slug,
      rank: nextRank,
      content: { title: input.title, kicker: input.kicker, dek: "", curator, coverMovieId: null, sections: [{ id: "s1", title: "", period: "", note: "", films: [] }] },
    });
    setCreating(false);
    router.push({ pathname: "/editor/[slug]", params: { slug: input.slug } });
  };

  const fromStarter = async (starter: BuiltInList) => {
    setBusy(starter.slug);
    try {
      const { slug, ...content } = starter;
      await createDraft(getFirebase().db, { slug, rank: nextRank, content: { ...content, curator } });
      toast(`Draft created: ${starter.title}`);
      router.push({ pathname: "/editor/[slug]", params: { slug } });
    } catch (e) {
      toast(friendlyError(e, "Couldn't create the draft."), { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  const move = async (index: number, delta: -1 | 1) => {
    const order = [...drafts.lists];
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    setBusy("order");
    try {
      await setShelfOrder(
        getFirebase().db,
        order.map((l) => ({ slug: l.slug, published: published.has(l.slug) })),
      );
    } catch (e) {
      toast(friendlyError(e, "Couldn't change the order."), { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: spacing.xl }} testID="editor-desk">
      <View style={styles.header}>
        <View style={{ flex: 1, minWidth: 260, gap: 6 }}>
          <AppText variant="eyebrow" color={colors.primary}>
            Editor’s desk
          </AppText>
          <AppText variant="display" accessibilityRole="header" style={{ fontSize: 40, lineHeight: 44 }}>
            Editor’s Choice
          </AppText>
          <AppText style={{ maxWidth: 680, color: colors.text }}>
            Drafts are only visible to editors. Publishing puts a list on the Editor’s Choice shelf for everyone, ahead of the built-in lists. The Discover programme chooses
            which lists Discover features, the lenses and the heading.
          </AppText>
        </View>
        <View style={styles.headerButtons}>
          <Button title="New list" icon="add" onPress={() => setCreating(true)} testID="new-list" />
          <Button title="View the shelf" icon="open-in-new" variant="secondary" onPress={() => router.push("/editors-choice")} />
        </View>
      </View>

      <ProgrammeCard />

      <View style={{ gap: spacing.md }}>
        <AppText variant="title" accessibilityRole="header">
          Lists
        </AppText>
        {!drafts.ready ? (
          <LoadingState label="Loading lists…" />
        ) : drafts.error ? (
          <ErrorState message={drafts.error} />
        ) : drafts.lists.length === 0 ? (
          <EmptyState icon="edit-note" title="No lists yet" message="Start one from scratch, or edit a copy of one of the built-in lists below." />
        ) : (
          <View style={{ gap: spacing.sm }} testID="editor-lists">
            <AppText variant="caption">In shelf order. Published lists appear in this order in Editor’s Choice, before the built-in lists.</AppText>
            {drafts.lists.map((list, index) => (
              <DraftRow
                key={list.slug}
                list={list}
                status={listStatus(contentOf(list), published.get(list.slug) ?? null)}
                first={index === 0}
                last={index === drafts.lists.length - 1}
                busy={busy === "order" || !shelf.ready}
                onMove={(delta) => move(index, delta)}
              />
            ))}
          </View>
        )}
      </View>

      {drafts.ready && starters.length ? (
        <View style={{ gap: spacing.md }} testID="starter-lists">
          <View style={{ gap: 4 }}>
            <AppText variant="title" accessibilityRole="header">
              Built-in lists
            </AppText>
            <AppText variant="muted">
              Already on the shelf for everyone. To change one, create a draft from it: the draft is private until you publish it, and then it replaces the built-in version.
            </AppText>
          </View>
          {starters.map((starter) => (
            <Card key={starter.slug} testID={`starter-${starter.slug}`}>
              <View style={styles.starter}>
                <ListCover list={starter} fadeTo={colors.surface} fade="none" style={styles.starterCover} />
                <View style={{ flex: 1, gap: 4, minWidth: 220 }}>
                  <AppText variant="eyebrow" color={colors.primary}>
                    {starter.kicker}
                  </AppText>
                  <AppText variant="heading">{starter.title}</AppText>
                  <AppText variant="caption">{listMeta(starter)}</AppText>
                  {hidden.includes(starter.slug) ? (
                    <AppText variant="caption" color={colors.warning} testID={`starter-hidden-${starter.slug}`}>
                      Off the shelf: the Discover programme leaves it out.
                    </AppText>
                  ) : null}
                  <AppText variant="muted" numberOfLines={3}>
                    {starter.dek}
                  </AppText>
                </View>
                <Button
                  title="Create draft"
                  icon="library-add"
                  loading={busy === starter.slug}
                  onPress={() => fromStarter(starter)}
                  testID={`use-starter-${starter.slug}`}
                />
              </View>
            </Card>
          ))}
        </View>
      ) : null}

      <NewListSheet visible={creating} onClose={() => setCreating(false)} onCreate={create} />
    </View>
  );
}

/** The Discover programme: its state, and the way into its editor. */
function ProgrammeCard() {
  const router = useRouter();
  const draft = useProgrammeDraft(true);
  const published = usePublishedProgramme();
  const curated = useCurated();
  const starter = useStartProgramme();
  const programme = draft.draft;
  const status = programme && published.ready ? programmeStatus(programme, published.programme) : null;
  const live = published.programme;
  const summary = live
    ? `On Discover now: “${programmeHeading(live).title}”, ${count(liveLenses(live.lenses).length, "lens", "lenses")}, ${count(live.picks.length, "featured list", "featured lists")}${
        live.hiddenLists.length ? `, ${count(live.hiddenLists.length, "built-in list", "built-in lists")} off the shelf` : ""
      }.`
    : `On Discover now: the built-in programme (“Now showing”, ${count(curated.lenses.length, "lens", "lenses")} and the first lists on the shelf).`;
  return (
    <Card testID="programme-card">
      <View style={styles.starter}>
        <View style={{ flex: 1, gap: 4, minWidth: 240 }}>
          <View style={styles.rowTitle}>
            <AppText variant="title" accessibilityRole="header">
              Discover programme
            </AppText>
            {status ? <StatusPill status={status} testID="programme-card-status" /> : null}
          </View>
          <AppText variant="muted">Everything above the films on Discover: the Editor’s Choice lists it features, the lenses and the heading, and which built-in lists stay on the shelf.</AppText>
          <AppText variant="caption" testID="programme-summary">
            {summary}
          </AppText>
          {draft.missingRules ? (
            <Notice tone="warning">The database rules don’t include the programme yet. Publish the latest firestore.rules in the Firebase console, then reload.</Notice>
          ) : draft.error ? (
            <Notice tone="danger">{draft.error}</Notice>
          ) : null}
        </View>
        {!draft.ready || draft.error ? null : programme ? (
          <Button title="Edit programme" icon="edit" onPress={() => router.push("/editor/programme")} testID="programme-edit" />
        ) : (
          <Button
            title="Start the programme"
            icon="dashboard-customize"
            loading={starter.busy}
            disabled={!starter.ready}
            onPress={() => void starter.start({ open: true })}
            testID="programme-start"
          />
        )}
      </View>
    </Card>
  );
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function DraftRow({
  list,
  status,
  first,
  last,
  busy,
  onMove,
}: {
  list: EditorialList;
  status: ListStatus;
  first: boolean;
  last: boolean;
  busy: boolean;
  onMove: (delta: -1 | 1) => void;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const { isPhone } = useResponsive();
  const edited = list.updatedAt ? list.updatedAt.toDate().toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : null;
  return (
    <View style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }]} testID={`draft-${list.slug}`}>
      {!isPhone ? <ListCover list={list} fadeTo={colors.surface} fade="none" style={styles.rowCover} /> : null}
      <View style={{ flex: 1, gap: 4 }}>
        <View style={styles.rowTitle}>
          <AppText variant="heading" style={{ flexShrink: 1 }}>
            {list.title}
          </AppText>
          <StatusPill status={status} testID={`draft-status-${list.slug}`} />
        </View>
        <AppText variant="caption">
          {[countFilms(list) ? listMeta(list) : "No films yet", edited ? `Edited ${edited}` : null].filter(Boolean).join(" · ")}
        </AppText>
        <View style={styles.rowButtons}>
          <Button title="Edit" icon="edit" size="sm" onPress={() => router.push({ pathname: "/editor/[slug]", params: { slug: list.slug } })} testID={`edit-${list.slug}`} />
          {status !== "draft" ? (
            <Button
              title="View"
              icon="open-in-new"
              size="sm"
              variant="secondary"
              onPress={() => router.push({ pathname: "/editors-choice/[slug]", params: { slug: list.slug } })}
              testID={`view-${list.slug}`}
            />
          ) : null}
        </View>
      </View>
      <View>
        <IconButton icon="arrow-upward" label={`Move ${list.title} up`} disabled={first || busy} onPress={() => onMove(-1)} testID={`up-${list.slug}`} />
        <IconButton icon="arrow-downward" label={`Move ${list.title} down`} disabled={last || busy} onPress={() => onMove(1)} testID={`down-${list.slug}`} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: spacing.md },
  headerButtons: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  starter: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.lg },
  starterCover: { width: 160, aspectRatio: 16 / 9, borderRadius: radius.md },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  rowCover: { width: 140, aspectRatio: 16 / 9, borderRadius: radius.md },
  rowTitle: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  rowButtons: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: 4 },
});
