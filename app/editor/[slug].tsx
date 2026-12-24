/**
 * Editing one Editor's Choice list: its details, chapters and films with the
 * editor's notes. Changes save themselves shortly after the editor stops
 * typing; publishing copies the saved draft to the public shelf in one step.
 */
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { AutoHideBar, BARS_SCROLL_THROTTLE, useHideBarsOnScroll } from "@/src/components/AutoHideBars";
import { EditorGate } from "@/src/components/editorial/EditorGate";
import { EditorialListView } from "@/src/components/editorial/EditorialListView";
import { ChapterSheet, FilmSearchSheet, FilmSheet } from "@/src/components/editorial/EditorSheets";
import { ListCover, StatusPill } from "@/src/components/editorial/parts";
import { Poster } from "@/src/components/movies/Poster";
import { AppText } from "@/src/components/ui/AppText";
import { Button, IconButton } from "@/src/components/ui/Button";
import { Segmented } from "@/src/components/ui/Chip";
import { Card, Container } from "@/src/components/ui/Layout";
import { EmptyState, ErrorState, LoadingState, Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useTheme } from "@/src/context/ThemeContext";
import { deleteEditorialList, publishDraft, saveDraft, unpublishList } from "@/src/data/editorial";
import { EDITORIAL_LIMITS as L, type EditorialContent, type EditorialFilm, type EditorialList, type EditorialSection } from "@/src/data/types";
import { useDraft, usePublishedList } from "@/src/hooks/useEditorial";
import { useResponsive } from "@/src/hooks/useResponsive";
import {
  addFilm,
  addSection,
  allFilms,
  cleanContent,
  contentOf,
  countFilms,
  coverFilm,
  filmFromMovie,
  findFilm,
  hasChapters,
  listStatus,
  moveFilm,
  moveFilmToSection,
  moveSection,
  newSectionId,
  removeFilm,
  removeSection,
  roman,
  sameContent,
  updateFilm,
  updateSection,
} from "@/src/lib/editorial";
import { friendlyError } from "@/src/lib/errors";
import { getFirebase } from "@/src/lib/firebase";
import { radius, spacing } from "@/src/theme/colors";
import type { MovieSummary } from "@/src/types/movies";

/** How long the editor has to pause typing before changes are saved. */
const AUTOSAVE_MS = 1200;

export default function EditListScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return (
    <EditorGate>
      <DraftLoader slug={slug} />
    </EditorGate>
  );
}

function DraftLoader({ slug }: { slug: string }) {
  const router = useRouter();
  const draft = useDraft(slug, true);
  const published = usePublishedList(slug);
  if (!draft.ready) return <LoadingState label="Loading the list…" />;
  if (draft.error) return <ErrorState message={draft.error} />;
  if (!draft.list) {
    return (
      <EmptyState
        icon="edit-note"
        title="This list doesn’t exist"
        message="It may have been deleted, or the link is wrong."
        actionLabel="Back to the editor’s desk"
        onAction={() => router.dismissTo("/editor")}
        testID="draft-not-found"
      />
    );
  }
  return <ListEditor draft={draft.list} published={published.ready ? published.list : undefined} />;
}

type Mode = "edit" | "preview";
type SaveState = "idle" | "saving" | "error";
type OpenSheet = { kind: "chapter"; id: string } | { kind: "film"; movieId: number } | { kind: "search"; sectionId: string } | null;

/** The draft as last saved (`base`) and as the editor has it now (`local`). */
interface Doc {
  base: EditorialContent;
  local: EditorialContent;
}

function ListEditor({ draft, published }: { draft: EditorialList; published: EditorialList | null | undefined }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { toast, confirm } = useFeedback();
  const { isPhone } = useResponsive();
  const slug = draft.slug;
  const incoming = useMemo(() => contentOf(draft), [draft]);
  const [doc, setDoc] = useState<Doc>(() => ({ base: incoming, local: incoming }));
  const [mode, setMode] = useState<Mode>("edit");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [working, setWorking] = useState<"publish" | "unpublish" | "delete" | null>(null);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const latest = useRef(doc);
  const deleted = useRef(false);
  // The edits whose save failed: they aren't retried until something changes.
  const failed = useRef<EditorialContent | null>(null);

  // Take in changes from the database (another tab or editor) unless they
  // would overwrite edits that haven't been saved yet.
  useEffect(() => {
    setDoc((prev) => {
      if (sameContent(incoming, prev.local)) return { base: incoming, local: prev.local };
      if (sameContent(incoming, prev.base)) return prev;
      if (sameContent(prev.local, prev.base)) return { base: incoming, local: incoming };
      return prev;
    });
  }, [incoming]);

  useEffect(() => {
    latest.current = doc;
  });

  const clean = useMemo(() => cleanContent(doc.local), [doc.local]);
  const dirty = useMemo(() => !sameContent(doc.local, doc.base), [doc]);
  const filmCount = countFilms(clean);
  const status = published === undefined ? null : listStatus(clean, published);

  const save = useCallback(
    async (content: EditorialContent) => {
      const snapshot = cleanContent(content);
      setSaveState("saving");
      try {
        await saveDraft(getFirebase().db, slug, snapshot);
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
    },
    [slug],
  );

  // Autosave once typing pauses. Nothing is saved while the title is empty.
  useEffect(() => {
    if (!dirty || saveState === "saving" || working || !clean.title) return;
    if (saveState === "error" && failed.current === doc.local) return;
    const timer = setTimeout(() => void save(doc.local), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [dirty, saveState, working, clean.title, doc.local, save]);

  // Leaving the editor saves what's pending; closing the tab asks first.
  useEffect(
    () => () => {
      const { base, local } = latest.current;
      if (deleted.current || sameContent(local, base) || !cleanContent(local).title) return;
      saveDraft(getFirebase().db, slug, cleanContent(local)).catch(() => undefined);
    },
    [slug],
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

  const edit = useCallback((change: (content: EditorialContent) => EditorialContent) => {
    setDoc((prev) => ({ ...prev, local: change(prev.local) }));
  }, []);

  const setField = useCallback((field: "title" | "kicker" | "dek" | "curator", value: string) => edit((c) => ({ ...c, [field]: value })), [edit]);

  // ---- Films ---------------------------------------------------------------

  const addMovie = (sectionId: string, movie: MovieSummary) => {
    const result = addFilm(doc.local, sectionId, filmFromMovie(movie));
    if (!result.added) {
      toast(result.reason === "full" ? `A list can have at most ${L.films} films.` : `“${movie.title}” is already in this list.`, { type: "error" });
      return;
    }
    edit((c) => addFilm(c, sectionId, filmFromMovie(movie)).content);
  };

  const moveFilmBy = useCallback((movieId: number, delta: -1 | 1) => edit((c) => moveFilm(c, movieId, delta)), [edit]);
  const openFilm = useCallback((movieId: number) => setSheet({ kind: "film", movieId }), []);

  const removeWithUndo = (film: EditorialFilm) => {
    const before = doc.local;
    edit((c) => removeFilm(c, film.movieId));
    setSheet(null);
    toast(`Removed “${film.title}”`, { type: "info", actionLabel: "Undo", onAction: () => edit(() => before) });
  };

  // ---- Chapters ------------------------------------------------------------

  const addChapter = () => {
    if (doc.local.sections.length >= L.sections) {
      toast(`A list can have at most ${L.sections} chapters.`, { type: "error" });
      return;
    }
    const id = newSectionId(doc.local);
    edit((c) => addSection(c));
    setSheet({ kind: "chapter", id });
  };

  const deleteChapter = async (section: EditorialSection, index: number) => {
    // Close the chapter sheet first: the confirmation would open beneath it.
    setSheet(null);
    if (section.films.length) {
      const ok = await confirm({
        title: `Delete chapter ${roman(index + 1)}?`,
        message: `Its ${section.films.length} film${section.films.length === 1 ? "" : "s"} and their notes will be removed from the list.`,
        confirmLabel: "Delete chapter",
        destructive: true,
      });
      if (!ok) return;
    }
    const before = latest.current.local;
    edit((c) => removeSection(c, section.id));
    toast(`Deleted chapter ${roman(index + 1)}`, { type: "info", actionLabel: "Undo", onAction: () => edit(() => before) });
  };

  // ---- Publishing ----------------------------------------------------------

  const publish = async () => {
    if (!clean.title) return toast("Give the list a title before publishing.", { type: "error" });
    if (!filmCount) return toast("Add at least one film before publishing.", { type: "error" });
    const first = status !== "changed" && status !== "published";
    const ok = await confirm({
      title: first ? "Publish this list?" : "Publish your changes?",
      message: first
        ? `“${clean.title}” will appear in Editor’s Choice and at the top of Discover for everyone who uses eyelevel.`
        : "Everyone will see the updated list straight away.",
      confirmLabel: first ? "Publish" : "Publish changes",
    });
    if (!ok) return;
    setWorking("publish");
    try {
      await publishDraft(getFirebase().db, draft, clean);
      setDoc((prev) => ({ base: clean, local: prev.local }));
      setSavedAt(new Date());
      toast(first ? `Published “${clean.title}”` : "Changes published", {
        actionLabel: "View",
        onAction: () => router.push({ pathname: "/editors-choice/[slug]", params: { slug } }),
      });
    } catch (e) {
      toast(friendlyError(e, "Couldn't publish the list."), { type: "error" });
    } finally {
      setWorking(null);
    }
  };

  const unpublish = async () => {
    const ok = await confirm({
      title: "Unpublish this list?",
      message: "It will be taken off Editor’s Choice and Discover. The draft stays here, and you can publish it again at any time.",
      confirmLabel: "Unpublish",
      destructive: true,
    });
    if (!ok) return;
    setWorking("unpublish");
    try {
      await unpublishList(getFirebase().db, slug);
      toast("Unpublished. The draft is still here.", { type: "info" });
    } catch (e) {
      toast(friendlyError(e, "Couldn't unpublish the list."), { type: "error" });
    } finally {
      setWorking(null);
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: "Delete this list?",
      message: published
        ? "This deletes the draft and takes the list off Editor’s Choice for everyone. It can’t be undone."
        : "This deletes the draft. It can’t be undone.",
      confirmLabel: "Delete list",
      destructive: true,
    });
    if (!ok) return;
    setWorking("delete");
    deleted.current = true;
    try {
      await deleteEditorialList(getFirebase().db, slug);
      toast(`Deleted “${clean.title || "Untitled list"}”`, { type: "info" });
      router.dismissTo("/editor");
    } catch (e) {
      deleted.current = false;
      setWorking(null);
      toast(friendlyError(e, "Couldn't delete the list."), { type: "error" });
    }
  };

  // ---- Rendering -----------------------------------------------------------

  // On phones the toolbar slides away with the header while the form scrolls down.
  const hideBarsOnScroll = useHideBarsOnScroll();
  const sections = doc.local.sections;
  const order = useMemo(() => allFilms({ sections }), [sections]);
  const numbers = useMemo(() => new Map(order.map((f, i) => [f.movieId, i + 1])), [order]);
  const firstFilmId = order[0]?.movieId ?? null;
  const lastFilmId = order[order.length - 1]?.movieId ?? null;
  const preview: EditorialList = useMemo(() => ({ ...draft, ...clean, filmCount }), [draft, clean, filmCount]);
  const cover = coverFilm(clean);
  const sheetChapter = sheet?.kind === "chapter" ? doc.local.sections.find((s) => s.id === sheet.id) : undefined;
  const sheetChapterIndex = sheetChapter ? doc.local.sections.indexOf(sheetChapter) : -1;
  const sheetFilm = sheet?.kind === "film" ? findFilm(doc.local, sheet.movieId) : null;
  const searchIndex = sheet?.kind === "search" ? doc.local.sections.findIndex((s) => s.id === sheet.sectionId) : -1;
  const chapters = hasChapters(doc.local);

  const saveLabel =
    saveState === "saving"
      ? "Saving…"
      : saveState === "error"
        ? "Couldn’t save"
        : dirty
          ? clean.title
            ? "Unsaved changes"
            : "Add a title to save"
          : savedAt
            ? `Saved ${savedAt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
            : "All changes saved";

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="list-editor">
      <Stack.Screen options={{ title: clean.title || "Edit list" }} />
      <AutoHideBar style={[styles.toolbar, { borderBottomColor: colors.border, backgroundColor: colors.background }]}>
        <Container style={styles.toolbarInner}>
          <View style={styles.toolbarStatus}>
            {status ? <StatusPill status={status} testID="editor-status" /> : null}
            <AppText variant="caption" color={saveState === "error" ? colors.danger : colors.textMuted} testID="save-state" numberOfLines={1}>
              {saveLabel}
            </AppText>
            {saveState === "error" ? <Button title="Retry" variant="quiet" onPress={() => void save(doc.local)} testID="save-retry" /> : null}
          </View>
          <View style={styles.toolbarActions}>
            <Segmented
              value={mode}
              onChange={setMode}
              testID="editor-mode"
              options={[
                { value: "edit", label: "Edit" },
                { value: "preview", label: "Preview" },
              ]}
            />
            {status === "published" ? (
              <Button
                title={isPhone ? "View" : "View live"}
                icon="open-in-new"
                variant="secondary"
                onPress={() => router.push({ pathname: "/editors-choice/[slug]", params: { slug } })}
                testID="view-live"
              />
            ) : (
              <Button
                title={status === "changed" ? (isPhone ? "Publish" : "Publish changes") : "Publish"}
                icon="publish"
                loading={working === "publish"}
                disabled={Boolean(working) || status === null}
                onPress={publish}
                testID="publish-list"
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

      {mode === "preview" ? (
        <EditorialListView
          list={preview}
          preview
          banner={<Notice icon="visibility">{status === "published" ? "Preview of the published list." : "Preview: this is how the list will look once it’s published."}</Notice>}
        />
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingVertical: spacing.lg, paddingBottom: 48 }}
          keyboardShouldPersistTaps="handled"
          onScroll={hideBarsOnScroll}
          scrollEventThrottle={BARS_SCROLL_THROTTLE}
          testID="editor-body"
        >
          <Container style={{ gap: spacing.xl }}>
            {/* 44 high: the box is the target (the web ignores hitSlop). */}
            <Pressable onPress={() => router.dismissTo("/editor")} accessibilityRole="link" style={{ alignSelf: "flex-start", minHeight: 44, justifyContent: "center" }}>
              <AppText variant="label" color={colors.primary}>
                ← Editor’s desk
              </AppText>
            </Pressable>

            <Card>
              <View style={[styles.details, isPhone && { flexDirection: "column" }]}>
                <View style={{ flex: 1, gap: spacing.md }}>
                  <TextField
                    label="Title"
                    value={doc.local.title}
                    onChangeText={(v) => setField("title", v)}
                    maxLength={L.title}
                    error={clean.title ? undefined : "A list needs a title. Changes are saved once it has one."}
                    testID="edit-title"
                  />
                  <TextField
                    label="Kicker"
                    value={doc.local.kicker}
                    onChangeText={(v) => setField("kicker", v)}
                    maxLength={L.kicker}
                    placeholder="e.g. A chronological history"
                    helper="A short line shown above the title."
                    testID="edit-kicker"
                  />
                  <TextField
                    label="Introduction"
                    value={doc.local.dek}
                    onChangeText={(v) => setField("dek", v)}
                    multiline
                    maxLength={L.dek}
                    placeholder="What the list is, and how to watch it."
                    helper={`${doc.local.dek.length}/${L.dek}`}
                    testID="edit-dek"
                  />
                  <TextField
                    label="Curated by"
                    value={doc.local.curator}
                    onChangeText={(v) => setField("curator", v)}
                    maxLength={L.curator}
                    placeholder="Your name, or leave empty"
                    testID="edit-curator"
                  />
                </View>
                <View style={[styles.coverColumn, isPhone && { width: "100%" }]}>
                  <AppText variant="label">Cover</AppText>
                  <ListCover list={clean} fadeTo={colors.surface} fade="none" style={styles.coverPreview} />
                  <AppText variant="muted">
                    {cover ? `A still from ${cover.title}. Choose another from any film’s settings.` : "Add films to get a cover."}
                  </AppText>
                  <AppText variant="label" style={{ marginTop: spacing.sm }}>
                    Link
                  </AppText>
                  <AppText variant="caption" selectable>
                    /editors-choice/{slug}
                  </AppText>
                </View>
              </View>
            </Card>

            <View style={{ gap: spacing.md }}>
              <View style={styles.sectionHead}>
                <View style={{ flex: 1, gap: 4 }}>
                  <AppText variant="title" accessibilityRole="header">
                    {chapters ? "Chapters" : "Films"}
                  </AppText>
                  <AppText variant="caption" testID="film-count">
                    {`${filmCount} of ${L.films} films${chapters ? ` · ${sections.length} ${sections.length === 1 ? "chapter" : "chapters"}` : ""}`}
                  </AppText>
                </View>
                <Button title="Add chapter" icon="playlist-add" variant="secondary" onPress={addChapter} testID="add-chapter" />
              </View>
              {!chapters ? (
                <AppText variant="muted">This list is shown as one run of films. Give the chapter a title, or add another chapter, to split it into parts.</AppText>
              ) : null}
              {doc.local.sections.map((section, index) => (
                <ChapterCard
                  key={section.id}
                  section={section}
                  index={index}
                  count={doc.local.sections.length}
                  numbers={numbers}
                  firstFilmId={firstFilmId}
                  lastFilmId={lastFilmId}
                  coverMovieId={doc.local.coverMovieId}
                  full={filmCount >= L.films}
                  onEdit={() => setSheet({ kind: "chapter", id: section.id })}
                  onMove={(delta) => edit((c) => moveSection(c, section.id, delta))}
                  onAddFilms={() => setSheet({ kind: "search", sectionId: section.id })}
                  onOpenFilm={openFilm}
                  onMoveFilm={moveFilmBy}
                />
              ))}
            </View>

            <Card style={{ gap: spacing.md }}>
              <AppText variant="heading">Publishing</AppText>
              <AppText variant="muted">
                {status === "draft" || status === null
                  ? "Only editors can see this draft. Publish it to put it on Editor’s Choice and at the top of Discover."
                  : status === "changed"
                    ? "This list is public. Your latest changes are saved in the draft but aren’t public until you publish them."
                    : "This list is public and up to date."}
              </AppText>
              <View style={styles.dangerRow}>
                {published ? (
                  <Button title="Unpublish" icon="visibility-off" variant="secondary" loading={working === "unpublish"} disabled={Boolean(working)} onPress={unpublish} testID="unpublish-list" />
                ) : null}
                <Button title="Delete list" icon="delete-outline" variant="secondary" tone="danger" loading={working === "delete"} disabled={Boolean(working)} onPress={remove} testID="delete-list" />
              </View>
            </Card>
          </Container>
        </ScrollView>
      )}

      <ChapterSheet
        visible={Boolean(sheetChapter)}
        index={Math.max(0, sheetChapterIndex)}
        initial={{ title: sheetChapter?.title ?? "", period: sheetChapter?.period ?? "", note: sheetChapter?.note ?? "" }}
        filmCount={sheetChapter?.films.length ?? 0}
        canDelete={doc.local.sections.length > 1}
        onSave={(patch) => sheetChapter && edit((c) => updateSection(c, sheetChapter.id, patch))}
        onDelete={() => sheetChapter && void deleteChapter(sheetChapter, sheetChapterIndex)}
        onClose={() => setSheet(null)}
      />
      <FilmSheet
        visible={Boolean(sheetFilm)}
        film={sheetFilm ? sheetFilm.section.films[sheetFilm.index] : null}
        number={sheetFilm ? (numbers.get(sheetFilm.section.films[sheetFilm.index].movieId) ?? 0) : 0}
        sections={doc.local.sections}
        sectionId={sheetFilm?.section.id ?? null}
        isCover={Boolean(sheetFilm && doc.local.coverMovieId === sheetFilm.section.films[sheetFilm.index].movieId)}
        onSave={(patch) => sheetFilm && edit((c) => updateFilm(c, sheetFilm.section.films[sheetFilm.index].movieId, patch))}
        onMove={(sectionId) => sheetFilm && edit((c) => moveFilmToSection(c, sheetFilm.section.films[sheetFilm.index].movieId, sectionId))}
        onSetCover={(isCover) => {
          if (!sheetFilm) return;
          const movieId = sheetFilm.section.films[sheetFilm.index].movieId;
          edit((c) => ({ ...c, coverMovieId: isCover ? movieId : c.coverMovieId === movieId ? null : c.coverMovieId }));
        }}
        onRemove={() => sheetFilm && removeWithUndo(sheetFilm.section.films[sheetFilm.index])}
        onClose={() => setSheet(null)}
      />
      <FilmSearchSheet
        visible={sheet?.kind === "search" && searchIndex >= 0}
        target={
          searchIndex >= 0 && chapters
            ? `chapter ${roman(searchIndex + 1)}${doc.local.sections[searchIndex].title ? ` · ${doc.local.sections[searchIndex].title}` : ""}`
            : "this list"
        }
        content={doc.local}
        full={filmCount >= L.films}
        onAdd={(movie) => sheet?.kind === "search" && addMovie(sheet.sectionId, movie)}
        onClose={() => setSheet(null)}
      />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Chapters and films
// ---------------------------------------------------------------------------

interface ChapterCardProps {
  section: EditorialSection;
  index: number;
  count: number;
  numbers: Map<number, number>;
  firstFilmId: number | null;
  lastFilmId: number | null;
  coverMovieId: number | null;
  full: boolean;
  onEdit: () => void;
  onMove: (delta: -1 | 1) => void;
  onAddFilms: () => void;
  onOpenFilm: (movieId: number) => void;
  onMoveFilm: (movieId: number, delta: -1 | 1) => void;
}

function ChapterCard({ section, index, count, numbers, firstFilmId, lastFilmId, coverMovieId, full, onEdit, onMove, onAddFilms, onOpenFilm, onMoveFilm }: ChapterCardProps) {
  const { colors } = useTheme();
  const label = `chapter ${roman(index + 1)}`;
  return (
    <View style={[styles.chapter, { backgroundColor: colors.surface, borderColor: colors.border }]} testID={`edit-chapter-${section.id}`}>
      <View style={styles.chapterHead}>
        <View style={{ flex: 1, gap: 4 }}>
          <AppText variant="eyebrow" color={colors.primary}>
            {[`Chapter ${roman(index + 1)}`, section.period].filter(Boolean).join(" · ")}
          </AppText>
          <AppText variant="heading" color={section.title ? colors.textStrong : colors.textMuted}>
            {section.title || "Untitled chapter"}
          </AppText>
          {section.note ? (
            <AppText variant="muted" numberOfLines={2}>
              {section.note}
            </AppText>
          ) : null}
        </View>
        <View style={styles.chapterButtons}>
          <IconButton icon="edit" label={`Edit ${label}`} size={20} onPress={onEdit} testID={`edit-chapter-open-${section.id}`} />
          <IconButton icon="arrow-upward" label={`Move ${label} up`} size={20} disabled={index === 0} onPress={() => onMove(-1)} />
          <IconButton icon="arrow-downward" label={`Move ${label} down`} size={20} disabled={index === count - 1} onPress={() => onMove(1)} />
        </View>
      </View>
      {section.films.length ? (
        <View>
          {section.films.map((film) => (
            <EditFilmRow
              key={film.movieId}
              film={film}
              number={numbers.get(film.movieId) ?? 0}
              isCover={coverMovieId === film.movieId}
              first={film.movieId === firstFilmId}
              last={film.movieId === lastFilmId}
              onOpen={onOpenFilm}
              onMove={onMoveFilm}
            />
          ))}
        </View>
      ) : (
        <AppText variant="muted" style={{ paddingVertical: spacing.sm }}>
          No films in this chapter yet.
        </AppText>
      )}
      <Button
        title="Add films"
        icon="add"
        variant="quiet"
        disabled={full}
        onPress={onAddFilms}
        style={{ alignSelf: "flex-start" }}
        testID={`add-films-${section.id}`}
      />
    </View>
  );
}

interface EditFilmRowProps {
  film: EditorialFilm;
  number: number;
  isCover: boolean;
  first: boolean;
  last: boolean;
  onOpen: (movieId: number) => void;
  onMove: (movieId: number, delta: -1 | 1) => void;
}

const EditFilmRow = memo(function EditFilmRow({ film, number, isCover, first, last, onOpen, onMove }: EditFilmRowProps) {
  const { colors } = useTheme();
  return (
    <View style={[styles.filmRow, { borderTopColor: colors.border }]} testID={`edit-film-${film.movieId}`}>
      <AppText variant="caption" color={colors.primary} style={styles.filmNumber}>
        {String(number).padStart(2, "0")}
      </AppText>
      <Pressable
        onPress={() => onOpen(film.movieId)}
        accessibilityRole="button"
        accessibilityLabel={`Edit notes for ${film.title}`}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.filmMain, hovered && { opacity: 0.85 }]}
        testID={`edit-film-open-${film.movieId}`}
      >
        <View style={{ width: 40 }}>
          <Poster path={film.posterPath} title={film.title} size="w92" />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          {film.depicts ? (
            <AppText variant="eyebrow" color={colors.textMuted} numberOfLines={1}>
              {film.depicts}
            </AppText>
          ) : null}
          <AppText variant="subtitle" numberOfLines={2}>
            {film.title}
            {film.year ? <AppText variant="caption">{`  ${film.year}`}</AppText> : null}
          </AppText>
          {film.note ? (
            <AppText variant="muted" numberOfLines={2}>
              {film.note}
            </AppText>
          ) : (
            <AppText variant="caption" color={colors.warning}>
              No note yet
            </AppText>
          )}
          {isCover ? (
            <AppText variant="caption" color={colors.success}>
              Cover still
            </AppText>
          ) : null}
        </View>
      </Pressable>
      <View style={styles.filmButtons}>
        <IconButton icon="arrow-upward" label={`Move ${film.title} up`} size={18} disabled={first} onPress={() => onMove(film.movieId, -1)} testID={`film-up-${film.movieId}`} />
        <IconButton icon="arrow-downward" label={`Move ${film.title} down`} size={18} disabled={last} onPress={() => onMove(film.movieId, 1)} testID={`film-down-${film.movieId}`} />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  toolbar: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: spacing.sm },
  toolbarInner: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  toolbarStatus: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexShrink: 1, minHeight: 36 },
  toolbarActions: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  details: { flexDirection: "row", gap: spacing.xl },
  coverColumn: { width: 280, gap: 8 },
  coverPreview: { width: "100%", aspectRatio: 16 / 9, borderRadius: radius.md },
  sectionHead: { flexDirection: "row", alignItems: "flex-end", gap: spacing.md },
  chapter: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: spacing.lg, gap: spacing.sm },
  chapterHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, paddingBottom: spacing.sm },
  chapterButtons: { flexDirection: "row", alignItems: "center" },
  filmRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
  filmNumber: { width: 24, textAlign: "right" },
  filmMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.md },
  filmButtons: { flexDirection: "row", alignItems: "center" },
  dangerRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
