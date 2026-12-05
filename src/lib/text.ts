const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "into", "nor", "of", "on", "or", "the", "to", "with"]);

/**
 * Title case for TMDB keyword names, which are lowercase ("french new wave"
 * → "French New Wave", "neo-noir" → "Neo-noir"). Small words stay lowercase
 * except at the start; only first letters change.
 */
export function titleCase(text: string): string {
  return text
    .split(" ")
    .map((word, i) => (i > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}
