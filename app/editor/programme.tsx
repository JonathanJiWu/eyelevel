/**
 * The Discover programme: everything above the films on Discover (the
 * Editor's Choice lists featured there, the lenses and the heading) and which
 * built-in lists are on the Editor's Choice shelf. Same method as a list:
 * changes save themselves to a draft only editors can see, shortly after the
 * editor stops typing, and publishing puts the draft on Discover in one step.
 */
import { Stack, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { AutoHideBar, BARS_SCROLL_THROTTLE, useHideBarsOnScroll } from "@/src/components/AutoHideBars";
import { EditorGate } from "@/src/components/editorial/EditorGate";
import { EditorsChoiceRow } from "@/src/components/editorial/EditorsChoiceStrip";
import { ListCover, listMeta, StatusPill } from "@/src/components/editorial/parts";
import { FeatureListSheet, NewLensSheet, type NewLensInput } from "@/src/components/editorial/ProgrammeSheets";
import { ActiveFilters } from "@/src/components/movies/ActiveFilters";
import { DiscoverHeading } from "@/src/components/movies/DiscoverHeading";
import { FilterSheet } from "@/src/components/movies/FilterSheet";
import { LensRow } from "@/src/components/movies/LensRow";
import { Poster } from "@/src/components/movies/Poster";
import { AppText } from "@/src/components/ui/AppText";
import { Button, IconButton } from "@/src/components/ui/Button";
import { Segmented } from "@/src/components/ui/Chip";
import { Card, Container, ToggleRow } from "@/src/components/ui/Layout";
import { EmptyState, ErrorState, LoadingState, Notice, Skeleton } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useTheme } from "@/src/context/ThemeContext";
import { deleteProgramme, publishProgramme, saveProgrammeDraft, unpublishProgramme } from "@/src/data/programme";
import { PROGRAMME_LIMITS as P, type EditorialList, type Programme, type ProgrammeContent } from "@/src/data/types";
import { BUILT_IN_LISTS, withBuiltIns } from "@/src/editorial/builtIn";
import { useCurated } from "@/src/hooks/useCurated";
import { usePublishedLists } from "@/src/hooks/useEditorial";
import { useMovieFeed } from "@/src/hooks/useMovieFeed";
import { useProgrammeDraft, usePublishedProgramme, useStartProgramme } from "@/src/hooks/useProgramme";
import { useResponsive } from "@/src/hooks/useResponsive";
import { friendlyError } from "@/src/lib/errors";
import { getFirebase } from "@/src/lib/firebase";
import { filtersToParams, hasActiveCriteria, parseFilters, type MovieFilters } from "@/src/lib/filters";
import {
  addLens,
  cleanProgramme,
  DEFAULT_HEADING,
  featuredLists,
  lensNumber,
  lensProblem,
  liveLenses,
  moveLens,
  movePick,
  newLensId,
  programmeContent,
  programmeHeading,
  programmeProblem,
  programmeStatus,
  removeLens,
  sameProgramme,
  setListHidden,
  togglePick,
  updateLens,
} from "@/src/lib/programme";
import { radius, spacing } from "@/src/theme/colors";
import type { Lens } from "@/src/types/movies";

/** How long the editor has to pause typing before changes are saved. */
const AUTOSAVE_MS = 1200;

export default function ProgrammeScreen() {
  return (
    <EditorGate>
      <ProgrammeLoader />
    </EditorGate>
  );
}

function ProgrammeLoader() {
  const draft = useProgrammeDraft(true);
  const published = usePublishedProgramme();
  const starter = useStartProgramme();
  if (!draft.ready) return <LoadingState label="Loading the programme…" />;
  if (draft.error) {
    return <ErrorState message={draft.missingRules ? `${draft.error} Publish the latest firestore.rules in the Firebase console, then reload.` : draft.error} />;
  }
  if (!draft.draft) {
    return (
      <EmptyState
        icon="dashboard-customize"
        title="No programme yet"
        message="Discover shows its built-in heading, lenses and lists. Start a programme from them: nothing changes on Discover until you publish it."
        actionLabel={starter.busy || !starter.ready ? "Getting ready…" : "Start the programme"}
        onAction={starter.busy || !starter.ready ? undefined : () => void starter.start({ open: false })}
        testID="programme-empty"
      />
    );
  }
  return <ProgrammeEditor draft={draft.draft} published={published.ready ? published.programme : undefined} />;
}

type Mode = "edit" | "preview";
type SaveState = "idle" | "saving" | "error";

/** The draft as last saved (`base`) and as the editor has it now (`local`). */
interface Doc {
  base: ProgrammeContent;
  local: ProgrammeContent;
}

function ProgrammeEditor({ draft, published }: { draft: Programme; published: Programme | null | undefined }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { toast, confirm } = useFeedback();
  const { isPhone } = useResponsive();
  const curated = useCurated();
  const shelfLists = usePublishedLists();
  const incoming = useMemo(() => programmeContent(draft), [draft]);
  const [doc, setDoc] = useState<Doc>(() => ({ base: incoming, local: incoming }));
  const [mode, setMode] = useState<Mode>("edit");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [working, setWorking] = useState<"publish" | "unpublish" | "delete" | null>(null);
  const [openLens, setOpenLens] = useState<string | null>(null);
  const [filterLens, setFilterLens] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"new-lens" | "feature" | null>(null);
  const [previewLens, setPreviewLens] = useState<string | null>(null);
  const latest = useRef(doc);
  const deleted = useRef(false);
  // The edits whose save failed: they aren't retried until something changes.
  const failed = useRef<ProgrammeContent | null>(null);

  // Take in changes from the database (another tab or editor) unless they
  // would overwrite edits that haven't been saved yet.
  useEffect(() => {
    setDoc((prev) => {
      if (sameProgramme(incoming, prev.local)) return { base: incoming, local: prev.local };
      if (sameProgramme(incoming, prev.base)) return prev;
      if (sameProgramme(prev.local, prev.base)) return { base: incoming, local: incoming };
      return prev;
    });
  }, [incoming]);

  useEffect(() => {
    latest.current = doc;
  });

  const clean = useMemo(() => cleanProgramme(doc.local), [doc.local]);
  const dirty = useMemo(() => !sameProgramme(doc.local, doc.base), [doc]);
  const status = published === undefined ? null : programmeStatus(clean, published);
  const problem = programmeProblem(clean);

  const save = useCallback(async (content: ProgrammeContent) => {
    const snapshot = cleanProgramme(content);
    setSaveState("saving");
    try {
      await saveProgrammeDraft(getFirebase().db, snapshot);
      failed.current = null;
      setDoc((prev) => ({ base: snapshot, local: prev.local }));
      setSaveState("idle");
      setSaveError(null);
      setSavedAt(new Date());
    } catch (e) {
      failed.current = content;
      setSaveState("error");
      setSaveError(friendlyError(e, "Couldn't save your changes."));
    }
  }, []);

  // Autosave once typing pauses.
  useEffect(() => {
    if (!dirty || saveState === "saving" || working) return;
    if (saveState === "error" && failed.current === doc.local) return;
    const timer = setTimeout(() => void save(doc.local), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [dirty, saveState, working, doc.local, save]);

  // Leaving the editor saves what's pending; closing the tab asks first.
  useEffect(
    () => () => {
      const { base, local } = latest.current;
      if (deleted.current || sameProgramme(local, base)) return;
      saveProgrammeDraft(getFirebase().db, cleanProgramme(local)).catch(() => undefined);
    },
    [],
  );
  const unsaved = dirty || saveState === "saving";
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined" || !unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const edit = useCallback((change: (content: ProgrammeContent) => ProgrammeContent) => {
    setDoc((prev) => ({ ...prev, local: change(prev.local) }));
  }, []);

  const setField = (field: "eyebrow" | "title" | "note", value: string) => edit((c) => ({ ...c, [field]: value }));

  // ---- Editor's Choice ------------------------------------------------------

  // The shelf as it will be once this programme is published.
  const shelf = useMemo(() => withBuiltIns(shelfLists.lists, clean.hiddenLists), [shelfLists.lists, clean.hiddenLists]);
  const featured = featuredLists(shelf, clean.picks, P.picks);
  // Until the published lists arrive, a pick may just not be loaded yet.
  const missingPicks = shelfLists.ready ? clean.picks.filter((slug) => !shelf.some((l) => l.slug === slug)) : [];
  const replaced = useMemo(() => new Set(shelfLists.lists.map((l) => l.slug)), [shelfLists.lists]);
  const builtIns = BUILT_IN_LISTS.filter((l) => !replaced.has(l.slug));

  // ---- Lenses ---------------------------------------------------------------

  const lenses = doc.local.lenses;
  const problems = useMemo(() => new Map(clean.lenses.map((lens, i) => [lens.id, lensProblem(lens, i, clean.lenses)])), [clean.lenses]);
  const missingBuiltInLenses = curated.lenses.filter((l) => !lenses.some((mine) => mine.id === l.id));
  const lensesFull = lenses.length >= P.lenses;

  const createLens = ({ title, blurb }: NewLensInput) => {
    const id = newLensId(title, latest.current.local.lenses);
    edit((c) => addLens(c, { id, title, blurb, params: {} }));
    setSheet(null);
    setOpenLens(id);
    setFilterLens(id);
  };

  const removeWithUndo = (lens: Lens) => {
    const index = latest.current.local.lenses.findIndex((l) => l.id === lens.id);
    edit((c) => removeLens(c, lens.id));
    if (openLens === lens.id) setOpenLens(null);
    // Undo puts the lens back where it was and keeps any edits made since.
    toast(`Removed “${lens.title.trim() || "Untitled lens"}”`, { type: "info", actionLabel: "Undo", onAction: () => edit((c) => addLens(c, lens, index)) });
  };

  const filterTarget = filterLens ? lenses.find((l) => l.id === filterLens) : undefined;
  const filterTargetFilters = useMemo(() => parseFilters(filterTarget?.params ?? {}), [filterTarget?.params]);

  // ---- Publishing -----------------------------------------------------------

  const publish = async () => {
    if (problem) return toast(problem, { type: "error" });
    const first = status !== "changed" && status !== "published";
    const ok = await confirm({
      title: first ? "Publish the programme?" : "Publish your changes?",
      message: first
        ? "Discover’s featured lists, lenses and heading change for everyone who uses eyelevel."
        : "Everyone will see the updated Discover straight away.",
      confirmLabel: first ? "Publish" : "Publish changes",
    });
    if (!ok) return;
    setWorking("publish");
    try {
      await publishProgramme(getFirebase().db, draft, clean);
      setDoc((prev) => ({ base: clean, local: prev.local }));
      setSavedAt(new Date());
      toast(first ? "Programme published" : "Changes published", { actionLabel: "View", onAction: () => router.push("/") });
    } catch (e) {
      toast(friendlyError(e, "Couldn't publish the programme."), { type: "error" });
    } finally {
      setWorking(null);
    }
  };

  const unpublish = async () => {
    const ok = await confirm({
      title: "Unpublish the programme?",
      message: "Discover goes back to its built-in heading, lenses and lists. The draft stays here, and you can publish it again at any time.",
      confirmLabel: "Unpublish",
      destructive: true,
    });
    if (!ok) return;
    setWorking("unpublish");
    try {
      await unpublishProgramme(getFirebase().db);
      toast("Unpublished. The draft is still here.", { type: "info" });
    } catch (e) {
      toast(friendlyError(e, "Couldn't unpublish the programme."), { type: "error" });
    } finally {
      setWorking(null);
    }
  };

  const discard = async () => {
    if (!published) return;
    const ok = await confirm({
      title: "Discard your changes?",
      message: "The draft goes back to the programme that’s on Discover now.",
      confirmLabel: "Discard changes",
      destructive: true,
    });
    if (ok) edit(() => programmeContent(published));
  };

  const remove = async () => {
    const ok = await confirm({
      title: "Delete the programme?",
      message: published
        ? "This deletes the draft and puts Discover back to its built-in heading, lenses and lists for everyone. It can’t be undone."
        : "This deletes the draft. It can’t be undone.",
      confirmLabel: "Delete programme",
      destructive: true,
    });
    if (!ok) return;
    setWorking("delete");
    deleted.current = true;
    try {
      await deleteProgramme(getFirebase().db);
      toast("Deleted the programme", { type: "info" });
      router.dismissTo("/editor");
    } catch (e) {
      deleted.current = false;
      setWorking(null);
      toast(friendlyError(e, "Couldn't delete the programme."), { type: "error" });
    }
  };

  // ---- Rendering ------------------------------------------------------------

  const hideBarsOnScroll = useHideBarsOnScroll();
  const heading = programmeHeading(clean);
  const shownLenses = useMemo(() => liveLenses(clean.lenses), [clean.lenses]);
  const activePreviewLens = shownLenses.find((l) => l.id === previewLens) ?? null;

  const saveLabel =
    saveState === "saving"
      ? "Saving…"
      : saveState === "error"
        ? "Couldn’t save"
        : dirty
          ? "Unsaved changes"
          : savedAt
            ? `Saved ${savedAt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
            : "All changes saved";

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="programme-editor">
      <Stack.Screen options={{ title: "Discover programme" }} />
      <AutoHideBar style={[styles.toolbar, { borderBottomColor: colors.border, backgroundColor: colors.background }]}>
        <Container style={styles.toolbarInner}>
          <View style={styles.toolbarStatus}>
            {status ? <StatusPill status={status} testID="programme-status" /> : null}
            <AppText variant="caption" color={saveState === "error" ? colors.danger : colors.textMuted} testID="save-state" numberOfLines={1}>
              {saveLabel}
            </AppText>
            {saveState === "error" ? <Button title="Retry" size="sm" variant="ghost" onPress={() => void save(doc.local)} testID="save-retry" /> : null}
          </View>
          <View style={styles.toolbarActions}>
            <Segmented
              value={mode}
              onChange={setMode}
              testID="programme-mode"
              options={[
                { value: "edit", label: "Edit" },
                { value: "preview", label: "Preview" },
              ]}
            />
            {status === "published" ? (
              <Button
                title={isPhone ? "View" : "View Discover"}
                icon="open-in-new"
                variant="secondary"
                size="sm"
                onPress={() => router.push("/")}
                testID="view-discover"
              />
            ) : (
              <Button
                title={status === "changed" ? (isPhone ? "Publish" : "Publish changes") : "Publish"}
                icon="publish"
                size="sm"
                loading={working === "publish"}
                disabled={Boolean(working) || status === null}
                onPress={publish}
                testID="publish-programme"
              />
            )}
          </View>
        </Container>
      </AutoHideBar>

      {saveState === "error" && saveError ? (
        <Container style={{ paddingTop: spacing.md }}>
          <Notice tone="danger">{`${saveError} Your edits are kept on this page; try again in a moment.`}</Notice>
        </Container>
      ) : null}

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingVertical: spacing.lg, paddingBottom: 80 }}
        keyboardShouldPersistTaps="handled"
        onScroll={hideBarsOnScroll}
        scrollEventThrottle={BARS_SCROLL_THROTTLE}
        testID="programme-body"
      >
        {mode === "preview" ? (
          <Container>
            <View style={{ gap: spacing.md }} testID="programme-preview">
            <Notice icon="visibility">
              {status === "published" ? "The top of Discover, as everyone sees it now." : "Preview: the top of Discover once you publish."}
            </Notice>
            <EditorsChoiceRow ready={shelfLists.ready} shelf={shelf} picks={clean.picks} />
            <LensRow
              lenses={shownLenses}
              loading={false}
              active={activePreviewLens?.id ?? null}
              onSelect={(lens) => setPreviewLens((id) => (id === lens.id ? null : lens.id))}
            />
            <DiscoverHeading
              eyebrow={activePreviewLens ? "Lens" : heading.eyebrow}
              title={activePreviewLens ? activePreviewLens.title : heading.title}
              note={activePreviewLens ? activePreviewLens.blurb : heading.note}
            />
            {activePreviewLens ? <LensPreview filters={parseFilters(activePreviewLens.params)} /> : <AppText variant="caption">The films follow here.</AppText>}
            </View>
          </Container>
        ) : (
          <Container style={{ gap: spacing.xl }}>
            <Pressable onPress={() => router.dismissTo("/editor")} accessibilityRole="link" style={{ alignSelf: "flex-start" }}>
              <AppText variant="label" color={colors.primary}>
                ← Editor’s desk
              </AppText>
            </Pressable>

            <View style={{ gap: 6 }}>
              <AppText variant="display" accessibilityRole="header" style={{ fontSize: isPhone ? 32 : 40, lineHeight: isPhone ? 36 : 44 }}>
                Discover programme
              </AppText>
              <AppText style={{ maxWidth: 680, color: colors.text }}>
                Everything above the films on Discover, in the order it appears there. Only editors see this draft; publish it to put it on Discover.
              </AppText>
            </View>

            {/* ---- Editor's Choice on Discover ---- */}
            <View style={{ gap: spacing.md }} testID="programme-picks">
              <SectionHead
                title="Editor’s Choice"
                caption={`The row of lists at the top. The lists you feature come first, in this order, and the rest of the row is filled from the top of the shelf. Wide screens show ${P.picks} lists, narrower ones 2.`}
                action={<Button title="Feature lists" icon="playlist-add" variant="secondary" size="sm" onPress={() => setSheet("feature")} testID="feature-lists" />}
              />
              {featured.map((list) => {
                const position = clean.picks.indexOf(list.slug);
                return position >= 0 ? (
                  <PickRow
                    key={list.slug}
                    list={list}
                    position={position}
                    count={clean.picks.length}
                    onMove={(delta) => edit((c) => movePick(c, list.slug, delta))}
                    onRemove={() => edit((c) => togglePick(c, list.slug))}
                  />
                ) : (
                  <FillRow key={list.slug} list={list} />
                );
              })}
              {missingPicks.map((slug) => (
                <View key={slug} style={[styles.pickRow, { borderColor: colors.border }]} testID={`programme-pick-missing-${slug}`}>
                  <AppText variant="muted" style={{ flex: 1 }}>
                    {`“${slug}” isn’t on the shelf any more, so Discover skips it.`}
                  </AppText>
                  <IconButton icon="close" label={`Stop featuring ${slug}`} onPress={() => edit((c) => togglePick(c, slug))} />
                </View>
              ))}
            </View>

            {/* ---- Lenses ---- */}
            <View style={{ gap: spacing.md }} testID="programme-lenses">
              <SectionHead
                title="Lenses"
                caption={`${lenses.length} of ${P.lenses} lenses, numbered in the order they appear on Discover. A lens is a set of filters with a name.`}
                action={
                  <Button title="Add a lens" icon="add" variant="secondary" size="sm" disabled={lensesFull} onPress={() => setSheet("new-lens")} testID="add-lens" />
                }
              />
              {lenses.length === 0 ? <Notice icon="info">No lenses: Discover won’t show the lens row.</Notice> : null}
              {lenses.map((lens, index) => (
                <LensCard
                  key={lens.id}
                  lens={lens}
                  index={index}
                  count={lenses.length}
                  problem={problems.get(lens.id) ?? null}
                  open={openLens === lens.id}
                  onToggle={() => setOpenLens((id) => (id === lens.id ? null : lens.id))}
                  onChange={(patch) => edit((c) => updateLens(c, lens.id, patch))}
                  onMove={(delta) => edit((c) => moveLens(c, lens.id, delta))}
                  onRemove={() => removeWithUndo(lens)}
                  onChooseFilters={() => setFilterLens(lens.id)}
                />
              ))}
              {missingBuiltInLenses.length ? (
                <View style={{ gap: spacing.sm }} testID="builtin-lenses">
                  <AppText variant="label">Built-in lenses you’ve left out</AppText>
                  {missingBuiltInLenses.map((lens) => (
                    <View key={lens.id} style={[styles.pickRow, { borderColor: colors.border }]}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <AppText variant="label">{lens.title}</AppText>
                        <AppText variant="caption" numberOfLines={1}>
                          {lens.blurb}
                        </AppText>
                      </View>
                      <Button
                        title="Add back"
                        icon="add"
                        size="sm"
                        variant="secondary"
                        disabled={lensesFull}
                        onPress={() => edit((c) => addLens(c, lens))}
                        testID={`lens-restore-${lens.id}`}
                      />
                    </View>
                  ))}
                </View>
              ) : null}
            </View>

            {/* ---- Heading ---- */}
            <Card style={{ gap: spacing.md }}>
              <SectionHead title="Heading" caption="Over the films when Discover opens, before any search or filter." />
              <TextField
                label="Small line above"
                value={doc.local.eyebrow}
                onChangeText={(v) => setField("eyebrow", v)}
                maxLength={P.eyebrow}
                placeholder={DEFAULT_HEADING.eyebrow}
                helper="Leave it empty for none."
                testID="programme-eyebrow"
              />
              <TextField
                label="Heading"
                value={doc.local.title}
                onChangeText={(v) => setField("title", v)}
                maxLength={P.title}
                placeholder={DEFAULT_HEADING.title}
                error={clean.title ? undefined : "Discover needs a heading. You can publish once it has one."}
                testID="programme-title"
              />
              <TextField
                label="Note (optional)"
                value={doc.local.note}
                onChangeText={(v) => setField("note", v)}
                maxLength={P.note}
                placeholder="A line under the heading, e.g. this week’s theme."
                helper={`${doc.local.note.length}/${P.note}`}
                testID="programme-note"
              />
            </Card>

            {/* ---- The shelf ---- */}
            <Card style={{ gap: spacing.sm }} testID="programme-shelf">
              <SectionHead
                title="Built-in lists on the shelf"
                caption="The Editor’s Choice lists that come with eyelevel. Switch one off to leave it off the shelf and Discover. To change one, create a draft from it on the editor’s desk; once published, your version replaces it."
              />
              {builtIns.map((list) => (
                <ToggleRow
                  key={list.slug}
                  label={list.title}
                  description={listMeta(list)}
                  value={!clean.hiddenLists.includes(list.slug)}
                  onValueChange={(on) => edit((c) => setListHidden(c, list.slug, !on))}
                  testID={`shelf-${list.slug}`}
                />
              ))}
            </Card>

            {/* ---- Publishing ---- */}
            <Card style={{ gap: spacing.md }}>
              <AppText variant="heading">Publishing</AppText>
              <AppText variant="muted" testID="programme-publishing">
                {status === "draft" || status === null
                  ? "Only editors can see this draft. Discover shows its built-in programme until you publish."
                  : status === "changed"
                    ? "This programme is on Discover. Your latest changes are saved in the draft but aren’t public until you publish them."
                    : "This programme is on Discover and up to date."}
              </AppText>
              {problem ? <Notice tone="warning">{`Before publishing: ${problem}`}</Notice> : null}
              <View style={styles.dangerRow}>
                {status === "changed" ? (
                  <Button title="Discard changes" icon="undo" variant="outline" disabled={Boolean(working)} onPress={discard} testID="discard-programme" />
                ) : null}
                {published ? (
                  <Button
                    title="Unpublish"
                    icon="visibility-off"
                    variant="outline"
                    loading={working === "unpublish"}
                    disabled={Boolean(working)}
                    onPress={unpublish}
                    testID="unpublish-programme"
                  />
                ) : null}
                <Button
                  title="Delete programme"
                  icon="delete-outline"
                  variant="danger"
                  loading={working === "delete"}
                  disabled={Boolean(working)}
                  onPress={remove}
                  testID="delete-programme"
                />
              </View>
            </Card>
          </Container>
        )}
      </ScrollView>

      <NewLensSheet visible={sheet === "new-lens"} onClose={() => setSheet(null)} onCreate={createLens} />
      <FeatureListSheet
        visible={sheet === "feature"}
        shelf={shelf}
        picks={clean.picks}
        onToggle={(slug) => edit((c) => togglePick(c, slug))}
        onClose={() => setSheet(null)}
      />
      <FilterSheet
        visible={Boolean(filterTarget)}
        filters={filterTargetFilters}
        onApply={(filters) => filterTarget && edit((c) => updateLens(c, filterTarget.id, { params: filtersToParams(filters) }))}
        onClose={() => setFilterLens(null)}
      />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

function SectionHead({ title, caption, action }: { title: string; caption?: string; action?: React.ReactNode }) {
  return (
    <View style={styles.sectionHead}>
      <View style={{ flex: 1, minWidth: 240, gap: 2 }}>
        <AppText variant="title" accessibilityRole="header">
          {title}
        </AppText>
        {caption ? <AppText variant="caption">{caption}</AppText> : null}
      </View>
      {action}
    </View>
  );
}

function PickRow({
  list,
  position,
  count,
  onMove,
  onRemove,
}: {
  list: EditorialList;
  position: number;
  count: number;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.pickRow, { backgroundColor: colors.surface, borderColor: colors.primary }]} testID={`programme-pick-${list.slug}`}>
      <ListCover list={list} size="w300" fade="none" fadeTo={colors.surface} style={styles.pickThumb} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <AppText variant="eyebrow" color={colors.primary}>
          {`Featured · ${position + 1}`}
        </AppText>
        <AppText variant="label" numberOfLines={1}>
          {list.title}
        </AppText>
        <AppText variant="caption" numberOfLines={1}>
          {listMeta(list)}
        </AppText>
      </View>
      <View style={styles.rowButtons}>
        <IconButton icon="arrow-upward" label={`Move ${list.title} up`} disabled={position === 0} onPress={() => onMove(-1)} testID={`pick-up-${list.slug}`} />
        <IconButton icon="arrow-downward" label={`Move ${list.title} down`} disabled={position >= count - 1} onPress={() => onMove(1)} testID={`pick-down-${list.slug}`} />
        <IconButton icon="close" label={`Stop featuring ${list.title}`} onPress={onRemove} testID={`pick-remove-${list.slug}`} />
      </View>
    </View>
  );
}

/** A place in the row the editor hasn't chosen: filled from the top of the shelf. */
function FillRow({ list }: { list: EditorialList }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.pickRow, { borderColor: colors.border, borderStyle: "dashed" }]} testID={`programme-fill-${list.slug}`}>
      <ListCover list={list} size="w300" fade="none" fadeTo={colors.surface} style={[styles.pickThumb, { opacity: 0.6 }]} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <AppText variant="eyebrow">From the top of the shelf</AppText>
        <AppText variant="label" numberOfLines={1} color={colors.textMuted}>
          {list.title}
        </AppText>
      </View>
    </View>
  );
}

function LensCard({
  lens,
  index,
  count,
  problem,
  open,
  onToggle,
  onChange,
  onMove,
  onRemove,
  onChooseFilters,
}: {
  lens: Lens;
  index: number;
  count: number;
  problem: string | null;
  open: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<Omit<Lens, "id">>) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
  onChooseFilters: () => void;
}) {
  const { colors } = useTheme();
  const { isPhone } = useResponsive();
  const filters = useMemo(() => parseFilters(lens.params), [lens.params]);
  const title = lens.title.trim() || "Untitled lens";
  return (
    <View style={[styles.lensCard, { backgroundColor: colors.surface, borderColor: open ? colors.primary : colors.border }]} testID={`programme-lens-${lens.id}`}>
      {/* On a phone the buttons go under the title, so the title keeps the width. */}
      <View style={[styles.lensHead, isPhone && styles.lensHeadStacked]}>
        <View style={isPhone ? { gap: 2 } : { flex: 1, minWidth: 0, gap: 2 }}>
          <AppText variant="eyebrow" color={colors.primary}>
            {lensNumber(index)}
          </AppText>
          <AppText variant="heading" color={lens.title.trim() ? undefined : colors.textMuted} numberOfLines={1}>
            {title}
          </AppText>
          {lens.blurb.trim() ? (
            <AppText variant="caption" numberOfLines={2}>
              {lens.blurb}
            </AppText>
          ) : null}
          {problem ? (
            <AppText variant="caption" color={colors.warning} testID={`lens-problem-${lens.id}`}>
              {problem}
            </AppText>
          ) : null}
        </View>
        <View style={[styles.rowButtons, isPhone && { justifyContent: "flex-start" }]}>
          <Button
            title={open ? "Done" : "Edit"}
            icon={open ? "check" : "edit"}
            size="sm"
            variant={open ? "primary" : "secondary"}
            onPress={onToggle}
            accessibilityLabel={open ? `Done editing ${title}` : `Edit ${title}`}
            testID={`lens-edit-${lens.id}`}
          />
          <IconButton icon="arrow-upward" label={`Move ${title} up`} disabled={index === 0} onPress={() => onMove(-1)} testID={`lens-up-${lens.id}`} />
          <IconButton icon="arrow-downward" label={`Move ${title} down`} disabled={index >= count - 1} onPress={() => onMove(1)} testID={`lens-down-${lens.id}`} />
          <IconButton icon="delete-outline" label={`Remove ${title}`} onPress={onRemove} testID={`lens-remove-${lens.id}`} />
        </View>
      </View>
      {open ? (
        <View style={{ gap: spacing.md }}>
          <TextField label="Title" value={lens.title} onChangeText={(v) => onChange({ title: v })} maxLength={P.lensTitle} testID={`lens-title-${lens.id}`} />
          <TextField
            label="Line under the title"
            value={lens.blurb}
            onChangeText={(v) => onChange({ blurb: v })}
            maxLength={P.lensBlurb}
            helper={`${lens.blurb.length}/${P.lensBlurb} · Discover shows two short lines of it.`}
            testID={`lens-blurb-${lens.id}`}
          />
          <View style={{ gap: spacing.sm }}>
            <View style={styles.filtersHead}>
              <AppText variant="label" style={{ flex: 1 }}>
                Filters
              </AppText>
              <Button title="Choose filters" icon="tune" size="sm" variant="secondary" onPress={onChooseFilters} testID={`lens-filters-${lens.id}`} />
            </View>
            {hasActiveCriteria(filters) ? (
              <ActiveFilters filters={filters} onChange={(next) => onChange({ params: filtersToParams(next) })} servicesToggle={false} />
            ) : (
              <AppText variant="muted">No filters yet.</AppText>
            )}
          </View>
          {hasActiveCriteria(filters) ? <LensPreview filters={filters} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/** How many films a lens finds, and the first of them. */
function LensPreview({ filters }: { filters: MovieFilters }) {
  const feed = useMovieFeed("", filters);
  const films = feed.movies.slice(0, 12);
  return (
    <View style={{ gap: spacing.sm }} testID="lens-preview">
      <AppText variant="caption" testID="lens-preview-count">
        {feed.status === "loading"
          ? "Finding films…"
          : feed.status === "error"
            ? "Couldn’t load the films for these filters."
            : feed.totalResults
              ? `${feed.meta?.estimatedTotal ? "About " : ""}${feed.totalResults.toLocaleString()} ${feed.totalResults === 1 ? "film" : "films"}, starting with:`
              : "No films match these filters."}
      </AppText>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
        {feed.status === "loading"
          ? Array.from({ length: 8 }, (_, i) => <Skeleton key={i} width={64} height={96} />)
          : films.map((movie) => (
              <View key={movie.id} style={{ width: 64, gap: 4 }}>
                <Poster path={movie.posterPath} title={movie.title} size="w185" />
                <AppText variant="caption" numberOfLines={1}>
                  {movie.title}
                </AppText>
              </View>
            ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  toolbar: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: spacing.sm },
  toolbarInner: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  toolbarStatus: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexShrink: 1, minHeight: 36 },
  toolbarActions: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  sectionHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: spacing.md },
  pickRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  pickThumb: { width: 96, height: 54, borderRadius: radius.sm },
  rowButtons: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end" },
  lensCard: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: spacing.md, gap: spacing.md },
  lensHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  lensHeadStacked: { flexDirection: "column", alignItems: "stretch" },
  filtersHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  dangerRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
