/**
 * Watch together: the films a group of friends all want to watch, filtered
 * and ordered like Discover, plus picks and suggestions for the group.
 *
 * Everything here is pure, so it can be unit-tested. Friends' watchlists
 * keep only each film's title, poster, year and first few genres; the screen
 * supplies the rest (film facts, streaming offers and filmographies) as the
 * lookups arrive, and a film whose verdict needs a lookup that hasn't arrived
 * yet is counted as pending instead of being guessed.
 */
import type { FilmFacts, Recommendation, WatchAvailability } from "@/src/types/movies";
import type { Participant } from "./compare";
import {
  matchesMovieFacts,
  matchesSummary,
  matchesWatchProviders,
  matchesYears,
  needsMovieFacts,
  needsWatchLookup,
  type MovieFilters,
  type PersonFilter,
  type SortKey,
} from "./filters";

/**
 * all: everyone in the group wants it. some: two or more do, but not all
 * (groups of three or more). mine: only the viewer wants it. theirs: friends
 * want it, the viewer doesn't (yet). seen: two or more have seen it.
 */
export type TogetherView = "all" | "some" | "mine" | "theirs" | "seen";

export const TOGETHER_VIEWS: TogetherView[] = ["all", "some", "mine", "theirs", "seen"];

/** Most friends in one group (besides the viewer). */
export const MAX_GROUP = 10;

/** One film anyone in the group saved or saw. */
export interface GroupFilm {
  id: number;
  title: string;
  posterPath: string | null;
  year: number | null;
  /** Genres known without a lookup (friends share only the first few). */
  genreIds: number[];
  /** Who has it in a watchlist, in member order (the viewer first). */
  wantedBy: string[];
  /** Who has seen it (friends who share what they've seen). */
  seenBy: string[];
  /** Ratings out of 5 (friends who share ratings). */
  ratings: Record<string, number>;
}

export interface Group {
  /** Member uids, the viewer first. */
  members: string[];
  films: GroupFilm[];
  byId: ReadonlyMap<number, GroupFilm>;
}

/** Everyone's films side by side. The first participant is the viewer. */
export function buildGroup(participants: Participant[]): Group {
  const byId = new Map<number, GroupFilm>();
  for (const participant of participants) {
    for (const [id, movie] of participant.movies) {
      let film = byId.get(id);
      if (!film) {
        film = { id, title: movie.title, posterPath: movie.posterPath, year: movie.year, genreIds: movie.genreIds, wantedBy: [], seenBy: [], ratings: {} };
        byId.set(id, film);
      }
      if (!film.posterPath && movie.posterPath) film.posterPath = movie.posterPath;
      if (film.year === null && movie.year !== null) film.year = movie.year;
      if (movie.genreIds.length > film.genreIds.length) film.genreIds = movie.genreIds;
      if (movie.saved) film.wantedBy.push(participant.uid);
      if (movie.watched) film.seenBy.push(participant.uid);
      if (movie.rating) film.ratings[participant.uid] = movie.rating;
    }
  }
  return { members: participants.map((p) => p.uid), films: [...byId.values()], byId };
}

/** Whether a film belongs in a view. */
export function inView(film: GroupFilm, view: TogetherView, members: readonly string[]): boolean {
  const n = members.length;
  const me = members[0];
  switch (view) {
    case "all":
      return n >= 2 && film.wantedBy.length === n;
    case "some":
      return film.wantedBy.length >= 2 && film.wantedBy.length < n;
    case "mine":
      return film.wantedBy.length === 1 && film.wantedBy[0] === me;
    case "theirs":
      return film.wantedBy.length > 0 && !film.wantedBy.includes(me);
    case "seen":
      return film.seenBy.length >= 2;
  }
}

/** The films in a view; `hideSeen` drops films anyone in the group has seen (except in the seen view). */
export function viewFilms(group: Group, view: TogetherView, hideSeen: boolean): GroupFilm[] {
  return group.films.filter((f) => inView(f, view, group.members) && !(hideSeen && view !== "seen" && f.seenBy.length > 0));
}

/** The views worth offering for a group of this size, with how many films each holds. */
export function viewCounts(group: Group, hideSeen: boolean): { view: TogetherView; count: number }[] {
  const n = group.members.length;
  return TOGETHER_VIEWS.filter((view) => view !== "some" || n >= 3).map((view) => ({ view, count: viewFilms(group, view, hideSeen).length }));
}

/** 0–100: of the films anyone wants, the share everyone wants (the Jaccard index for two people). */
export function matchScore(group: Group): number {
  const n = group.members.length;
  const wanted = group.films.filter((f) => f.wantedBy.length > 0);
  if (n < 2 || !wanted.length) return 0;
  return Math.round((wanted.filter((f) => f.wantedBy.length === n).length / wanted.length) * 100);
}

/** What the screen has looked up so far. */
export interface FilmLookups {
  facts: ReadonlyMap<number, FilmFacts | null>;
  offers: ReadonlyMap<number, WatchAvailability | null>;
  /** Film ids per person filter, by personKey. */
  filmographies: ReadonlyMap<string, ReadonlySet<number>>;
}

export const NO_LOOKUPS: FilmLookups = { facts: new Map(), offers: new Map(), filmographies: new Map() };

export const personKey = (person: PersonFilter) => `${person.id}:${person.role}`;

/**
 * Whether the filters need each film's facts: anything beyond the release
 * year a watchlist keeps (all genres, rating, votes, language, runtime, age
 * rating, themes, studios, country).
 */
export function filtersNeedFacts(filters: MovieFilters): boolean {
  return (
    filters.genres.length > 0 ||
    filters.excludeGenres.length > 0 ||
    filters.ratingMin !== null ||
    filters.ratingMax !== null ||
    filters.votesMin !== null ||
    filters.votesMax !== null ||
    filters.languages.length > 0 ||
    needsMovieFacts(filters)
  );
}

/** Whether ordering by this sort needs each film's facts. */
export function sortNeedsFacts(sort: SortKey): boolean {
  return sort === "rating" || sort === "popularity";
}

/**
 * Whether a film passes the filters: true or false once known, undefined
 * while a lookup it needs hasn't arrived. A known mismatch is final even
 * while other lookups are pending.
 */
export function matchesFilm(film: { id: number; year: number | null }, filters: MovieFilters, lookups: FilmLookups): boolean | undefined {
  let unknown = false;
  if (filtersNeedFacts(filters)) {
    const facts = lookups.facts.get(film.id);
    if (facts === undefined) unknown = true;
    else if (facts === null || !matchesSummary(facts, filters) || !matchesMovieFacts(facts, filters)) return false;
  } else if (!matchesYears(film.year, filters)) {
    return false;
  }
  for (const person of filters.people) {
    const films = lookups.filmographies.get(personKey(person));
    if (!films) unknown = true;
    else if (!films.has(film.id)) return false;
  }
  if (needsWatchLookup(filters)) {
    const offers = lookups.offers.get(film.id);
    if (offers === undefined) unknown = true;
    else if (!matchesWatchProviders(offers, filters)) return false;
  }
  return unknown ? undefined : true;
}

/**
 * Whether a suggested film passes the filters. Its summary answers the
 * summary-level filters itself; the rest work as for the group's films.
 */
export function matchesSuggestion(movie: Recommendation, filters: MovieFilters, lookups: FilmLookups): boolean | undefined {
  if (!matchesSummary(movie, filters)) return false;
  let unknown = false;
  if (needsMovieFacts(filters)) {
    const facts = lookups.facts.get(movie.id);
    if (facts === undefined) unknown = true;
    else if (facts === null || !matchesMovieFacts(facts, filters)) return false;
  }
  const rest = matchesFilm({ id: movie.id, year: movie.year }, { ...filters, ...NO_FACT_FILTERS }, lookups);
  if (rest === false) return false;
  return unknown || rest === undefined ? undefined : true;
}

/** The filters that need facts, switched off (for checking everything else). */
const NO_FACT_FILTERS: Partial<MovieFilters> = {
  genres: [],
  excludeGenres: [],
  ratingMin: null,
  ratingMax: null,
  votesMin: null,
  votesMax: null,
  languages: [],
  runtimes: [],
  certifications: [],
  keywords: [],
  companies: [],
  countries: [],
};

const byTitle = (a: GroupFilm, b: GroupFilm) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) || a.id - b.id;

/** Average of the group's ratings, 0 when nobody rated it. */
export function averageRating(film: GroupFilm): number {
  const values = Object.values(film.ratings);
  return values.length ? values.reduce((sum, r) => sum + r, 0) / values.length : 0;
}

/**
 * How a sort orders a group's films. "relevance" is "most wanted": films
 * more of the group want come first (in the seen view: seen by more, then
 * liked more), then by title, so the order never shifts as lookups arrive.
 */
export function compareFilms(sort: SortKey, view: TogetherView, facts: ReadonlyMap<number, FilmFacts | null>): (a: GroupFilm, b: GroupFilm) => number {
  const f = (film: GroupFilm) => facts.get(film.id) ?? null;
  switch (sort) {
    case "rating":
      return (a, b) => (f(b)?.voteAverage ?? -1) - (f(a)?.voteAverage ?? -1) || (f(b)?.voteCount ?? 0) - (f(a)?.voteCount ?? 0) || byTitle(a, b);
    case "popularity":
      return (a, b) => (f(b)?.popularity ?? -1) - (f(a)?.popularity ?? -1) || byTitle(a, b);
    // By the year the watchlists keep, so the order doesn't depend on lookups.
    case "newest":
      return (a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity) || byTitle(a, b);
    case "oldest":
      // Undated films last.
      return (a, b) => (a.year ?? Infinity) - (b.year ?? Infinity) || byTitle(a, b);
    case "title":
      return byTitle;
    default:
      return view === "seen"
        ? (a, b) => b.seenBy.length - a.seenBy.length || averageRating(b) - averageRating(a) || byTitle(a, b)
        : (a, b) => b.wantedBy.length - a.wantedBy.length || byTitle(a, b);
  }
}

export interface Selection {
  /** Films that pass the filters, in order. */
  films: GroupFilm[];
  /** Films in the view still waiting for a lookup. */
  pending: number;
  /** Films in the view before filters. */
  total: number;
}

/** A view's films that pass the filters, ordered by the filters' sort. */
export function selectFilms(
  group: Group,
  { view, filters, hideSeen }: { view: TogetherView; filters: MovieFilters; hideSeen: boolean },
  lookups: FilmLookups,
): Selection {
  return filterFilms(viewFilms(group, view, hideSeen), view, filters, lookups);
}

/** The candidates (a view's films) that pass the filters, ordered by the filters' sort. */
export function filterFilms(candidates: GroupFilm[], view: TogetherView, filters: MovieFilters, lookups: FilmLookups): Selection {
  const films: GroupFilm[] = [];
  let pending = 0;
  for (const film of candidates) {
    const verdict = matchesFilm(film, filters, lookups);
    if (verdict === undefined) pending++;
    else if (verdict) films.push(film);
  }
  films.sort(compareFilms(filters.sort, view, lookups.facts));
  return { films, pending, total: candidates.length };
}

/**
 * Picks one film at random for the group, favouring films more of the group
 * want, and avoiding the previous pick when there's anything else.
 */
export function pickForUs(films: GroupFilm[], random: () => number = Math.random, previous: number | null = null): GroupFilm | null {
  const pool = previous !== null && films.length > 1 ? films.filter((f) => f.id !== previous) : films;
  if (!pool.length) return null;
  const weights = pool.map((f) => 1 + f.wantedBy.length);
  let r = random() * weights.reduce((sum, w) => sum + w, 0);
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r < 0) return pool[i];
  }
  return pool[pool.length - 1];
}

/** A stable shuffle key, so seeds vary between films without changing between renders. */
const scramble = (id: number) => Math.imul(id, 2654435761) >>> 0;

/**
 * The films that best describe the group's shared taste, most telling first:
 * films more of them want, then films two or more have seen and loved (4★+
 * on average), then each member's own wants in turn, so everyone counts.
 */
export function recommendationSeeds(group: Group, max = 12): number[] {
  const seeds: number[] = [];
  const add = (films: GroupFilm[]) => {
    for (const film of films) {
      if (seeds.length >= max) return;
      if (!seeds.includes(film.id)) seeds.push(film.id);
    }
  };
  add(group.films.filter((f) => f.wantedBy.length >= 2).sort((a, b) => b.wantedBy.length - a.wantedBy.length || scramble(a.id) - scramble(b.id)));
  add(
    group.films
      .filter((f) => f.seenBy.length >= 2 && Object.keys(f.ratings).length >= 2 && averageRating(f) >= 4)
      .sort((a, b) => averageRating(b) - averageRating(a) || scramble(a.id) - scramble(b.id)),
  );
  if (seeds.length < max / 2) {
    const own = group.members.map((uid) => group.films.filter((f) => f.wantedBy.includes(uid)).sort((a, b) => scramble(a.id) - scramble(b.id)));
    for (let i = 0; seeds.length < max && own.some((list) => i < list.length); i++) {
      add(own.map((list) => list[i]).filter((f): f is GroupFilm => !!f));
    }
  }
  return seeds;
}

/** Suggestions new to the whole group: nothing anyone has saved or seen. */
export function newToGroup(results: Recommendation[], group: Group): Recommendation[] {
  return results.filter((m) => !group.byId.has(m.id));
}

/** "You and Ana", "You, Ana and Ben", "You and 4 friends". */
export function groupLabel(friendNames: string[]): string {
  if (!friendNames.length) return "Just you";
  if (friendNames.length === 1) return `You and ${friendNames[0]}`;
  if (friendNames.length <= 3) return `You, ${friendNames.slice(0, -1).join(", ")} and ${friendNames[friendNames.length - 1]}`;
  return `You and ${friendNames.length} friends`;
}

/** Tab labels for each view. `friendNames` are the friends in the group. */
export function viewLabel(view: TogetherView, friendNames: string[]): string {
  const pair = friendNames.length === 1;
  switch (view) {
    case "all":
      return pair ? "Both want" : "All want";
    case "some":
      return "Some want";
    case "mine":
      return "Only you";
    case "theirs":
      return pair ? `Only ${friendNames[0]}` : "Only friends";
    case "seen":
      return pair ? "Both seen" : "Seen";
  }
}

/** Names in a list: "Ana", "Ana and Ben", "Ana, Ben and Cy", "Ana, Ben +2". */
export function namesLabel(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
}

/** Recently used groups, newest first: `group` moved to the front, at most `max`. */
export function rememberGroup(recent: string[][], group: string[], max = 4): string[][] {
  if (!group.length) return recent;
  const key = [...group].sort().join(",");
  return [group, ...recent.filter((g) => [...g].sort().join(",") !== key)].slice(0, max);
}

const UID = /^[A-Za-z0-9_-]{1,128}$/;

/** Stored recent groups, or [] when the stored value isn't a list of groups. */
export function parseRecentGroups(raw: string | null, max = 4): string[][] {
  try {
    const value: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(value)) return [];
    return value
      .filter((g): g is string[] => Array.isArray(g) && g.length > 0 && g.length <= MAX_GROUP && g.every((uid) => typeof uid === "string" && UID.test(uid)))
      .slice(0, max);
  } catch {
    return [];
  }
}
