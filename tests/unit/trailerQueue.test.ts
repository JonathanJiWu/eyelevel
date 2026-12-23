/**
 * The trailer player's building blocks: the queue, YouTube's player events,
 * the embed URLs and the static embed page the app's web view loads.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { ADVANCE_ERRORS, embedUrl, nextTrailer, parsePlayerMessage, vimeoUrl, watchUrl, youtubeSearchUrl } from "@/src/lib/trailers";
import type { TrailerCandidate } from "@/src/types/movies";

const candidate = (key: string): TrailerCandidate => ({
  key,
  name: key,
  type: "Trailer",
  official: true,
  language: "en",
  publishedAt: null,
  source: "tmdb",
});

describe("nextTrailer", () => {
  const queue = [candidate("aaaaaaaaaaa"), candidate("bbbbbbbbbbb"), candidate("ccccccccccc")];
  it("returns the first key that hasn't failed, then null", () => {
    expect(nextTrailer(queue, new Set())?.key).toBe("aaaaaaaaaaa");
    expect(nextTrailer(queue, new Set(["aaaaaaaaaaa"]))?.key).toBe("bbbbbbbbbbb");
    expect(nextTrailer(queue, new Set(["aaaaaaaaaaa", "ccccccccccc"]))?.key).toBe("bbbbbbbbbbb");
    expect(nextTrailer(queue, new Set(queue.map((c) => c.key)))).toBeNull();
    expect(nextTrailer([], new Set())).toBeNull();
  });
});

describe("parsePlayerMessage", () => {
  it("reads YouTube's player events", () => {
    expect(parsePlayerMessage('{"event":"onError","info":150}')).toEqual({ kind: "error", code: 150 });
    expect(parsePlayerMessage('{"event":"onReady"}')).toEqual({ kind: "ready" });
    expect(parsePlayerMessage({ event: "onError", info: 101 })).toEqual({ kind: "error", code: 101 });
  });
  it("ignores everything else", () => {
    for (const data of [
      "not json",
      "",
      null,
      undefined,
      42,
      "[]",
      // The player never posts onStateChange after only the handshake (it does only for an addEventListener command), so an ended video isn't read.
      '{"event":"onStateChange","info":0}',
      '{"event":"onStateChange","info":1}',
      '{"event":"onError","info":"150"}',
      '{"event":"infoDelivery","info":{}}',
      '{"kind":"ready"}',
      '{"type":"ready"}',
    ]) {
      expect(parsePlayerMessage(data)).toBeNull();
    }
  });
});

describe("urls", () => {
  it("builds the privacy-enhanced embed URL", () => {
    expect(embedUrl("abcdefghijk", "https://eyelevel-pi.vercel.app")).toBe(
      "https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=https%3A%2F%2Feyelevel-pi.vercel.app",
    );
  });
  it("links to the watch pages and the search", () => {
    expect(watchUrl("abcdefghijk")).toBe("https://www.youtube.com/watch?v=abcdefghijk");
    expect(vimeoUrl("123456")).toBe("https://vimeo.com/123456");
    expect(youtubeSearchUrl("Heat", 1995)).toBe("https://www.youtube.com/results?search_query=Heat%201995%20trailer");
    expect(youtubeSearchUrl("Up & Away", null)).toBe("https://www.youtube.com/results?search_query=Up%20%26%20Away%20trailer");
  });
  it("advances on these player errors", () => {
    expect(ADVANCE_ERRORS).toEqual([2, 5, 100, 101, 150, 152, 153]);
  });
});

describe("public/trailer-embed.html", () => {
  const html = fs.readFileSync(path.join(__dirname, "../../public/trailer-embed.html"), "utf8");
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1] ?? "";

  it("allows only its own inline script, by hash, and the YouTube frame", () => {
    expect(scripts).toHaveLength(1);
    const hash = `'sha256-${crypto.createHash("sha256").update(scripts[0][1], "utf8").digest("base64")}'`;
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-src https://www.youtube-nocookie.com");
    expect(csp).toContain(`script-src ${hash}`);
    expect(csp).not.toMatch(/unsafe-(eval)|script-src[^;]*unsafe-inline/);
  });

  it("embeds only a v that is exactly 11 URL-safe characters, and builds the iframe with DOM APIs", () => {
    const script = scripts[0][1];
    expect(script).toContain("/^[\\w-]{11}$/");
    expect(script).not.toMatch(/innerHTML|document\.write|eval\(/);
    expect(script).toContain("createElement");
  });
});
