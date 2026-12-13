/**
 * Editor's Choice: pure helpers shared by the editor portal, the public pages
 * and the data layer. Everything an editor writes goes through
 * `cleanContent` before it is saved, and everything read back goes through
 * it again, so malformed data never reaches the screen.
 */
import {
  EDITORIAL_LIMITS as L,
  type EditorialContent,
  type EditorialFilm,
  type EditorialList,
  type EditorialSection,
  type MovieSnapshot,
} from "@/src/data/types";
import { sanitizeMultiline, sanitizeText } from "@/src/lib/validation";
import type { MovieSummary } from "@/src/types/movies";

export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** "World War II: A History" → "world-war-ii-a-history". */
export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, L.slug.max)
    .replace(/-+$/, "");
}

/** Taken by other pages of the editor's desk (/editor/programme). */
const RESERVED_SLUGS = new Set(["programme"]);

export function validateSlug(slug: string): string | null {
  if (slug.length < L.slug.min) return `Use at least ${L.slug.min} characters.`;
  if (slug.length > L.slug.max) return `Use at most ${L.slug.max} characters.`;
  if (!SLUG_PATTERN.test(slug)) return "Use lowercase letters, numbers and single hyphens.";
  if (RESERVED_SLUGS.has(slug)) return "That link is taken by the editor’s desk. Choose another one.";
  return null;
}

// ---------------------------------------------------------------------------
// Cleaning
// ---------------------------------------------------------------------------

const IMAGE_PATH = /^\/[A-Za-z0-9_-]+\.(jpe?g|png|svg|webp)$/;
const SECTION_ID = /^[A-Za-z0-9_-]{1,40}$/;

const line = (v: unknown, max: number) => (typeof v === "string" ? sanitizeText(v, max) : "");
const para = (v: unknown, max: number) => (typeof v === "string" ? sanitizeMultiline(v, max) : "");
const imagePath = (v: unknown) => (typeof v === "string" && IMAGE_PATH.test(v) ? v : null);
const positiveInt = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function cleanFilm(raw: unknown): EditorialFilm | null {
  const f = record(raw);
  const movieId = positiveInt(f.movieId);
  const title = line(f.title, 300);
  if (!movieId || !title) return null;
  const year = typeof f.year === "number" && Number.isInteger(f.year) && f.year >= 1870 && f.year <= 2200 ? f.year : null;
  const releaseDate = typeof f.releaseDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f.releaseDate) ? f.releaseDate : null;
  const vote = typeof f.voteAverage === "number" && Number.isFinite(f.voteAverage) ? Math.min(10, Math.max(0, f.voteAverage)) : 0;
  const genreIds = Array.isArray(f.genreIds) ? f.genreIds.filter((g): g is number => typeof g === "number" && Number.isInteger(g) && g > 0).slice(0, 20) : [];
  const language = typeof f.originalLanguage === "string" && /^[a-z]{2,3}$/.test(f.originalLanguage) ? f.originalLanguage : null;
  return {
    movieId,
    title,
    posterPath: imagePath(f.posterPath),
    backdropPath: imagePath(f.backdropPath),
    releaseDate,
    year,
    genreIds,
    voteAverage: Math.round(vote * 10) / 10,
    originalLanguage: language,
    depicts: line(f.depicts, L.depicts),
    note: para(f.note, L.filmNote),
  };
}

/**
 * The canonical form of a list's content: limits applied, text trimmed,
 * duplicate films and section ids removed, at least one section.
 */
export function cleanContent(raw: unknown): EditorialContent {
  const d = record(raw);
  const seenFilms = new Set<number>();
  const seenSections = new Set<string>();
  let total = 0;
  const rawSections = Array.isArray(d.sections) ? d.sections.slice(0, L.sections) : [];
  const sections: EditorialSection[] = rawSections.map((value, index) => {
    const s = record(value);
    let id = typeof s.id === "string" && SECTION_ID.test(s.id) ? s.id : `s${index + 1}`;
    while (seenSections.has(id)) id = `${id}-${index + 1}`;
    seenSections.add(id);
    const films: EditorialFilm[] = [];
    for (const item of Array.isArray(s.films) ? s.films : []) {
      const film = cleanFilm(item);
      if (!film || seenFilms.has(film.movieId) || total >= L.films) continue;
      seenFilms.add(film.movieId);
      films.push(film);
      total += 1;
    }
    return { id, title: line(s.title, L.sectionTitle), period: line(s.period, L.period), note: para(s.note, L.sectionNote), films };
  });
  if (!sections.length) sections.push({ id: "s1", title: "", period: "", note: "", films: [] });
  const cover = positiveInt(d.coverMovieId);
  return {
    title: line(d.title, L.title),
    kicker: line(d.kicker, L.kicker),
    dek: para(d.dek, L.dek),
    curator: line(d.curator, L.curator),
    sections,
    coverMovieId: cover && seenFilms.has(cover) ? cover : null,
  };
}

/** Only the content fields, in a fixed order (for saving and comparing). */
export function contentOf(list: EditorialContent): EditorialContent {
  return {
    title: list.title,
    kicker: list.kicker,
    dek: list.dek,
    curator: list.curator,
    sections: list.sections,
    coverMovieId: list.coverMovieId,
  };
}

/** Whether two lists would look the same once saved. */
export function sameContent(a: EditorialContent, b: EditorialContent): boolean {
  return JSON.stringify(cleanContent(contentOf(a))) === JSON.stringify(cleanContent(contentOf(b)));
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export const allFilms = (content: Pick<EditorialContent, "sections">): EditorialFilm[] => content.sections.flatMap((s) => s.films);

export const countFilms = (content: Pick<EditorialContent, "sections">): number => content.sections.reduce((n, s) => n + s.films.length, 0);

/** Lists with one untitled chapter are shown as a plain list. */
export const hasChapters = (content: Pick<EditorialContent, "sections">): boolean =>
  content.sections.length > 1 || Boolean(content.sections[0]?.title);

/** The film whose backdrop represents the list. */
export function coverFilm(content: Pick<EditorialContent, "sections" | "coverMovieId">): EditorialFilm | null {
  const films = allFilms(content);
  return (
    films.find((f) => f.movieId === content.coverMovieId && f.backdropPath) ?? films.find((f) => f.backdropPath) ?? films[0] ?? null
  );
}

/** The years a list covers, from its chapters' periods, e.g. "1918–1950s". */
export function periodSpan(content: Pick<EditorialContent, "sections">): string | null {
  const periods = content.sections.map((s) => s.period).filter(Boolean);
  if (!periods.length) return null;
  const first = periods[0].split(/[–-]/)[0].trim();
  const last = periods[periods.length - 1].split(/[–-]/).pop()!.trim();
  return first === last ? first : `${first}–${last}`;
}

const NUMERALS: [number, string][] = [
  [10, "X"],
  [9, "IX"],
  [5, "V"],
  [4, "IV"],
  [1, "I"],
];

/** 1 → "I", 14 → "XIV" (chapter numbers). */
export function roman(n: number): string {
  let rest = Math.max(1, Math.min(39, Math.floor(n)));
  let out = "";
  for (const [value, numeral] of NUMERALS) {
    while (rest >= value) {
      out += numeral;
      rest -= value;
    }
  }
  return out;
}

export type ListStatus = "draft" | "published" | "changed";

/** "changed": published, but the draft has edits that aren't public yet. */
export function listStatus(draft: EditorialContent, published: EditorialContent | null | undefined): ListStatus {
  if (!published) return "draft";
  return sameContent(draft, published) ? "published" : "changed";
}

/** The part of a film a library entry stores. */
export function filmSnapshot(film: EditorialFilm): MovieSnapshot {
  return {
    movieId: film.movieId,
    title: film.title,
    posterPath: film.posterPath,
    releaseDate: film.releaseDate,
    year: film.year,
    genreIds: film.genreIds,
    voteAverage: film.voteAverage,
    originalLanguage: film.originalLanguage,
  };
}

export function filmFromMovie(movie: MovieSummary): EditorialFilm {
  return cleanFilm({ ...movie, movieId: movie.id, depicts: "", note: "" }) ?? {
    movieId: movie.id,
    title: movie.title || "Untitled",
    posterPath: null,
    backdropPath: null,
    releaseDate: null,
    year: movie.year,
    genreIds: [],
    voteAverage: 0,
    originalLanguage: null,
    depicts: "",
    note: "",
  };
}

// ---------------------------------------------------------------------------
// Editing (all immutable)
// ---------------------------------------------------------------------------

export function findFilm(content: EditorialContent, movieId: number): { section: EditorialSection; index: number } | null {
  for (const section of content.sections) {
    const index = section.films.findIndex((f) => f.movieId === movieId);
    if (index >= 0) return { section, index };
  }
  return null;
}

const mapSection = (content: EditorialContent, id: string, update: (s: EditorialSection) => EditorialSection): EditorialContent => ({
  ...content,
  sections: content.sections.map((s) => (s.id === id ? update(s) : s)),
});

export function newSectionId(content: EditorialContent): string {
  const taken = new Set(content.sections.map((s) => s.id));
  let n = content.sections.length + 1;
  while (taken.has(`s${n}`)) n += 1;
  return `s${n}`;
}

export function addSection(content: EditorialContent, init: Partial<Omit<EditorialSection, "id" | "films">> = {}): EditorialContent {
  if (content.sections.length >= L.sections) return content;
  const section: EditorialSection = { id: newSectionId(content), title: init.title ?? "", period: init.period ?? "", note: init.note ?? "", films: [] };
  return { ...content, sections: [...content.sections, section] };
}

export function updateSection(content: EditorialContent, id: string, patch: Partial<Omit<EditorialSection, "id" | "films">>): EditorialContent {
  return mapSection(content, id, (s) => ({ ...s, ...patch }));
}

/** Removes a chapter and its films (the last chapter can't be removed, only emptied). */
export function removeSection(content: EditorialContent, id: string): EditorialContent {
  if (content.sections.length <= 1) return { ...content, sections: content.sections.map((s) => ({ ...s, films: [] })), coverMovieId: null };
  const next = { ...content, sections: content.sections.filter((s) => s.id !== id) };
  return { ...next, coverMovieId: next.coverMovieId && findFilm(next, next.coverMovieId) ? next.coverMovieId : null };
}

export function moveSection(content: EditorialContent, id: string, delta: -1 | 1): EditorialContent {
  const index = content.sections.findIndex((s) => s.id === id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= content.sections.length) return content;
  const sections = [...content.sections];
  [sections[index], sections[target]] = [sections[target], sections[index]];
  return { ...content, sections };
}

export type AddResult = { content: EditorialContent; added: true } | { content: EditorialContent; added: false; reason: "duplicate" | "full"; section?: EditorialSection };

/** Appends a film to a chapter unless it's already in the list or the list is full. */
export function addFilm(content: EditorialContent, sectionId: string, film: EditorialFilm): AddResult {
  const existing = findFilm(content, film.movieId);
  if (existing) return { content, added: false, reason: "duplicate", section: existing.section };
  if (countFilms(content) >= L.films) return { content, added: false, reason: "full" };
  const target = content.sections.some((s) => s.id === sectionId) ? sectionId : content.sections[content.sections.length - 1].id;
  return { content: mapSection(content, target, (s) => ({ ...s, films: [...s.films, film] })), added: true };
}

export function updateFilm(content: EditorialContent, movieId: number, patch: Partial<Pick<EditorialFilm, "depicts" | "note">>): EditorialContent {
  return {
    ...content,
    sections: content.sections.map((s) => (s.films.some((f) => f.movieId === movieId) ? { ...s, films: s.films.map((f) => (f.movieId === movieId ? { ...f, ...patch } : f)) } : s)),
  };
}

export function removeFilm(content: EditorialContent, movieId: number): EditorialContent {
  return {
    ...content,
    sections: content.sections.map((s) => ({ ...s, films: s.films.filter((f) => f.movieId !== movieId) })),
    coverMovieId: content.coverMovieId === movieId ? null : content.coverMovieId,
  };
}

/**
 * Moves a film one place up or down. At the edge of a chapter it crosses into
 * the neighbouring chapter (end of the previous one, start of the next one).
 */
export function moveFilm(content: EditorialContent, movieId: number, delta: -1 | 1): EditorialContent {
  const found = findFilm(content, movieId);
  if (!found) return content;
  const { section, index } = found;
  const target = index + delta;
  if (target >= 0 && target < section.films.length) {
    const films = [...section.films];
    [films[index], films[target]] = [films[target], films[index]];
    return mapSection(content, section.id, (s) => ({ ...s, films }));
  }
  const sectionIndex = content.sections.findIndex((s) => s.id === section.id);
  const neighbour = content.sections[sectionIndex + delta];
  if (!neighbour) return content;
  const film = section.films[index];
  const sections = content.sections.map((s) => {
    if (s.id === section.id) return { ...s, films: s.films.filter((f) => f.movieId !== movieId) };
    if (s.id === neighbour.id) return { ...s, films: delta < 0 ? [...s.films, film] : [film, ...s.films] };
    return s;
  });
  return { ...content, sections };
}

/** Moves a film to the end of another chapter. */
export function moveFilmToSection(content: EditorialContent, movieId: number, sectionId: string): EditorialContent {
  const found = findFilm(content, movieId);
  if (!found || found.section.id === sectionId || !content.sections.some((s) => s.id === sectionId)) return content;
  const film = found.section.films[found.index];
  return {
    ...content,
    sections: content.sections.map((s) =>
      s.id === found.section.id ? { ...s, films: s.films.filter((f) => f.movieId !== movieId) } : s.id === sectionId ? { ...s, films: [...s.films, film] } : s,
    ),
  };
}

/** Sort published lists for the shelf. */
export function shelfOrder<T extends Pick<EditorialList, "rank" | "publishedAt" | "slug">>(lists: T[]): T[] {
  const time = (l: T) => (l.publishedAt ? l.publishedAt.toMillis() : 0);
  return [...lists].sort((a, b) => a.rank - b.rank || time(b) - time(a) || a.slug.localeCompare(b.slug));
}
