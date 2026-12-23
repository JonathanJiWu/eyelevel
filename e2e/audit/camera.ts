/**
 * The audit's camera, shared by the screen capture (screens.audit.ts) and the
 * frozen guard (frozen.audit.ts): the three sizes, waiting for a screen to be
 * ready, making the page as tall as the screen's scrolling content, and
 * shooting part of a page taller than the window.
 */
import { devices, type Browser, type Page } from "@playwright/test";
import { expect, phoneOptions, visible } from "../helpers";

// ---------------------------------------------------------------------------
// Viewports
// ---------------------------------------------------------------------------

export interface Viewport {
  name: string;
  options: (browser: Browser) => Parameters<Browser["newContext"]>[0];
}

const { defaultBrowserType: _desktopBrowser, ...DESKTOP } = devices["Desktop Chrome"];

export const VIEWPORTS: Viewport[] = [
  // The presets set each phone's own pixel density.
  { name: "pixel-7", options: (browser) => phoneOptions(browser, "Pixel 7") },
  { name: "iphone-se", options: (browser) => phoneOptions(browser, "iPhone SE") },
  { name: "desktop", options: () => ({ ...DESKTOP, viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 }) },
];

// ---------------------------------------------------------------------------
// Making the page tall
// ---------------------------------------------------------------------------

/**
 * One round of making the page tall enough to show the screen's main
 * scrolling area (the biggest visible one outside a dialog) without
 * scrolling. Runs in the page. Returns how many pixels the page grew.
 */
export function growOnce({ mode, cap }: { mode: "grow" | "overflow"; cap: number }): number {
  type Audit = { undo: (() => void)[]; fixed: HTMLElement[]; last?: { el: HTMLElement; height: number }; cut?: boolean };
  const w = window as unknown as { __audit?: Audit };
  const audit = (w.__audit ??= { undo: [], fixed: [] });
  const set = (el: HTMLElement, prop: string, value: string) => {
    const before = el.style.getPropertyValue(prop);
    const priority = el.style.getPropertyPriority(prop);
    audit.undo.push(() => (before ? el.style.setProperty(prop, before, priority) : el.style.removeProperty(prop)));
    el.style.setProperty(prop, value, "important");
  };
  // Keeps its height and lets its content run on below it.
  const fix = (el: HTMLElement) => {
    audit.fixed.push(el);
    set(el, "height", `${el.clientHeight}px`);
    set(el, "flex", "none");
    set(el, "overflow", "visible");
    for (let parent = el.parentElement; parent && parent !== document.documentElement; parent = parent.parentElement) set(parent, "overflow", "visible");
  };
  // Screens left behind stay in the page: hidden, or moved out of the window.
  const onScreen = (el: HTMLElement) => {
    const box = el.getBoundingClientRect();
    return el.checkVisibility({ visibilityProperty: true }) && box.right > 0 && box.left < innerWidth && box.bottom > 0 && box.top < innerHeight;
  };
  const scrolls = (el: HTMLElement) => {
    if (el.clientHeight === 0 || el.scrollHeight - el.clientHeight < 2) return false;
    const { overflowY } = getComputedStyle(el);
    return (overflowY === "auto" || overflowY === "scroll") && onScreen(el) && !el.closest('[role="dialog"]');
  };
  const scrollers = Array.from(document.body.querySelectorAll<HTMLElement>("*")).filter(scrolls);
  if (!scrollers.length) return 0;
  const main = scrollers.reduce((a, b) => (b.clientWidth * b.clientHeight > a.clientWidth * a.clientHeight ? b : a));
  // It didn't grow with the page last time (something gives it a fixed height): the room is there, let its content use it.
  if (audit.last?.el === main && main.clientHeight <= audit.last.height + 1) {
    if (!audit.fixed.includes(main)) fix(main);
    return 0;
  }
  const html = document.documentElement;
  const height = html.getBoundingClientRect().height;
  const wanted = Math.ceil(height + main.scrollHeight - main.clientHeight);
  const target = Math.min(cap, wanted);
  if (wanted > cap) audit.cut = true;
  if (target - height < 1) return 0;
  if (mode === "overflow" && !audit.fixed.includes(main)) fix(main);
  if (!document.getElementById("audit-grain")) {
    // The film grain over everything (body::after, app/+html.tsx) is fixed to the window: over the whole page instead, without a seam.
    const grain = document.createElement("style");
    grain.id = "audit-grain";
    grain.textContent = "body { position: relative !important; } body::after { position: absolute !important; }";
    document.head.appendChild(grain);
    audit.undo.push(() => grain.remove());
  }
  audit.last = { el: main, height: main.clientHeight };
  for (const el of [html, document.body, document.getElementById("root")]) if (el) set(el, "height", `${target}px`);
  set(html, "overflow", "visible");
  set(document.body, "overflow", "visible");
  return target - height;
}

/** Puts the page back as it was before growOnce. */
export function undoGrow() {
  const w = window as unknown as { __audit?: { undo: (() => void)[] } };
  for (const undo of (w.__audit?.undo ?? []).reverse()) undo();
  delete w.__audit;
}

/**
 * Makes the page as tall as the screen's main scrolling content, a round of
 * growOnce at a time, up to `cap` CSS pixels ("overflow": the scrolling area
 * keeps its height and its content runs on below it).
 */
export async function growPage(page: Page, mode: "grow" | "overflow", cap: number): Promise<void> {
  for (let round = 0; round < 6; round++) {
    if ((await page.evaluate(growOnce, { mode, cap })) < 1) break;
    await page.waitForTimeout(500);
  }
}

// ---------------------------------------------------------------------------
// Waiting
// ---------------------------------------------------------------------------

/** Waits for fonts and images, and briefly for spinners, so the shot shows the screen, not its loading. */
export async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const pending = Array.from(document.images).filter((img) => !img.complete);
    await Promise.race([
      Promise.all(
        pending.map(
          (img) =>
            new Promise((done) => {
              img.addEventListener("load", done, { once: true });
              img.addEventListener("error", done, { once: true });
            }),
        ),
      ),
      new Promise((done) => setTimeout(done, 5000)),
    ]);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  await expect
    .poll(() => page.locator('[role="progressbar"]').filter({ visible: true }).count(), { timeout: 5000 })
    .toBe(0)
    .catch(() => undefined);
  await page.waitForTimeout(300);
}

/** The visible element with this test id (screens left behind stay in the page, hidden). */
export const shown = (page: Page, testId: string) => visible(page.getByTestId(testId)).first();

// ---------------------------------------------------------------------------
// Shooting part of a page
// ---------------------------------------------------------------------------

/** A part of the page, in CSS pixels from the page's top left (not the window's). */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The smallest whole number of CSS pixels that is also a whole number of the
 * device's pixels: 1 at 2×, 8 at a Pixel 7's 2.625×. Chromium lays a page out
 * on a grid of 1/64 of a CSS pixel and scrolls the window by whole CSS
 * pixels, so only at a multiple of this does something start on a whole
 * device pixel.
 */
export function wholePixels(dpr: number): number {
  for (let css = 1; css <= 64; css++) if (Math.abs(css * dpr - Math.round(css * dpr)) < 1e-9) return css;
  throw new Error(`No whole number of CSS pixels up to 64 is a whole number of device pixels at ${dpr}x.`);
}

/**
 * A PNG of exactly `box` of the page (grown by growPage), in the device's own
 * pixels: its edges are at floor(x·dpr), floor(y·dpr), ceil((x+width)·dpr)
 * and ceil((y+height)·dpr), within the window's width. As saveTall does, the
 * window scrolls down the page a screenful at a time, each shot is of the
 * window (Playwright's fullPage shot resizes the window, and an emulated phone
 * then draws what a computer gets), and the pieces are put together on
 * `stitcher`, a blank page. The window stops only on whole device pixels
 * (wholePixels), so the pieces meet exactly.
 */
export async function shootBox(page: Page, stitcher: Page, box: Box): Promise<Buffer> {
  const { dpr, pageHeight, windowHeight, startY } = await page.evaluate(() => ({
    dpr: devicePixelRatio,
    pageHeight: document.documentElement.getBoundingClientRect().height,
    windowHeight: innerHeight,
    startY: scrollY,
  }));
  // On the layout's grid (1/64 of a CSS pixel) first, so a float's last digit doesn't move an edge by a pixel.
  const device = (css: number) => (Math.round(css * 64) / 64) * dpr;
  const left = Math.max(0, Math.floor(device(box.x)));
  const top = Math.floor(device(box.y));
  let right = Math.ceil(device(box.x + box.width));
  const bottom = Math.ceil(device(box.y + box.height));
  // Where the window may stop: every `unit` CSS pixels (a whole number of device pixels), down to the end of the page.
  const unit = wholePixels(dpr);
  const lastStop = Math.max(0, Math.floor((pageHeight - windowHeight) / unit));
  /** Rows `from` to `to` of the box come from a shot of the window scrolled `at` device pixels down the page. */
  const pieces: { from: number; to: number; at: number; png: string }[] = [];
  try {
    for (let from = top; from < bottom; ) {
      const y = Math.min(Math.floor(from / (unit * dpr)), lastStop) * unit;
      await page.evaluate((y) => window.scrollTo(0, y), y);
      await page.waitForTimeout(100);
      const scrolled = await page.evaluate(() => scrollY);
      const at = Math.round(y * dpr);
      const png = await page.screenshot({ animations: "disabled", caret: "hide", timeout: 60_000 });
      // The shot's own size, from its PNG header: the window in device pixels.
      const shotWidth = png.readUInt32BE(16);
      const shotHeight = png.readUInt32BE(20);
      const to = Math.min(bottom, at + shotHeight);
      if (scrolled !== y || to <= from) {
        throw new Error(`shootBox: the window went to ${scrolled} CSS px for ${y}, which doesn't show row ${from} of rows ${top} to ${bottom} (page ${pageHeight} CSS px).`);
      }
      right = Math.min(right, shotWidth);
      pieces.push({ from, to, at, png: png.toString("base64") });
      from = to;
    }
  } finally {
    await page.evaluate((y) => window.scrollTo(0, y), startY).catch(() => undefined);
  }
  const data = await stitcher.evaluate(
    async ({ pieces, left, top, width, height }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d")!;
      for (const piece of pieces) {
        const image = new Image();
        image.src = `data:image/png;base64,${piece.png}`;
        await image.decode();
        const rows = piece.to - piece.from;
        context.drawImage(image, left, piece.from - piece.at, width, rows, 0, piece.from - top, width, rows);
      }
      return canvas.toDataURL("image/png").split(",")[1];
    },
    { pieces, left, top, width: right - left, height: bottom - top },
  );
  return Buffer.from(data, "base64");
}
