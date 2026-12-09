/**
 * Sheets used by the editor portal: a new list, a chapter, a film's notes,
 * and searching TMDB for films to add. Each form only exists while open, so
 * it starts from its props every time it opens.
 */
import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Poster } from "@/src/components/movies/Poster";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Chip, ChipRow } from "@/src/components/ui/Chip";
import { Sheet } from "@/src/components/ui/Sheet";
import { Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { useTheme } from "@/src/context/ThemeContext";
import { EDITORIAL_LIMITS as L, type EditorialContent, type EditorialFilm, type EditorialSection } from "@/src/data/types";
import { useDebouncedValue } from "@/src/hooks/useDebouncedValue";
import { moviesApi } from "@/src/lib/api";
import { findFilm, roman, slugify, validateSlug } from "@/src/lib/editorial";
import { friendlyError } from "@/src/lib/errors";
import { defaultFilters } from "@/src/lib/filters";
import { MIN_QUERY_LENGTH } from "@/src/lib/search";
import { spacing } from "@/src/theme/colors";
import type { MovieSummary } from "@/src/types/movies";

const counter = (value: string, max: number) => `${value.length}/${max}`;

// ---------------------------------------------------------------------------
// New list
// ---------------------------------------------------------------------------

export interface NewListInput {
  title: string;
  slug: string;
  kicker: string;
}

interface NewListProps {
  visible: boolean;
  onClose: () => void;
  onCreate: (input: NewListInput) => Promise<void>;
}

export function NewListSheet(props: NewListProps) {
  return props.visible ? <NewListForm {...props} /> : null;
}

function NewListForm({ onClose, onCreate }: NewListProps) {
  const [title, setTitle] = useState("");
  const [kicker, setKicker] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [errors, setErrors] = useState<{ title?: string; slug?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const link = slugEdited ? slug : slugify(title);

  const submit = async () => {
    const next: typeof errors = {};
    if (!title.trim()) next.title = "Give the list a title.";
    const slugProblem = validateSlug(link);
    if (slugProblem) next.slug = slugProblem;
    setErrors(next);
    if (next.title || next.slug) return;
    setSaving(true);
    setError(null);
    try {
      await onCreate({ title, slug: link, kicker });
    } catch (e) {
      setError(friendlyError(e, "Couldn't create the list."));
      setSaving(false);
    }
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title="New list"
      testID="new-list-sheet"
      footer={
        <>
          <Button title="Cancel" variant="outline" onPress={onClose} />
          <Button title="Create draft" onPress={submit} loading={saving} testID="new-list-submit" />
        </>
      }
    >
      <TextField
        label="Title"
        value={title}
        onChangeText={(t) => {
          setTitle(t);
          setErrors((e) => ({ ...e, title: undefined }));
        }}
        placeholder="e.g. The Cold War on Screen"
        maxLength={L.title}
        error={errors.title}
        autoFocus
        testID="new-list-title"
      />
      <TextField
        label="Kicker (optional)"
        value={kicker}
        onChangeText={setKicker}
        placeholder="e.g. A chronological history"
        maxLength={L.kicker}
        helper="A short line shown above the title."
        testID="new-list-kicker"
      />
      <TextField
        label="Link"
        value={link}
        onChangeText={(t) => {
          setSlug(t.toLowerCase().replace(/[^a-z0-9-]/g, "-"));
          setSlugEdited(true);
          setErrors((e) => ({ ...e, slug: undefined }));
        }}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={L.slug.max}
        error={errors.slug}
        helper={`The list will live at /editors-choice/${link || "…"}. It can't be changed later.`}
        testID="new-list-slug"
      />
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Chapter
// ---------------------------------------------------------------------------

export type ChapterPatch = Pick<EditorialSection, "title" | "period" | "note">;

interface ChapterProps {
  visible: boolean;
  /** Position in the list, for the heading. */
  index: number;
  initial: ChapterPatch;
  filmCount: number;
  canDelete: boolean;
  onSave: (patch: ChapterPatch) => void;
  onDelete: () => void;
  onClose: () => void;
}

export function ChapterSheet(props: ChapterProps) {
  return props.visible ? <ChapterForm {...props} /> : null;
}

function ChapterForm({ index, initial, filmCount, canDelete, onSave, onDelete, onClose }: ChapterProps) {
  const [title, setTitle] = useState(initial.title);
  const [period, setPeriod] = useState(initial.period);
  const [note, setNote] = useState(initial.note);
  return (
    <Sheet
      visible
      onClose={onClose}
      title={`Chapter ${roman(index + 1)}`}
      testID="chapter-sheet"
      footer={
        <>
          {canDelete ? (
            <Button title={filmCount ? `Delete with ${filmCount} film${filmCount === 1 ? "" : "s"}` : "Delete chapter"} variant="ghost" icon="delete-outline" onPress={onDelete} testID="chapter-delete" />
          ) : null}
          <View style={{ flex: 1 }} />
          <Button title="Cancel" variant="outline" onPress={onClose} />
          <Button
            title="Done"
            onPress={() => {
              onSave({ title, period, note });
              onClose();
            }}
            testID="chapter-save"
          />
        </>
      }
    >
      <TextField label="Title" value={title} onChangeText={setTitle} placeholder="e.g. The Long Fuse" maxLength={L.sectionTitle} autoFocus testID="chapter-title" />
      <TextField label="Period" value={period} onChangeText={setPeriod} placeholder="e.g. 1918–1939" maxLength={L.period} helper="Shown above the chapter title." testID="chapter-period" />
      <TextField
        label="Introduction"
        value={note}
        onChangeText={setNote}
        multiline
        maxLength={L.sectionNote}
        helper={counter(note, L.sectionNote)}
        placeholder="What this chapter covers."
        testID="chapter-note"
      />
      <AppText variant="caption">A list with a single untitled chapter is shown without chapter headings.</AppText>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Film notes
// ---------------------------------------------------------------------------

interface FilmProps {
  visible: boolean;
  film: EditorialFilm | null;
  number: number;
  sections: EditorialSection[];
  sectionId: string | null;
  isCover: boolean;
  onSave: (patch: Pick<EditorialFilm, "depicts" | "note">) => void;
  onMove: (sectionId: string) => void;
  onSetCover: (cover: boolean) => void;
  onRemove: () => void;
  onClose: () => void;
}

export function FilmSheet(props: FilmProps) {
  return props.visible && props.film ? <FilmForm {...props} film={props.film} /> : null;
}

function FilmForm({ film, number, sections, sectionId, isCover, onSave, onMove, onSetCover, onRemove, onClose }: FilmProps & { film: EditorialFilm }) {
  const [depicts, setDepicts] = useState(film.depicts);
  const [note, setNote] = useState(film.note);
  const [chapter, setChapter] = useState(sectionId);
  const [cover, setCover] = useState(isCover);
  const done = () => {
    onSave({ depicts, note });
    if (chapter && chapter !== sectionId) onMove(chapter);
    if (cover !== isCover) onSetCover(cover);
    onClose();
  };
  return (
    <Sheet
      visible
      onClose={onClose}
      title={`${String(number).padStart(2, "0")} · ${film.title}`}
      testID="film-sheet"
      footer={
        <>
          <Button title="Remove from list" variant="ghost" icon="remove-circle-outline" onPress={onRemove} testID="film-remove" />
          <View style={{ flex: 1 }} />
          <Button title="Cancel" variant="outline" onPress={onClose} />
          <Button title="Done" onPress={done} testID="film-save" />
        </>
      }
    >
      <View style={styles.filmHead}>
        <View style={{ width: 56 }}>
          <Poster path={film.posterPath} title={film.title} size="w154" />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="heading">{film.title}</AppText>
          <AppText variant="caption">{film.year ?? "Year unknown"}</AppText>
        </View>
      </View>
      <TextField
        label="Where and when it’s set"
        value={depicts}
        onChangeText={setDepicts}
        placeholder="e.g. 1937 · Nanjing"
        maxLength={L.depicts}
        helper="Shown above the title. Leave empty to hide."
        testID="film-depicts"
      />
      <TextField
        label="Editor’s note"
        value={note}
        onChangeText={setNote}
        multiline
        maxLength={L.filmNote}
        helper={counter(note, L.filmNote)}
        placeholder="Why this film is on the list."
        testID="film-note"
      />
      {sections.length > 1 ? (
        <View style={{ gap: 8 }}>
          <AppText variant="label">Chapter</AppText>
          <ChipRow>
            {sections.map((s, i) => (
              <Chip key={s.id} label={`${roman(i + 1)} · ${s.title || s.period || "Untitled"}`} selected={chapter === s.id} onPress={() => setChapter(s.id)} />
            ))}
          </ChipRow>
        </View>
      ) : null}
      <ChipRow>
        <Chip
          label={cover ? "This film’s still is the cover" : "Use this film’s still as the cover"}
          icon="image"
          selected={cover}
          disabled={!film.backdropPath}
          onPress={() => setCover((v) => !v)}
          testID="film-cover"
        />
      </ChipRow>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Add films (TMDB search)
// ---------------------------------------------------------------------------

interface SearchProps {
  visible: boolean;
  /** "Chapter II · Blitzkrieg" */
  target: string;
  content: EditorialContent;
  full: boolean;
  onAdd: (movie: MovieSummary) => void;
  onClose: () => void;
}

export function FilmSearchSheet(props: SearchProps) {
  return props.visible ? <FilmSearchForm {...props} /> : null;
}

function FilmSearchForm({ target, content, full, onAdd, onClose }: SearchProps) {
  const { colors } = useTheme();
  const [input, setInput] = useState("");
  const query = useDebouncedValue(input.trim(), 350);
  const [state, setState] = useState<{ query: string; results: MovieSummary[]; error: string | null }>({ query: "", results: [], error: null });
  const searching = query.length >= MIN_QUERY_LENGTH;
  const loading = searching && state.query !== query;

  useEffect(() => {
    if (query.length < MIN_QUERY_LENGTH) return;
    const controller = new AbortController();
    moviesApi
      .search(query, defaultFilters(), 1, controller.signal)
      .then((page) => setState({ query, results: page.results.slice(0, 12), error: null }))
      .catch((e) => {
        if (e?.name === "AbortError") return;
        setState({ query, results: [], error: friendlyError(e, "Search isn't working right now.") });
      });
    return () => controller.abort();
  }, [query]);

  return (
    <Sheet visible onClose={onClose} title="Add films" testID="film-search-sheet" footer={<Button title="Done" onPress={onClose} testID="film-search-done" />}>
      <AppText variant="caption">Adding to {target}</AppText>
      <TextField
        value={input}
        onChangeText={setInput}
        placeholder="Search TMDB by title…"
        icon="search"
        onClear={() => setInput("")}
        autoFocus
        autoCorrect={false}
        autoCapitalize="none"
        accessibilityLabel="Search films to add"
        testID="film-search-input"
      />
      {full ? <Notice tone="warning">{`This list has the maximum of ${L.films} films.`}</Notice> : null}
      {state.error && state.query === query ? <Notice tone="danger">{state.error}</Notice> : null}
      {searching && !loading && !state.error && state.results.length === 0 ? <AppText variant="muted">No films found for “{query}”.</AppText> : null}
      {loading ? <AppText variant="muted">Searching…</AppText> : null}
      <View style={{ gap: spacing.sm }}>
        {(state.query === query ? state.results : []).map((movie) => {
          const existing = findFilm(content, movie.id);
          const chapterIndex = existing ? content.sections.findIndex((s) => s.id === existing.section.id) : -1;
          return (
            <View key={movie.id} style={[styles.result, { borderColor: colors.border }]} testID={`film-result-${movie.id}`}>
              <View style={{ width: 40 }}>
                <Poster path={movie.posterPath} title={movie.title} size="w92" />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="subtitle" numberOfLines={2}>
                  {movie.title}
                </AppText>
                <AppText variant="caption" numberOfLines={1}>
                  {[movie.year, movie.originalTitle && movie.originalTitle !== movie.title ? movie.originalTitle : null].filter(Boolean).join(" · ") || "—"}
                </AppText>
              </View>
              {existing ? (
                <AppText variant="caption" color={colors.success}>
                  {content.sections.length > 1 ? `✓ In chapter ${roman(chapterIndex + 1)}` : "✓ Added"}
                </AppText>
              ) : (
                <Button title="Add" size="sm" icon="add" disabled={full} onPress={() => onAdd(movie)} testID={`film-add-${movie.id}`} />
              )}
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  filmHead: { flexDirection: "row", gap: spacing.md, alignItems: "center" },
  result: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingBottom: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
});
