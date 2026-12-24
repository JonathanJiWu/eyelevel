/**
 * Trailers play in a layer inside eyelevel; the film page's "Watch trailer"
 * opens it for every film. These check the queue, the layer's states and the
 * player's address, not playback: YouTube's player is stood in for.
 */
import type { Locator, Page } from "@playwright/test";
import { expect, test, trackErrors } from "./helpers";

const YOUTUBE = "https://www.youtube-nocookie.com";
/** The Matrix Reloaded: the mock TMDB lists its official trailer, then a teaser (even ids have videos). */
const EVEN = 604;
/** The Matrix: TMDB lists no videos, so the server answers with the mock YouTube search's result. */
const ODD = 603;
/** What YouTube's player posts when a video can't play here (150: its owner doesn't allow embedding). */
const CANT_EMBED = JSON.stringify({ event: "onError", info: 150 });
/** What a page tells YouTube's player so that it posts its events (as YouTube's own script does). */
const LISTENING = JSON.stringify({ event: "listening", id: 1, channel: "widget" });

/**
 * Stands in for YouTube's player: it remembers the messages it hears and, like
 * the real one, answers the handshake, but only on hearing its `answerAt`th message.
 */
const standInPlayer = (answerAt: number) => `<!doctype html><title>Player</title><script>
  window.heard = [];
  addEventListener("message", (e) => {
    heard.push([e.origin, e.data]);
    if (heard.length === ${answerAt}) parent.postMessage(JSON.stringify({ event: "initialDelivery", info: {}, id: 1, channel: "widget" }), "*");
  });
</script>`;

// No real YouTube: the tests run offline, and in CI the real player would
// look up the mock's made-up keys and report them missing (error 150). The
// stand-in answers the third handshake, so the tests see the page ask again
// until it does.
test.beforeEach(async ({ context }) => {
  await context.route(`${YOUTUBE}/**`, (route) => route.fulfill({ contentType: "text/html", body: standInPlayer(3) }));
  await context.route("https://www.youtube.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>YouTube</title>" }));
});

/** The messages the stand-in player for `key` heard, as [origin, data]. */
async function heardByPlayer(page: Page, key: string): Promise<[string, string][]> {
  const frame = page.frames().find((f) => f.url().startsWith(`${YOUTUBE}/embed/${key}?`));
  return frame ? frame.evaluate(() => (window as unknown as { heard: [string, string][] }).heard) : [];
}

/** The film's trailer keys, best first, as the server answers them. */
async function trailerKeys(page: Page, id: number): Promise<string[]> {
  const response = await page.request.get(`/api/movie/${id}/trailers`);
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { trailers: { key: string }[] }).trailers.map((trailer) => trailer.key);
}

/** YouTube's privacy-enhanced player for `key`, playing at once, posting its events to the page at `origin`. */
const embedSrc = (key: string, origin: string) => `${YOUTUBE}/embed/${key}?autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(origin)}`;

const origin = (page: Page) => new URL(page.url()).origin;
const player = (page: Page) => page.getByTestId("trailer-frame").locator("iframe");
const anyPlayer = (page: Page) => page.locator(`iframe[src^="${YOUTUBE}/"]`);

async function openTrailer(page: Page) {
  await page.getByRole("button", { name: "Watch trailer" }).click();
  await expect(page.getByTestId("trailer-layer")).toBeVisible();
  // Its heading is the film's title, with no eyebrow over it.
  await expect(page.getByTestId("trailer-layer").getByText("Trailer", { exact: true })).toHaveCount(0);
}

/** The page told the stand-in player to post its events until it answered (the third time), and then stopped. */
async function expectHandshake(page: Page, key: string) {
  const asked: [string, string] = [origin(page), LISTENING];
  await expect.poll(() => heardByPlayer(page, key)).toEqual([asked, asked, asked]);
  // Four more beats of the handshake.
  await page.waitForTimeout(1000);
  expect(await heardByPlayer(page, key)).toEqual([asked, asked, asked]);
}

/** Clicks a link that opens in a new tab, and returns the tab. */
async function newTab(page: Page, link: Locator) {
  const [tab] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
  return tab;
}

/** A message the page receives as if posted by the player's window (or by another window, or from another site). */
async function postFromPlayer(page: Page, data: string, { from = YOUTUBE, fromPlayer = true } = {}) {
  await page.evaluate(
    ({ data, from, fromPlayer }) => {
      const frame = document.querySelector<HTMLIFrameElement>('[data-testid="trailer-frame"] iframe');
      if (!frame) throw new Error("No player");
      window.dispatchEvent(new MessageEvent("message", { data, origin: from, source: fromPlayer ? frame.contentWindow : window }));
    },
    { data, from, fromPlayer },
  );
}

/** Lets React render what the last messages changed (updates from outside its own events land a little later). */
const rendered = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

test.describe("Trailers", () => {
  test("Watch trailer plays the film's best trailer in a layer; Escape and Close close it", async ({ page }) => {
    const errors = trackErrors(page);
    const [best] = await trailerKeys(page, EVEN);
    expect(best).toMatch(/^[\w-]{11}$/);
    await page.goto(`/movie/${EVEN}`);
    await openTrailer(page);
    await expect(player(page)).toHaveAttribute("src", embedSrc(best, origin(page)));
    await expectHandshake(page, best);
    // Focus moves into the layer (to Close, before the player), so Escape reaches it.
    await expect(page.getByTestId("trailer-close")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("trailer-layer")).toHaveCount(0);
    // Closing stops the video: the player is gone.
    await expect(anyPlayer(page)).toHaveCount(0);

    // Leaving for YouTube closes the layer too, so the trailer doesn't play on behind the new tab.
    await openTrailer(page);
    await expect(player(page)).toHaveAttribute("src", embedSrc(best, origin(page)));
    const tab = await newTab(page, page.getByTestId("trailer-watch-youtube"));
    await expect(tab).toHaveURL(`https://www.youtube.com/watch?v=${best}`);
    await expect(page.getByTestId("trailer-layer")).toHaveCount(0);
    await expect(anyPlayer(page)).toHaveCount(0);
    await tab.close();

    await openTrailer(page);
    await expect(player(page)).toHaveAttribute("src", embedSrc(best, origin(page)));
    await page.getByTestId("trailer-close").click();
    await expect(page.getByTestId("trailer-layer")).toHaveCount(0);
    await expect(anyPlayer(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("Fullscreen fills the screen with the player", async ({ page }) => {
    await page.goto(`/movie/${EVEN}`);
    await openTrailer(page);
    await expect(player(page)).toBeVisible();
    await page.getByTestId("trailer-fullscreen").click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid"))).toBe("trailer-frame");
  });

  test("a film TMDB lists no videos for plays the YouTube search's trailer", async ({ page }) => {
    const [best] = await trailerKeys(page, ODD);
    // The mock search's trailer (its reaction video is left out).
    expect(best).toMatch(/^y[\w-]{10}$/);
    await page.goto(`/movie/${ODD}`);
    await openTrailer(page);
    await expect(player(page)).toHaveAttribute("src", embedSrc(best, origin(page)));
  });

  test("a trailer that can't play moves to the next; when none is left, the layer offers YouTube", async ({ page }) => {
    const errors = trackErrors(page);
    const keys = await trailerKeys(page, EVEN);
    expect(keys.length).toBeGreaterThanOrEqual(2);
    await page.goto(`/movie/${EVEN}`);
    await openTrailer(page);
    await expect(player(page)).toHaveAttribute("src", embedSrc(keys[0], origin(page)));

    // Not from that player, from another site, or not an error that means "can't play here": nothing changes.
    await postFromPlayer(page, CANT_EMBED, { fromPlayer: false });
    await postFromPlayer(page, CANT_EMBED, { from: "https://example.com" });
    await postFromPlayer(page, JSON.stringify({ event: "onError", info: 1 }));
    await postFromPlayer(page, JSON.stringify({ event: "onStateChange", info: 1 }));
    await rendered(page);
    await expect(player(page)).toHaveAttribute("src", embedSrc(keys[0], origin(page)));

    // 150, then 101, ...: both mean the owner doesn't allow embedding.
    for (const [i, key] of keys.entries()) {
      await expect(player(page)).toHaveAttribute("src", embedSrc(key, origin(page)));
      await postFromPlayer(page, i % 2 ? JSON.stringify({ event: "onError", info: 101 }) : CANT_EMBED);
    }
    const failed = page.getByTestId("trailer-failed");
    await expect(failed).toContainText("This trailer can't play in eyelevel");
    await expect(anyPlayer(page)).toHaveCount(0);
    // The best one, outside eyelevel; the layer closes as it opens.
    const tab = await newTab(page, failed.getByTestId("trailer-watch-youtube"));
    await expect(tab).toHaveURL(`https://www.youtube.com/watch?v=${keys[0]}`);
    await expect(page.getByTestId("trailer-layer")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("when the trailers can't be fetched, the layer says so and Retry plays", async ({ page }) => {
    const [best] = await trailerKeys(page, EVEN);
    const trailers = `**/api/movie/${EVEN}/trailers`;
    await page.route(trailers, (route) =>
      route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "internal_error", message: "Something went wrong on our side." } }) }),
    );
    await page.goto(`/movie/${EVEN}`);
    await openTrailer(page);
    await expect(page.getByTestId("trailer-error")).toBeVisible();

    // No connection either.
    await page.unroute(trailers);
    await page.route(trailers, (route) => route.abort("internetdisconnected"));
    await page.getByTestId("trailer-retry").click();
    await expect(page.getByTestId("trailer-error")).toBeVisible();
    await expect(page.getByTestId("trailer-retry")).toBeEnabled();

    await page.unroute(trailers);
    await page.getByTestId("trailer-retry").click();
    await expect(player(page)).toHaveAttribute("src", embedSrc(best, origin(page)));
    await expect(page.getByTestId("trailer-error")).toHaveCount(0);
  });

  test("with no trailer found, the layer offers a YouTube search, and Vimeo when the film lists a Vimeo trailer", async ({ page }) => {
    await page.route(`**/api/movie/${ODD}/trailers`, (route) => route.fulfill({ json: { trailers: [] } }));
    await page.goto(`/movie/${ODD}`);
    await openTrailer(page);
    const empty = page.getByTestId("trailer-empty");
    await expect(empty).toContainText("No trailer found");
    await expect(empty.getByTestId("trailer-search-youtube")).toHaveAttribute("href", "https://www.youtube.com/results?search_query=The%20Matrix%201999%20trailer");
    await expect(page.getByTestId("trailer-watch-vimeo")).toHaveCount(0);
    await page.getByTestId("trailer-close").click();

    // TMDB's details list a Vimeo trailer.
    await page.route(`**/api/movie/${ODD}`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), trailer: { key: "76979871", site: "Vimeo", name: "Trailer" } } });
    });
    await page.reload();
    await openTrailer(page);
    await expect(page.getByTestId("trailer-empty").getByTestId("trailer-watch-vimeo")).toHaveAttribute("href", "https://vimeo.com/76979871");
  });

  test("the app's player page embeds a valid key, passes the player's events on, and embeds nothing else", async ({ context }) => {
    // A plain page: the player page isn't the app, so there's no hydration to wait for.
    const page = await context.newPage();
    await page.addInitScript(() => {
      const app = window as unknown as { relayed: string[]; ReactNativeWebView: { postMessage: (message: string) => void } };
      app.relayed = [];
      app.ReactNativeWebView = { postMessage: (message) => app.relayed.push(message) };
    });
    const response = await page.goto("/trailer-embed.html?v=abcdefghijk");
    expect(response?.status()).toBe(200);
    const frame = page.locator("iframe");
    await expect(frame).toHaveAttribute("src", embedSrc("abcdefghijk", origin(page)));
    await expectHandshake(page, "abcdefghijk");

    // The app reads {kind, code}; only the player's own messages count, and only the ones it reads (the player posts
    // no onStateChange after only the handshake, so an ended video isn't one of them).
    await page.evaluate((data) => {
      const source = document.querySelector("iframe")!.contentWindow;
      window.dispatchEvent(new MessageEvent("message", { data, origin: "https://example.com", source }));
      window.dispatchEvent(new MessageEvent("message", { data, origin: "https://www.youtube-nocookie.com", source: window }));
      window.dispatchEvent(new MessageEvent("message", { data, origin: "https://www.youtube-nocookie.com", source }));
      window.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ event: "onStateChange", info: 0 }), origin: "https://www.youtube-nocookie.com", source }));
    }, CANT_EMBED);
    expect(await page.evaluate(() => (window as unknown as { relayed: string[] }).relayed)).toEqual(['{"kind":"error","code":150}']);

    await page.goto(`/trailer-embed.html?v=${encodeURIComponent("<script>")}`);
    await expect(frame).toHaveCount(0);
  });

  test("the app's player page stops asking a player that never answers after 10 s", async ({ context }) => {
    const page = await context.newPage();
    // Instead of the usual stand-in: one that never answers.
    await page.route(`${YOUTUBE}/**`, (route) => route.fulfill({ contentType: "text/html", body: standInPlayer(Infinity) }));
    await page.clock.install();
    await page.goto("/trailer-embed.html?v=abcdefghijk");
    await page.clock.runFor(30_000);
    // Every 250 ms for 10 s.
    await expect.poll(async () => (await heardByPlayer(page, "abcdefghijk")).length).toBe(40);
    await page.waitForTimeout(500);
    expect(await heardByPlayer(page, "abcdefghijk")).toHaveLength(40);
  });
});
