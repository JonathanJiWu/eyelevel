/**
 * Editor's Choice lists that ship with the app: the long-form chronologies
 * and the hand-picked lists. They are on the shelf for everyone, after the
 * lists editors publish. On the editor's desk an editor can copy one into a
 * draft; publishing it, under the same slug, replaces the built-in version.
 * The Discover programme can also leave a built-in list off the shelf.
 */
import { EDITORIAL_LIMITS, type EditorialContent, type EditorialList } from "@/src/data/types";
import { countFilms } from "@/src/lib/editorial";
import { COMING_OF_AGE, WORLD_WAR_II } from "./chronologies";
import {
  CRITICS_NOT_CROWDS,
  HATED_ON_RELEASE,
  JAPAN_LOVES_THESE,
  LOST_MONEY_WON_HEARTS,
  NINETIES_KIDS,
  NON_ENGLISH_25,
  SCARRED_US_AS_KIDS,
  SEQUEL_WAS_BETTER,
  SO_BAD_ITS_GOOD,
} from "./collections";

export interface BuiltInList extends EditorialContent {
  /** Also the URL: /editors-choice/{slug}. */
  slug: string;
}

/** In shelf order. */
export const BUILT_IN_LISTS: readonly BuiltInList[] = [
  WORLD_WAR_II,
  LOST_MONEY_WON_HEARTS,
  NON_ENGLISH_25,
  COMING_OF_AGE,
  HATED_ON_RELEASE,
  CRITICS_NOT_CROWDS,
  JAPAN_LOVES_THESE,
  SEQUEL_WAS_BETTER,
  NINETIES_KIDS,
  SCARRED_US_AS_KIDS,
  SO_BAD_ITS_GOOD,
];

// Ranked after every published list, whose ranks stop at EDITORIAL_LIMITS.rank.
const SHELF: readonly EditorialList[] = BUILT_IN_LISTS.map((list, i) => ({
  ...list,
  filmCount: countFilms(list),
  rank: EDITORIAL_LIMITS.rank + 1 + i,
  createdAt: null,
  updatedAt: null,
  publishedAt: null,
}));

const BY_SLUG = new Map(SHELF.map((list) => [list.slug, list]));

/** The built-in list with this slug, as it appears on the shelf. */
export function builtInList(slug: string | null | undefined): EditorialList | null {
  return slug ? (BY_SLUG.get(slug) ?? null) : null;
}

/**
 * The whole Editor's Choice shelf: the published lists in their order, then
 * the built-in lists, leaving out any that a published list replaces and any
 * the Discover programme leaves off the shelf (`hidden`).
 */
export function withBuiltIns(published: readonly EditorialList[], hidden: readonly string[] = []): EditorialList[] {
  const left = new Set([...published.map((list) => list.slug), ...hidden]);
  return [...published, ...SHELF.filter((list) => !left.has(list.slug))];
}
