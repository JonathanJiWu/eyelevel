import { collectionById } from "@/src/lib/collections";

/**
 * Curated lenses: one-tap filter presets for film lovers. Themes and studios
 * are named here and resolved to TMDB ids at runtime (see lookups.ts), so a
 * lens only appears when TMDB knows its keywords and companies. A lens can
 * also open a hand-picked collection (see collections.ts).
 */
export interface LensDefinition {
  id: string;
  title: string;
  blurb: string;
  /** Discover URL params, e.g. { ratingMin: "8", sort: "rating" }. */
  params?: Record<string, string>;
  /** TMDB keyword names (exact). */
  keywords?: string[];
  /** TMDB company names (exact). */
  companies?: string[];
}

/** The lens that opens a collection, with the collection's title and blurb. */
function collectionLens(id: string): LensDefinition {
  const collection = collectionById(id);
  if (!collection) throw new Error(`Unknown collection "${id}".`);
  return { id, title: collection.title, blurb: collection.blurb, params: { collection: id } };
}

export const LENS_DEFINITIONS: LensDefinition[] = [
  { id: "hidden-gems", title: "Hidden gems", blurb: "Rated highly, seen by few", params: { ratingMin: "7.2", votesMin: "50", votesMax: "1500", sort: "rating" } },
  { id: "the-canon", title: "The canon", blurb: "Acclaimed by thousands", params: { ratingMin: "8", votesMin: "5000", sort: "rating" } },
  collectionLens("so-bad-its-good"),
  collectionLens("lost-money-won-hearts"),
  collectionLens("hated-on-release"),
  collectionLens("critics-not-crowds"),
  // TMDB's voters, not IMDb's: the score is TMDB's average.
  { id: "internet-hated-it", title: "The internet hated it", blurb: "1,000+ TMDB votes, averaging 4.5 or less", params: { ratingMax: "4.5", votesMin: "1000" } },
  collectionLens("non-english-25"),
  collectionLens("japan-loves-these"),
  collectionLens("nineties-kids"),
  {
    id: "not-boring-arthouse",
    title: "Not-boring arthouse",
    blurb: "Indie studios, big crowds, scores of 7+",
    params: { ratingMin: "7", votesMin: "2000" },
    companies: ["A24", "Searchlight Pictures", "Fox Searchlight Pictures", "Focus Features", "Annapurna Pictures"],
  },
  collectionLens("sequel-was-better"),
  collectionLens("scarred-us-as-kids"),
  { id: "neo-noir", title: "Neo-noir", blurb: "Rain, neon and moral rot", keywords: ["neo-noir"] },
  { id: "film-noir", title: "Film noir", blurb: "Fatalism in black and white", keywords: ["film noir"] },
  { id: "french-new-wave", title: "French New Wave", blurb: "Jump cuts and Paris streets", keywords: ["french new wave"] },
  { id: "studio-ghibli", title: "Studio Ghibli", blurb: "Hand-drawn wonder", companies: ["Studio Ghibli"] },
  { id: "a24", title: "A24", blurb: "Modern indie touchstones", companies: ["A24"] },
  { id: "silent-era", title: "Silent era", blurb: "Before the talkies", params: { decades: "silent", votesMin: "50", sort: "rating" } },
  { id: "new-hollywood", title: "New Hollywood", blurb: "American auteurs, 1967–1982", params: { yearFrom: "1967", yearTo: "1982", country: "US", ratingMin: "7", sort: "rating" } },
  { id: "korean-cinema", title: "Korean cinema", blurb: "Thrillers, melodramas, masterpieces", params: { country: "KR", ratingMin: "7", sort: "rating" } },
  { id: "midnight-movies", title: "Midnight movies", blurb: "Cult favorites", keywords: ["cult film"] },
  { id: "under-90", title: "Under 90 minutes", blurb: "Short, sharp, great", params: { runtime: "short", ratingMin: "7", sort: "rating" } },
  { id: "slow-burn", title: "Slow burn", blurb: "Long, patient, rewarding", params: { runtime: "long", ratingMin: "7.5", sort: "rating" } },
];

/** Themes offered as one-tap chips in the filter sheet. */
export const THEME_SUGGESTIONS = [
  "neo-noir",
  "film noir",
  "french new wave",
  "coming of age",
  "surrealism",
  "dystopia",
  "cult film",
  "independent film",
  "black and white",
  "silent film",
  "based on novel or book",
  "time travel",
];

/** Studios offered as one-tap chips in the filter sheet. */
export const STUDIO_SUGGESTIONS = [
  "A24",
  "Studio Ghibli",
  "Neon",
  "Searchlight Pictures",
  "Focus Features",
  "Annapurna Pictures",
  "Janus Films",
  "Blumhouse Productions",
  "Toho",
  "Les Films du Carrosse",
];
