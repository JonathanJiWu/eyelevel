/**
 * The Discover programme: what an editor sets for the top of Discover (the
 * heading over the films, the lenses and the Editor's Choice lists featured
 * there) and which built-in Editor's Choice lists stay on the shelf. Pure
 * helpers shared by the editor, Discover and the data layer. Like lists, a
 * programme is cleaned before it is saved and again when it is read, so
 * malformed data never reaches the screen.
 */
import { PROGRAMME_LIMITS as P, type ProgrammeContent } from "@/src/data/types";
import { SLUG_PATTERN, slugify, type ListStatus } from "@/src/lib/editorial";
import { filtersToParams, hasActiveCriteria, parseFilters, sameFilters } from "@/src/lib/filters";
import { sanitizeText } from "@/src/lib/validation";
import type { Lens } from "@/src/types/movies";

/** The heading Discover shows without a published programme. */
export const DEFAULT_HEADING: Readonly<Pick<ProgrammeContent, "eyebrow" | "title" | "note">> = Object.freeze({
  eyebrow: "Tonight’s programme",
  title: "Now showing",
  note: "",
});

/** The heading over Discover's films (with nothing set: the built-in one). */
export function programmeHeading(programme: ProgrammeContent | null | undefined): Pick<ProgrammeContent, "eyebrow" | "title" | "note"> {
  if (!programme) return DEFAULT_HEADING;
  return { eyebrow: programme.eyebrow, title: programme.title || DEFAULT_HEADING.title, note: programme.note };
}

/** A programme that changes nothing: the heading, the lenses and the shelf Discover has without one. */
export function defaultProgramme(lenses: readonly Lens[]): ProgrammeContent {
  return cleanProgramme({ ...DEFAULT_HEADING, picks: [], hiddenLists: [], lenses });
}

// ---------------------------------------------------------------------------
// Cleaning
// ---------------------------------------------------------------------------

const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const line = (v: unknown, max: number) => (typeof v === "string" ? sanitizeText(v, max) : "");

/** The same filters, written the way the Discover URL writes them (unknown or invalid ones dropped). */
export function cleanLensParams(raw: unknown): Record<string, string> {
  const source: Record<string, string> = {};
  for (const [key, value] of Object.entries(record(raw))) if (typeof value === "string") source[key] = value;
  return filtersToParams(parseFilters(source));
}

function cleanLens(raw: unknown): Lens | null {
  const l = record(raw);
  if (typeof l.id !== "string" || l.id.length > P.lensId || !SLUG_PATTERN.test(l.id)) return null;
  return { id: l.id, title: line(l.title, P.lensTitle), blurb: line(l.blurb, P.lensBlurb), params: cleanLensParams(l.params) };
}

/** Distinct list links (as Editor's Choice lists use them), at most `max`. */
function slugs(raw: unknown, max: number): string[] {
  const out: string[] = [];
  for (const value of Array.isArray(raw) ? raw : []) {
    if (out.length >= max) break;
    if (typeof value === "string" && value.length >= 3 && value.length <= 60 && SLUG_PATTERN.test(value) && !out.includes(value)) out.push(value);
  }
  return out;
}

/**
 * The canonical form of a programme: limits applied, text trimmed, lens
 * filters in URL form, duplicate lenses and lists removed. A draft may hold
 * lenses that aren't finished yet (no title or no filters); see `liveLenses`.
 */
export function cleanProgramme(raw: unknown): ProgrammeContent {
  const d = record(raw);
  const lenses: Lens[] = [];
  for (const value of Array.isArray(d.lenses) ? d.lenses : []) {
    if (lenses.length >= P.lenses) break;
    const lens = cleanLens(value);
    if (lens && !lenses.some((l) => l.id === lens.id)) lenses.push(lens);
  }
  return {
    eyebrow: line(d.eyebrow, P.eyebrow),
    title: line(d.title, P.title),
    note: line(d.note, P.note),
    picks: slugs(d.picks, P.picks),
    hiddenLists: slugs(d.hiddenLists, P.hiddenLists),
    lenses,
  };
}

/** Just the content (no timestamps). */
export function programmeContent(p: ProgrammeContent): ProgrammeContent {
  return { eyebrow: p.eyebrow, title: p.title, note: p.note, picks: p.picks, hiddenLists: p.hiddenLists, lenses: p.lenses };
}

export function sameProgramme(a: ProgrammeContent, b: ProgrammeContent): boolean {
  return JSON.stringify(cleanProgramme(programmeContent(a))) === JSON.stringify(cleanProgramme(programmeContent(b)));
}

export function programmeStatus(draft: ProgrammeContent, published: ProgrammeContent | null | undefined): ListStatus {
  if (!published) return "draft";
  return sameProgramme(draft, published) ? "published" : "changed";
}

// ---------------------------------------------------------------------------
// Lenses
// ---------------------------------------------------------------------------

/** "No. 03". */
export const lensNumber = (index: number) => `No. ${String(index + 1).padStart(2, "0")}`;

/** What stops a lens from going on Discover, or null when it's ready. */
export function lensProblem(lens: Lens, index: number, lenses: readonly Lens[]): string | null {
  if (!line(lens.title, P.lensTitle)) return "Give this lens a title.";
  const filters = parseFilters(lens.params);
  if (!hasActiveCriteria(filters)) return "Choose at least one filter.";
  const same = lenses.findIndex((other, i) => i < index && sameFilters(parseFilters(other.params), filters));
  // Discover marks the lens whose filters are showing, so each lens needs its own.
  if (same >= 0) return `Uses the same filters as ${lensNumber(same)}. Change one of them.`;
  return null;
}

/** The first thing to fix before the programme can be published, or null. */
export function programmeProblem(content: ProgrammeContent): string | null {
  if (!line(content.title, P.title)) return "Give the programme a heading.";
  for (let i = 0; i < content.lenses.length; i++) {
    const problem = lensProblem(content.lenses[i], i, content.lenses);
    if (problem) return `Lens ${lensNumber(i)}: ${problem}`;
  }
  return null;
}

/**
 * The lenses Discover shows from a published programme: those with a title
 * and filters of their own (the app won't publish others; this is a guard).
 */
export function liveLenses(lenses: readonly Lens[]): Lens[] {
  const out: Lens[] = [];
  for (const lens of lenses) {
    if (!lensProblem(lens, out.length, [...out, lens])) out.push(lens);
  }
  return out;
}

/** An id for a new lens, from its title, that no other lens has. */
export function newLensId(title: string, lenses: readonly Lens[]): string {
  const base = slugify(title).slice(0, P.lensId - 4).replace(/-+$/, "") || "lens";
  const taken = new Set(lenses.map((l) => l.id));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** Moves the lens with this id one place up (-1) or down (1). */
export function moveLens(content: ProgrammeContent, id: string, delta: -1 | 1): ProgrammeContent {
  const from = content.lenses.findIndex((l) => l.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= content.lenses.length) return content;
  const lenses = [...content.lenses];
  [lenses[from], lenses[to]] = [lenses[to], lenses[from]];
  return { ...content, lenses };
}

export function updateLens(content: ProgrammeContent, id: string, patch: Partial<Omit<Lens, "id">>): ProgrammeContent {
  return { ...content, lenses: content.lenses.map((l) => (l.id === id ? { ...l, ...patch } : l)) };
}

export function removeLens(content: ProgrammeContent, id: string): ProgrammeContent {
  return { ...content, lenses: content.lenses.filter((l) => l.id !== id) };
}

/** Adds a lens at the end (or at `index`); returns the content unchanged when the row is full. */
export function addLens(content: ProgrammeContent, lens: Lens, index = content.lenses.length): ProgrammeContent {
  if (content.lenses.length >= P.lenses || content.lenses.some((l) => l.id === lens.id)) return content;
  const lenses = [...content.lenses];
  lenses.splice(Math.max(0, Math.min(index, lenses.length)), 0, lens);
  return { ...content, lenses };
}

// ---------------------------------------------------------------------------
// Editor's Choice
// ---------------------------------------------------------------------------

/** How many lists the Editor's Choice row on Discover shows (fewer on narrow screens). */
export const FEATURED_COUNT = P.picks;

/**
 * The lists on Discover's Editor's Choice row: the programme's picks that are
 * on the shelf, in their order, then the top of the shelf.
 */
export function featuredLists<T extends { slug: string }>(shelf: readonly T[], picks: readonly string[], count: number): T[] {
  const bySlug = new Map(shelf.map((list) => [list.slug, list]));
  const out: T[] = [];
  for (const slug of picks) {
    const list = bySlug.get(slug);
    if (list && !out.includes(list)) out.push(list);
  }
  for (const list of shelf) {
    if (out.length >= count) break;
    if (!out.includes(list)) out.push(list);
  }
  return out.slice(0, count);
}

/** Features a list on Discover (at the end of the picks) or stops featuring it. */
export function togglePick(content: ProgrammeContent, slug: string): ProgrammeContent {
  if (content.picks.includes(slug)) return { ...content, picks: content.picks.filter((s) => s !== slug) };
  if (content.picks.length >= P.picks) return content;
  return { ...content, picks: [...content.picks, slug] };
}

export function movePick(content: ProgrammeContent, slug: string, delta: -1 | 1): ProgrammeContent {
  const from = content.picks.indexOf(slug);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= content.picks.length) return content;
  const picks = [...content.picks];
  [picks[from], picks[to]] = [picks[to], picks[from]];
  return { ...content, picks };
}

/** Takes a built-in list off the shelf (and off Discover), or puts it back. */
export function setListHidden(content: ProgrammeContent, slug: string, hidden: boolean): ProgrammeContent {
  if (!hidden) return { ...content, hiddenLists: content.hiddenLists.filter((s) => s !== slug) };
  if (content.hiddenLists.includes(slug) || content.hiddenLists.length >= P.hiddenLists) return content;
  return { ...content, hiddenLists: [...content.hiddenLists, slug], picks: content.picks.filter((s) => s !== slug) };
}
