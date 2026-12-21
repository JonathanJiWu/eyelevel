/**
 * Offering Android updates: versions, GitHub's latest release, and
 * /api/app-version.
 */
import { GET as appVersionRoute } from "@/app/api/app-version+api";
import { compareVersions, isNewer, parseLatestRelease, parseVersion, updatesOffered } from "@/src/lib/appVersion";
import { __resetLatestRelease, getLatestRelease } from "@/src/server/appVersion";
import { __resetRateLimits } from "@/src/server/http";

const RELEASE = {
  tag_name: "v1.2.1",
  html_url: "https://github.com/JonathanJiWu/eyelevel/releases/tag/v1.2.1",
  draft: false,
  prerelease: false,
  assets: [
    { name: "notes.txt", browser_download_url: "https://github.com/JonathanJiWu/eyelevel/releases/download/v1.2.1/notes.txt" },
    { name: "eyelevel-1.2.1-arm64.apk", browser_download_url: "https://github.com/JonathanJiWu/eyelevel/releases/download/v1.2.1/eyelevel-1.2.1-arm64.apk" },
  ],
};

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("versions", () => {
  it("reads tags and version strings", () => {
    expect(parseVersion("v1.2.1")).toBe("1.2.1");
    expect(parseVersion("1.10.0")).toBe("1.10.0");
    expect(parseVersion("1.2")).toBeNull();
    expect(parseVersion("v1.2.1-beta")).toBeNull();
    expect(parseVersion(undefined)).toBeNull();
  });

  it("compares part by part, not as text", () => {
    expect(compareVersions("1.10.0", "1.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.2.0", "1.2.1")).toBeLessThan(0);
    expect(compareVersions("v1.2.1", "1.2.1")).toBe(0);
  });

  it("offers only a newer release", () => {
    const latest = { version: "1.2.1", url: RELEASE.html_url, apk: null };
    expect(isNewer(latest, "1.2.0")).toBe(true);
    expect(isNewer(latest, "1.2.1")).toBe(false);
    expect(isNewer(latest, "1.3.0")).toBe(false);
    expect(isNewer(latest, null)).toBe(false);
    expect(isNewer(null, "1.2.0")).toBe(false);
  });

  it("only the Android app from GitHub offers updates; a store's version updates through the store", () => {
    expect(updatesOffered("android", undefined)).toBe(true);
    expect(updatesOffered("android", "")).toBe(true);
    expect(updatesOffered("android", "github")).toBe(true);
    expect(updatesOffered("android", "play")).toBe(false);
    expect(updatesOffered("ios", undefined)).toBe(false);
    expect(updatesOffered("web", undefined)).toBe(false);
  });
});

describe("parseLatestRelease", () => {
  it("keeps the version, the release page and the APK", () => {
    expect(parseLatestRelease(RELEASE)).toEqual({ version: "1.2.1", url: RELEASE.html_url, apk: RELEASE.assets[1].browser_download_url });
  });

  it("skips drafts, pre-releases, odd tags and links that aren't GitHub's", () => {
    expect(parseLatestRelease({ ...RELEASE, draft: true })).toBeNull();
    expect(parseLatestRelease({ ...RELEASE, prerelease: true })).toBeNull();
    expect(parseLatestRelease({ ...RELEASE, tag_name: "nightly" })).toBeNull();
    expect(parseLatestRelease({ ...RELEASE, html_url: "https://example.com/eyelevel" })).toBeNull();
    expect(parseLatestRelease(null)).toBeNull();
  });

  it("still offers the release page without an APK", () => {
    expect(parseLatestRelease({ ...RELEASE, assets: [] })?.apk).toBeNull();
  });
});

describe("getLatestRelease and /api/app-version", () => {
  let fetchSpy: jest.SpyInstance;
  beforeEach(() => {
    __resetLatestRelease();
    __resetRateLimits();
    fetchSpy = jest.spyOn(globalThis, "fetch");
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it("asks GitHub once an hour", async () => {
    fetchSpy.mockResolvedValue(answer(200, RELEASE));
    const now = Date.now();
    await expect(getLatestRelease(now)).resolves.toMatchObject({ version: "1.2.1" });
    await getLatestRelease(now + 30 * 60 * 1000);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toBe("https://api.github.com/repos/JonathanJiWu/eyelevel/releases/latest");
    await getLatestRelease(now + 61 * 60 * 1000);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("no release yet is nothing to offer; a failure keeps the last answer", async () => {
    fetchSpy.mockResolvedValueOnce(answer(404, { message: "Not Found" }));
    const now = Date.now();
    await expect(getLatestRelease(now)).resolves.toBeNull();
    fetchSpy.mockResolvedValueOnce(answer(200, RELEASE));
    await expect(getLatestRelease(now + 2 * 60 * 60 * 1000)).resolves.toMatchObject({ version: "1.2.1" });
    fetchSpy.mockResolvedValueOnce(answer(503, {}));
    await expect(getLatestRelease(now + 4 * 60 * 60 * 1000)).resolves.toMatchObject({ version: "1.2.1" });
    fetchSpy.mockRejectedValueOnce(new Error("offline"));
    await expect(getLatestRelease(now + 6 * 60 * 60 * 1000)).resolves.toMatchObject({ version: "1.2.1" });
  });

  it("the route answers with the release, cached by the CDN for an hour", async () => {
    fetchSpy.mockResolvedValue(answer(200, RELEASE));
    const response = await appVersionRoute(new Request("http://localhost/api/app-version"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("s-maxage=3600");
    await expect(response.json()).resolves.toEqual({ version: "1.2.1", url: RELEASE.html_url, apk: RELEASE.assets[1].browser_download_url });
  });

  it("the route says so when there's no release", async () => {
    fetchSpy.mockResolvedValue(answer(404, {}));
    const response = await appVersionRoute(new Request("http://localhost/api/app-version"));
    await expect(response.json()).resolves.toEqual({ version: null });
  });
});
