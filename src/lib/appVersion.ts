/**
 * The Android app's version and its updates. The APK on GitHub isn't in a
 * store, so it checks for a newer release itself (src/components/UpdateNotice.tsx);
 * the website answers from the repository's latest GitHub release
 * (app/api/app-version+api.ts). A build for Google Play doesn't ask.
 */

export interface LatestRelease {
  /** "1.2.1" */
  version: string;
  /** The release page: what it says, and the APK to download. */
  url: string;
  /** The APK itself, when the release has one. */
  apk: string | null;
}

/** How often the app asks (it also asks when someone taps "Check for updates"). */
export const UPDATE_CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)$/;

/** The version in a tag or version string ("v1.2.1" or "1.2.1"), or null. */
export function parseVersion(value: unknown): string | null {
  const match = typeof value === "string" ? VERSION.exec(value.trim()) : null;
  return match ? `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}` : null;
}

/** Below zero when `a` is older than `b`, zero when the same, above zero when newer. */
export function compareVersions(a: string, b: string): number {
  const left = (parseVersion(a) ?? "0.0.0").split(".").map(Number);
  const right = (parseVersion(b) ?? "0.0.0").split(".").map(Number);
  for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i] - right[i];
  return 0;
}

const GITHUB_PAGE = /^https:\/\/github\.com\//;

/** A release as GitHub's API describes it, reduced to what the app needs; null if it isn't usable. */
export function parseLatestRelease(body: unknown): LatestRelease | null {
  if (!body || typeof body !== "object") return null;
  const release = body as { tag_name?: unknown; html_url?: unknown; draft?: unknown; prerelease?: unknown; assets?: unknown };
  const version = parseVersion(release.tag_name);
  if (!version || release.draft === true || release.prerelease === true) return null;
  if (typeof release.html_url !== "string" || !GITHUB_PAGE.test(release.html_url)) return null;
  const assets = Array.isArray(release.assets) ? (release.assets as { name?: unknown; browser_download_url?: unknown }[]) : [];
  const apk = assets.find((a) => typeof a.name === "string" && a.name.endsWith(".apk") && typeof a.browser_download_url === "string");
  const apkUrl = apk && GITHUB_PAGE.test(String(apk.browser_download_url)) ? String(apk.browser_download_url) : null;
  return { version, url: release.html_url, apk: apkUrl };
}

/** Whether `latest` is newer than the version running now. */
export function isNewer(latest: LatestRelease | null, current: string | null | undefined): latest is LatestRelease {
  return Boolean(latest && current && parseVersion(current) && compareVersions(latest.version, current) > 0);
}

/**
 * Whether this build offers updates from GitHub: the Android app, unless it
 * was built for a store (EXPO_PUBLIC_DISTRIBUTION=play). Google Play lets an
 * app update only through Play, so its version never points to the APK.
 */
export function updatesOffered(os: string, distribution: string | undefined): boolean {
  return os === "android" && distribution !== "play";
}
