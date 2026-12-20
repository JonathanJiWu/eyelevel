import { handle, json } from "@/src/server/http";
import { getLatestRelease } from "@/src/server/appVersion";

/**
 * The latest Android release ({ version, url, apk }), or { version: null }
 * when there isn't one. The app asks once a day to offer updates.
 */
export function GET(request: Request) {
  return handle(request, async () => {
    const release = await getLatestRelease();
    return json(release ?? { version: null }, { cache: "public, max-age=600, s-maxage=3600, stale-while-revalidate=86400" });
  });
}
