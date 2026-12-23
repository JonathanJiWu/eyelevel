/**
 * Helpers for Swipe together tests: starting and joining rounds, swiping, and
 * reading the round's QR code the way a phone's camera would.
 */
import { type Browser, type Locator, type Page } from "@playwright/test";
import { expect, patchPage, phoneOptions, visible } from "./helpers";

/** The round on screen (rounds you moved on from stay mounted, hidden, behind it). */
export const onScreen = (page: Page, testId: string) => visible(page.getByTestId(testId));

/** A phone-sized browser, as someone joining from a link or a QR code would use (an iPhone 13 unless another device is named). */
export async function newPhonePage(browser: Browser, device = "iPhone 13") {
  const context = await browser.newContext(phoneOptions(browser, device));
  return { context, page: patchPage(await context.newPage()) };
}

/** Starts a round from Discover as a guest called `name`; returns its code. */
export async function startRound(page: Page, name: string) {
  await page.goto("/");
  await page.getByTestId("swipe-hero-start").click();
  await expect(page).toHaveURL(/\/swipe$/);
  await page.getByTestId("swipe-name").fill(name);
  await page.getByTestId("swipe-start-round").click();
  await expect(page.getByTestId("swipe-card")).toBeVisible();
  // The address follows just after the screen does (sooner in some browsers than others).
  await expect(page).toHaveURL(/\/swipe\/[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}(\?|$)/);
  return new URL(page.url()).pathname.split("/").pop()!;
}

/** Opens a round's link and joins as a guest called `name`. */
export async function joinAsGuest(page: Page, code: string, name: string) {
  await page.goto(`/swipe/${code}`);
  await page.getByTestId("round-join-name").fill(name);
  await page.getByTestId("round-join-button").click();
  await expect(page.getByTestId("swipe-card")).toBeVisible();
}

/**
 * Swipes the rest of the round (from card `from`) with the buttons: likes the
 * cards at the positions (1 to 10) in `likes`, passes the others. Returns the
 * titles in the order shown.
 */
export async function swipeAll(page: Page, likes: number[], from = 1) {
  const titles: string[] = [];
  const progress = onScreen(page, "swipe-progress");
  for (let i = from; i <= 10; i++) {
    await expect(progress).toHaveText(`${i} of 10`);
    titles.push(await onScreen(page, "swipe-card").getByTestId("swipe-card-title").innerText());
    await onScreen(page, likes.includes(i) ? "swipe-like" : "swipe-pass").click();
  }
  await expect(onScreen(page, "round-results")).toBeVisible();
  return titles;
}

/**
 * Drags the top card sideways by `dx` (then by `back`, if given) and lets go.
 * With `stillMs`, the finger rests that long (past the swipe code's 80 ms) before
 * letting go, so every move has been delivered and the release speed is 0.
 */
export async function drag(page: Page, card: Locator, dx: number, back = 0, { stillMs = 0 }: { stillMs?: number } = {}) {
  const box = (await card.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + 4, { steps: 8 });
  if (back) await page.mouse.move(x + dx + back, y + 4, { steps: 6 });
  if (stillMs) await page.waitForTimeout(stillMs);
  await page.mouse.up();
}

export const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** What a phone's camera reads from a QR code on screen: decoded with jsQR, in a blank page. */
export async function readQrCode(browser: Browser, png: Buffer): Promise<string | null> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.setContent("<!doctype html><title>QR</title>");
  await page.addScriptTag({ path: require.resolve("jsqr/dist/jsQR.js") });
  const text = await page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context2d = canvas.getContext("2d")!;
    context2d.drawImage(image, 0, 0);
    const { data, width, height } = context2d.getImageData(0, 0, image.width, image.height);
    const jsQR = (window as unknown as { jsQR: (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null }).jsQR;
    return jsQR(data, width, height)?.data ?? null;
  }, `data:image/png;base64,${png.toString("base64")}`);
  await context.close();
  return text;
}
