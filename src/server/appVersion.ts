/**
 * The latest Android release, from the repository's GitHub releases, for
 * /api/app-version. Kept for an hour in memory (and by the CDN, see the
 * route), so GitHub is asked rarely; a failed request keeps the last answer.
 */
import { parseLatestRelease, type LatestRelease } from "@/src/lib/appVersion";

const REPO = process.env.EYELEVEL_RELEASES_REPO || "JonathanJiWu/eyelevel";
const API = (process.env.GITHUB_API_BASE_URL || "https://api.github.com").replace(/\/+$/, "");
const KEEP_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 8000;

let cached: { at: number; release: LatestRelease | null } | null = null;

export async function getLatestRelease(now = Date.now()): Promise<LatestRelease | null> {
  if (cached && now - cached.at < KEEP_MS) return cached.release;
  try {
    const response = await fetch(`${API}/repos/${REPO}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "eyelevel" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // No release yet answers 404: nothing to offer.
    const release = response.status === 404 ? null : response.ok ? parseLatestRelease(await response.json()) : undefined;
    if (release === undefined) throw new Error(`GitHub answered ${response.status}`);
    cached = { at: now, release };
    return release;
  } catch (error) {
    console.warn("[app-version] couldn't read the latest release:", error);
    return cached?.release ?? null;
  }
}

export function __resetLatestRelease() {
  cached = null;
}
