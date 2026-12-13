/**
 * Reading what people export from Letterboxd and IMDb. It all happens in the
 * browser: only film titles, years and IMDb ids go to the server, to find
 * the films in the movie database.
 *
 * Letterboxd (Settings → Data → Export your data) gives a .zip of CSV files:
 *   diary.csv      Date, Name, Year, Letterboxd URI, Rating, Rewatch, Tags, Watched Date
 *   reviews.csv    the same, plus Review (joined to the diary by the URI)
 *   ratings.csv    Date, Name, Year, Letterboxd URI, Rating
 *   watched.csv    Date, Name, Year, Letterboxd URI
 *   watchlist.csv  Date, Name, Year, Letterboxd URI
 *   likes/films.csv
 *   lists/*.csv    a header block (Date, Name, Tags, URL, Description), then
 *                  Position, Name, Year, URL, Description
 * IMDb gives one CSV per export: ratings (Const, Your Rating, Date Rated,
 * Title, Year, Title Type…) and lists, the watchlist among them (Position,
 * Const, Created, Title, Year, Title Type…).
 */
import { DIARY_LIMITS, LIMITS } from "@/src/data/types";
import { columnKey, csvRecords, parseCsv, type CsvRecord } from "./csv";
import { cleanTags, isoDay, parseIsoDay, todayIso, watchedOnProblem } from "./diary";
import { cleanRating, fromTenPoint } from "./ratings";
import { sanitizeMultiline, sanitizeText } from "./validation";

export type ImportSource = "letterboxd" | "imdb";

/** A file from an export: its path (inside the .zip) and text. */
export interface ImportFile {
  name: string;
  text: string;
}

/** A film as an export names it, before it's found in the movie database. */
export interface FilmRef {
  /** The same for every mention of the film in one export. */
  key: string;
  imdbId: string | null;
  title: string;
  year: number | null;
}

/** One viewing from a Letterboxd diary. */
export interface ImportedLog {
  /** The diary entry's id here, from the export's, so importing again adds nothing twice. */
  id: string;
  film: FilmRef;
  watchedOn: string;
  /** When it was logged there (YYYY-MM-DD). */
  loggedOn: string | null;
  rating: number | null;
  liked: boolean;
  rewatch: boolean;
  review: string;
  spoilers: boolean;
  tags: string[];
}

/** What an export says about a film: rated, watched, liked. */
export interface ImportedFilm {
  film: FilmRef;
  rating: number | null;
  ratedOn: string | null;
  watched: boolean;
  watchedOn: string | null;
  liked: boolean;
}

/** A film in a list, and when it was added (if the export says). */
export interface ListFilm {
  film: FilmRef;
  addedOn: string | null;
}

export interface ImportedList {
  /** The file it came from. */
  file: string;
  name: string;
  description: string;
  kind: "watchlist" | "list";
  /** In the list's order. */
  films: ListFilm[];
}

export interface ParsedImport {
  source: ImportSource;
  logs: ImportedLog[];
  films: ImportedFilm[];
  lists: ImportedList[];
  /** Things left out (TV series, rows without a title…). */
  skipped: { title: string; reason: string }[];
  /** The files read, and those that aren't part of an import. */
  used: string[];
  ignored: string[];
}

const baseName = (path: string) => path.split("/").pop() ?? path;
const folderOf = (path: string) => path.split("/").slice(-2, -1)[0] ?? "";

function year(value: string | undefined): number | null {
  const n = Number((value ?? "").trim());
  return Number.isInteger(n) && n >= 1870 && n <= 2100 ? n : null;
}

/** A date as YYYY-MM-DD (exports use it; a few older IMDb ones don't). */
export function exportDate(value: string | undefined): string | null {
  const text = (value ?? "").trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return parseIsoDay(text) ? text : null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : isoDay(date);
}

/** A day that can be a watched date: real, after 1870, not in the future. */
const usableDay = (iso: string | null, today: string) => (iso && !watchedOnProblem(iso, today) ? iso : null);

/** A character from a numeric entity, or nothing if it isn't a real one. */
function character(code: number): string {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : "";
}

/** Letterboxd reviews keep a little HTML: line breaks, emphasis, links. */
export function reviewText(html: string): string {
  const text = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d{1,7});/g, (_, code) => character(Number(code)))
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, code) => character(parseInt(code, 16)))
    .replace(/&amp;/g, "&");
  return sanitizeMultiline(text, DIARY_LIMITS.review);
}

const yes = (value: string | undefined) => /^(yes|true|1)$/i.test((value ?? "").trim());

// ---------------------------------------------------------------------------
// Letterboxd
// ---------------------------------------------------------------------------

/** Keys stay short enough for the matching API (200 characters). */
const keyTitle = (title: string) => title.trim().toLowerCase().slice(0, 150);
const letterboxdKey = (title: string, y: number | null) => `lb:${keyTitle(title)}|${y ?? ""}`;

function letterboxdFilm(record: CsvRecord): FilmRef | null {
  const title = sanitizeText(record.name ?? "", 300);
  if (!title) return null;
  const y = year(record.year);
  return { key: letterboxdKey(title, y), imdbId: null, title, year: y };
}

/** "https://boxd.it/AbC12" → "lb-AbC12": the diary entry's id here. */
export function letterboxdLogId(uri: string | undefined, fallback: string): string {
  const last = (uri ?? "").trim().replace(/\/+$/, "").split("/").pop() ?? "";
  const clean = last.replace(/[^A-Za-z0-9_-]/g, "");
  if (clean && /^https?:\/\//i.test((uri ?? "").trim())) return `lb-${clean.slice(0, 60)}`;
  let hash = 0;
  for (const c of fallback) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) | 0;
  return `lb-x${(hash >>> 0).toString(36)}`;
}

/** Reads the rows of a Letterboxd list file (after its header block). */
function letterboxdList(file: ImportFile): ImportedList | null {
  const rows = parseCsv(file.text);
  const filmsHeader = rows.findIndex((row) => columnKey(row[0] ?? "") === "position");
  if (filmsHeader < 0) return null;
  const metaHeader = rows.findIndex((row, i) => i < filmsHeader && row.map(columnKey).includes("name") && row.map(columnKey).includes("url"));
  const meta = metaHeader >= 0 ? (csvRecords(rows.slice(metaHeader, metaHeader + 2)).records[0] ?? {}) : {};
  const name = sanitizeText(meta.name || baseName(file.name).replace(/\.csv$/i, "").replace(/[-_]+/g, " "), LIMITS.listName);
  const films: ListFilm[] = [];
  for (const r of csvRecords(rows, filmsHeader).records) {
    const ref = letterboxdFilm(r);
    if (ref) films.push({ film: ref, addedOn: null });
  }
  return { file: file.name, name: name || "Letterboxd list", description: sanitizeMultiline(meta.description ?? "", LIMITS.listDescription), kind: "list", films };
}

export function parseLetterboxd(files: ImportFile[], today = todayIso()): ParsedImport {
  const out: ParsedImport = { source: "letterboxd", logs: [], films: [], lists: [], skipped: [], used: [], ignored: [] };
  const films = new Map<string, ImportedFilm>();
  const film = (ref: FilmRef) => {
    let f = films.get(ref.key);
    if (!f) films.set(ref.key, (f = { film: ref, rating: null, ratedOn: null, watched: false, watchedOn: null, liked: false }));
    return f;
  };
  // The export's own files, not those of the same name in its folders
  // (likes/reviews.csv is other people's reviews; deleted/ what was deleted).
  const byName = (wanted: string) => files.filter((f) => baseName(f.name).toLowerCase() === wanted && !/(^|\/)(likes|lists|deleted|orphaned)\//i.test(f.name));
  const records = (file: ImportFile) => csvRecords(parseCsv(file.text)).records;

  // The diary, with the reviews joined in: by the viewing's address, or by
  // film and day when the addresses differ.
  const reviews: CsvRecord[] = [];
  const reviewByUri = new Map<string, CsvRecord>();
  const reviewByDay = new Map<string, CsvRecord>();
  const viewing = (r: CsvRecord) => `${(r.name ?? "").toLowerCase()}|${r.year ?? ""}|${r.watcheddate || r.date || ""}`;
  for (const file of byName("reviews.csv")) {
    out.used.push(file.name);
    for (const r of records(file)) {
      reviews.push(r);
      if (r.letterboxduri) reviewByUri.set(r.letterboxduri, r);
      if (!reviewByDay.has(viewing(r))) reviewByDay.set(viewing(r), r);
    }
  }
  const joined = new Set<CsvRecord>();
  const logged = new Set<string>();
  const addLog = (r: CsvRecord, index: number) => {
    const ref = letterboxdFilm(r);
    if (!ref) return out.skipped.push({ title: r.name || "(untitled)", reason: "No title" });
    const loggedOn = exportDate(r.date);
    const watchedOn = usableDay(exportDate(r.watcheddate), today) ?? usableDay(loggedOn, today);
    if (!watchedOn) return out.skipped.push({ title: ref.title, reason: "No usable watched date" });
    const id = letterboxdLogId(r.letterboxduri, `${ref.key}|${watchedOn}|${index}`);
    if (logged.has(id)) return;
    logged.add(id);
    const review = reviewText(r.review ?? "");
    out.logs.push({
      id,
      film: ref,
      watchedOn,
      loggedOn,
      rating: cleanRating(r.rating),
      liked: false,
      rewatch: yes(r.rewatch),
      review,
      spoilers: Boolean(review) && yes(r.spoilers),
      tags: cleanTags(r.tags ?? ""),
    });
    const f = film(ref);
    f.watched = true;
    if (!f.watchedOn || watchedOn > f.watchedOn) f.watchedOn = watchedOn;
  };
  let index = 0;
  for (const file of byName("diary.csv")) {
    out.used.push(file.name);
    for (const r of records(file)) {
      let review = (r.letterboxduri && reviewByUri.get(r.letterboxduri)) || reviewByDay.get(viewing(r));
      if (review && joined.has(review)) review = undefined;
      if (review) joined.add(review);
      addLog(review ? { ...r, review: review.review ?? "", spoilers: review.spoilers ?? r.spoilers ?? "" } : r, index++);
    }
  }
  // Reviews of viewings that aren't in the diary file.
  for (const r of reviews) if (!joined.has(r)) addLog(r, index++);

  for (const file of byName("ratings.csv")) {
    out.used.push(file.name);
    for (const r of records(file)) {
      const ref = letterboxdFilm(r);
      const rating = cleanRating(r.rating);
      if (!ref || rating === null) continue;
      const f = film(ref);
      f.rating = rating;
      f.ratedOn = exportDate(r.date);
      // Rated there means seen.
      f.watched = true;
      f.watchedOn = f.watchedOn ?? usableDay(f.ratedOn, today);
    }
  }
  for (const file of byName("watched.csv")) {
    out.used.push(file.name);
    for (const r of records(file)) {
      const ref = letterboxdFilm(r);
      if (!ref) continue;
      const f = film(ref);
      f.watched = true;
      f.watchedOn = f.watchedOn ?? usableDay(exportDate(r.date), today);
    }
  }
  for (const file of files.filter((f) => /(^|\/)likes\/films\.csv$/i.test(f.name))) {
    out.used.push(file.name);
    for (const r of records(file)) {
      const ref = letterboxdFilm(r);
      if (!ref) continue;
      // Liking a film marks it watched, there as here.
      const f = film(ref);
      f.liked = true;
      f.watched = true;
    }
  }
  // A film's heart goes on its latest viewing (the export doesn't say which).
  const latest = new Map<string, ImportedLog>();
  for (const log of out.logs) {
    const current = latest.get(log.film.key);
    if (!current || log.watchedOn > current.watchedOn) latest.set(log.film.key, log);
  }
  for (const [key, log] of latest) if (films.get(key)?.liked) log.liked = true;
  // Without ratings.csv, a film's rating is its latest logged one.
  for (const [key, log] of latest) {
    const f = films.get(key);
    if (f && f.rating === null && log.rating !== null) f.rating = log.rating;
  }

  for (const file of byName("watchlist.csv")) {
    out.used.push(file.name);
    const listFilms: ListFilm[] = [];
    for (const r of records(file)) {
      const ref = letterboxdFilm(r);
      if (ref) listFilms.push({ film: ref, addedOn: exportDate(r.date) });
    }
    out.lists.push({ file: file.name, name: "Watchlist", description: "", kind: "watchlist", films: listFilms });
  }
  for (const file of files.filter((f) => folderOf(f.name).toLowerCase() === "lists" && /\.csv$/i.test(f.name) && !/(^|\/)(deleted|orphaned)\//i.test(f.name))) {
    const list = letterboxdList(file);
    if (list) {
      out.used.push(file.name);
      out.lists.push(list);
    }
  }

  out.films = [...films.values()];
  out.ignored = files.map((f) => f.name).filter((name) => !out.used.includes(name));
  return out;
}

// ---------------------------------------------------------------------------
// IMDb
// ---------------------------------------------------------------------------

/** IMDb title types that aren't films. */
const NOT_FILMS = /series|episode|game|podcast|music\s*video|musicvideo/i;

function imdbFilm(record: CsvRecord, skipped: ParsedImport["skipped"]): FilmRef | null {
  const imdbId = /^tt\d{5,10}$/.test((record.const ?? "").trim()) ? record.const.trim() : null;
  const title = sanitizeText(record.title || record.originaltitle || "", 300);
  if (!imdbId && !title) return null;
  const type = (record.titletype ?? "").trim();
  if (type && NOT_FILMS.test(type)) {
    skipped.push({ title: title || imdbId || "(untitled)", reason: type });
    return null;
  }
  const y = year(record.year);
  return { key: imdbId ? `imdb:${imdbId}` : `imdb:${keyTitle(title)}|${y ?? ""}`, imdbId, title: title || imdbId!, year: y };
}

/** A list's name from its file name ("ls012345678" files get a plain name). */
function imdbListName(fileName: string): string {
  const base = baseName(fileName)
    .replace(/\.csv$/i, "")
    .replace(/[_]+/g, " ")
    .trim();
  return /^ls\d+$/i.test(base) || !base ? "IMDb list" : sanitizeText(base, LIMITS.listName);
}

export function parseImdb(files: ImportFile[], today = todayIso()): ParsedImport {
  const out: ParsedImport = { source: "imdb", logs: [], films: [], lists: [], skipped: [], used: [], ignored: [] };
  const films = new Map<string, ImportedFilm>();
  const rate = (ref: FilmRef, r: CsvRecord) => {
    const rating = fromTenPoint(r.yourrating);
    if (rating === null) return;
    const ratedOn = exportDate(r.daterated);
    films.set(ref.key, { film: ref, rating, ratedOn, watched: true, watchedOn: usableDay(ratedOn, today), liked: false });
  };
  for (const file of files) {
    if (!/\.csv$/i.test(file.name)) continue;
    const { columns, records } = csvRecords(parseCsv(file.text));
    if (!columns.includes("const")) continue;
    out.used.push(file.name);
    const isList = columns.includes("position");
    const listFilms: ListFilm[] = [];
    for (const r of records) {
      const ref = imdbFilm(r, out.skipped);
      if (!ref) continue;
      rate(ref, r);
      if (isList) listFilms.push({ film: ref, addedOn: exportDate(r.created) });
    }
    if (isList) {
      const watchlist = /watchlist/i.test(baseName(file.name));
      out.lists.push({ file: file.name, name: watchlist ? "Watchlist" : imdbListName(file.name), description: "", kind: watchlist ? "watchlist" : "list", films: listFilms });
    }
  }
  out.films = [...films.values()];
  out.ignored = files.map((f) => f.name).filter((name) => !out.used.includes(name));
  return out;
}

/** Which service files came from, or null if neither. */
export function detectSource(files: ImportFile[]): ImportSource | null {
  for (const file of files) {
    if (!/\.csv$/i.test(file.name)) continue;
    const firstLine = file.text.replace(/^﻿/, "").split(/\r?\n/, 1)[0] ?? "";
    const columns = firstLine.split(",").map(columnKey);
    if (columns.includes("letterboxduri") || /letterboxd list export/i.test(firstLine)) return "letterboxd";
    if (columns.includes("const")) return "imdb";
  }
  return null;
}

export function parseExport(files: ImportFile[], today = todayIso()): ParsedImport | null {
  const source = detectSource(files);
  const parsed = source === "letterboxd" ? parseLetterboxd(files, today) : source === "imdb" ? parseImdb(files, today) : null;
  if (!parsed) return null;
  // A series in the ratings and the watchlist is one thing left out, not two.
  const seen = new Set<string>();
  parsed.skipped = parsed.skipped.filter((s) => {
    const key = `${s.title}|${s.reason}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return parsed;
}

/** Every film an import mentions, once. */
export function filmsToMatch(parsed: ParsedImport): FilmRef[] {
  const all = new Map<string, FilmRef>();
  for (const log of parsed.logs) all.set(log.film.key, log.film);
  for (const f of parsed.films) all.set(f.film.key, f.film);
  for (const list of parsed.lists) for (const { film } of list.films) all.set(film.key, film);
  return [...all.values()];
}
