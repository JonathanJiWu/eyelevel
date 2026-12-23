/**
 * Trailer playback helpers: the queue of candidates, YouTube's player events
 * and the URLs the player and its fallbacks open.
 *
 * public/trailer-embed.html (the page the Android web view loads) repeats the
 * parsing in parsePlayerMessage; keep them in step.
 */
import type { TrailerCandidate } from "@/src/types/movies";

/** YouTube player errors after which the next trailer is tried: invalid id, HTML5 error, not found, embedding not allowed, age/referrer restrictions. */
export const ADVANCE_ERRORS: readonly number[] = [2, 5, 100, 101, 150, 152, 153];

/** The first trailer in the queue that hasn't failed to play, or null when none is left. */
export function nextTrailer(queue: readonly TrailerCandidate[], failed: ReadonlySet<string>): TrailerCandidate | null {
  return queue.find((trailer) => !failed.has(trailer.key)) ?? null;
}

export type PlayerEvent = { kind: "ready" } | { kind: "error"; code: number };

/**
 * Reads a message from YouTube's embedded player (a JSON string or its parsed object); null for anything else.
 * After only the handshake the player never posts onStateChange (it does for an addEventListener command), so
 * the end of a video isn't among its events here.
 */
export function parsePlayerMessage(data: unknown): PlayerEvent | null {
  let message: unknown = data;
  if (typeof data === "string") {
    try {
      message = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (!message || typeof message !== "object") return null;
  const { event, info } = message as { event?: unknown; info?: unknown };
  if (event === "onReady") return { kind: "ready" };
  if (event === "onError" && typeof info === "number" && Number.isInteger(info)) return { kind: "error", code: info };
  return null;
}

/** YouTube's privacy-enhanced embed; `origin` is the page that hosts it. */
export function embedUrl(key: string, origin: string): string {
  return `https://www.youtube-nocookie.com/embed/${key}?autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(origin)}`;
}

export const watchUrl = (key: string): string => `https://www.youtube.com/watch?v=${key}`;

export const vimeoUrl = (key: string): string => `https://vimeo.com/${key}`;

export function youtubeSearchUrl(title: string, year: number | null): string {
  const query = [title, year, "trailer"].filter((part) => part !== null && part !== "").join(" ");
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}
