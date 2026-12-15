const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "into", "nor", "of", "on", "or", "the", "to", "with"]);

/**
 * Title case for TMDB keyword names, which are lowercase ("french new wave"
 * → "French New Wave", "neo-noir" → "Neo-noir"). Small words stay lowercase
 * except at the start; only first letters change.
 */
/** "A", "A or B", "A, B or C"; past `max` items, a count ("4 countries"). */
export function orList(items: string[], plural: string, max = 3): string {
  if (items.length > max) return `${items.length} ${plural}`;
  if (items.length < 2) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

export function titleCase(text: string): string {
  return text
    .split(" ")
    .map((word, i) => (i > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}

/** A running time: "2h 28m", "45m"; null when unknown. */
export function formatRuntime(minutes: number | null | undefined): string | null {
  if (!minutes) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}
