/**
 * Curated lenses: one-tap filter presets for film lovers. Themes and studios
 * are named here and resolved to TMDB ids at runtime (see lookups.ts), so a
 * lens only appears when TMDB knows its keywords and companies.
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

export const LENS_DEFINITIONS: LensDefinition[] = [
  { id: "hidden-gems", title: "Hidden gems", blurb: "Rated highly, seen by few", params: { ratingMin: "7.2", votesMin: "50", votesMax: "1500", sort: "rating" } },
  { id: "the-canon", title: "The canon", blurb: "Acclaimed by thousands", params: { ratingMin: "8", votesMin: "5000", sort: "rating" } },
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
