/**
 * The UI audit's screenshots: every screen of the app, signed out and signed
 * in, with realistic data (lists with films, a friend, a feed, a sent list and
 * its collection, a diary with likes and comments, Swipe together rounds, an
 * editor with reports), on a phone (Pixel 7), a small phone (iPhone SE) and a
 * computer (1280×860). Run it again after a redesign for before-and-after
 * shots at the same sizes: the file names stay the same.
 *
 *   E2E_AUDIT=1 SKIP_BUILD=1 node scripts/run-e2e.js --project=audit --trace off
 *
 * AUDIT_OUT        where the shots go, one folder per viewport (test-results/audit)
 * AUDIT_VIEWPORTS  some of pixel-7, iphone-se, desktop, comma-separated (all three)
 * AUDIT_SCHEME     dark or light (dark, the app's own look)
 * AUDIT_STRICT     1: the layout checks fail the test too
 *
 * Shots are full-page: the app scrolls inside its screens, not the page, so
 * the page is made as tall as the screen's scrolling content (growOnce), then
 * shot a window at a time and put together (saveTall). Sheets and dialogs are
 * shot as they appear, then once per screenful as their content scrolls
 * (name-2.png, name-3.png…). manifest.json lists the shots, the pages cut at
 * the height limit, and any shot that couldn't be taken: those fail the test
 * at the end, once the others are kept.
 *
 * Each shot is checked as it's shown (findLayoutProblems): anything running
 * past the right edge, and anything you press under 44×44. manifest.json's
 * `layout` lists what each shot found (an empty list when nothing); with
 * AUDIT_STRICT=1 any of it fails the test. Its `mains` lists the Main buttons
 * each shot shows (findMains), for checking one Main per screen.
 */
import fs from "node:fs";
import path from "node:path";
import { type Browser, type BrowserContext, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import {
  addToLists,
  confirmOnPanel,
  expect,
  lookupAccount,
  makeEditor,
  newPage,
  openUserMenu,
  patchPage,
  register,
  signIn,
  test,
  toast,
  uniqueUser,
  visible,
  waitForSetup,
  type TestUser,
} from "../helpers";
import { onScreen, swipeAll } from "../swipe-helpers";
import { growPage, settle, shown, undoGrow, VIEWPORTS, type Box, type Viewport } from "./camera";
import { frozenParts, unionBox, type FrozenRegion } from "./frozen";

const OUT = path.resolve(process.env.AUDIT_OUT ?? "test-results/audit");
const SCHEME = process.env.AUDIT_SCHEME === "light" ? "light" : "dark";
const STRICT = process.env.AUDIT_STRICT === "1";

const INCEPTION = 27205;
const INTERSTELLAR = 157336;
const MATRIX = 603;
const DARK_KNIGHT = 155;
const PARASITE = 496243;
const AMELIE = 194;
const SPIRITED_AWAY = 129;
const YOUR_NAME = 372058;
const PULP_FICTION = 680;
const MOOD_FOR_LOVE = 843;
const GOODFELLAS = 769;
const NETFLIX = 8;
const CRITERION = 258;
const WW2 = "world-war-ii-in-cinema";

// ---------------------------------------------------------------------------
// Viewports (camera.ts)
// ---------------------------------------------------------------------------

function chosenViewports(): Viewport[] {
  const wanted = String(process.env.AUDIT_VIEWPORTS ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  return wanted.length ? VIEWPORTS.filter((v) => wanted.includes(v.name)) : VIEWPORTS;
}

// ---------------------------------------------------------------------------
// Taking a shot
// ---------------------------------------------------------------------------

type Mode =
  /** The page grows to the height of the screen's scrolling content. */
  | "grow"
  /** Like grow, but the scrolling area keeps its height and its content runs on below it (Discover's cards, which are sized by it). */
  | "overflow"
  /** What's on screen, as it is. */
  | "viewport"
  /** What's on screen, then once more per screenful of the open sheet or dialog. */
  | "dialog";

interface ShotOptions {
  mode?: Mode;
  /** The tallest shot, in CSS pixels (the device's own limit applies too). */
  maxHeight?: number;
  /** Keep toasts in the shot (hidden otherwise, so one step's message doesn't land on the next screen). */
  toasts?: boolean;
}

/**
 * Scrolls the open sheet or dialog (the last one) by a screenful, keeping a
 * little of what was shown. Runs in the page. False when it's at its end.
 */
function scrollDialog(): boolean {
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter((d) => d.checkVisibility({ visibilityProperty: true }));
  const dialog = dialogs[dialogs.length - 1];
  if (!dialog) return false;
  const near: HTMLElement[] = Array.from(dialog.querySelectorAll<HTMLElement>("*"));
  for (let parent = dialog.parentElement; parent && parent !== document.body; parent = parent.parentElement) near.push(parent);
  const scrollers = near.filter((el) => {
    const { overflowY } = getComputedStyle(el);
    return (overflowY === "auto" || overflowY === "scroll") && el.scrollHeight - el.clientHeight > 1 && el.checkVisibility({ visibilityProperty: true });
  });
  const el = scrollers.sort((a, b) => b.clientHeight - a.clientHeight)[0];
  if (!el || el.scrollTop + el.clientHeight >= el.scrollHeight - 1) return false;
  el.scrollTop = Math.min(el.scrollTop + el.clientHeight - 48, el.scrollHeight - el.clientHeight);
  return true;
}

/** Closes a sheet with the close button in its header. */
async function closeSheet(page: Page, testId: string) {
  const sheet = shown(page, testId);
  await sheet.getByRole("button", { name: "Close" }).first().click();
  await expect(page.getByTestId(testId)).toHaveCount(0);
}

// ---------------------------------------------------------------------------
// The layout checks
// ---------------------------------------------------------------------------

/**
 * What's wrong with the screen's layout, as it's shown (before the page is
 * grown for the shot). Runs in the page. Two checks:
 *
 * - overflow: the page scrolls sideways (its scrollWidth is over innerWidth +
 *   1), or a visible element runs past the window's right edge and isn't in a
 *   sideways scroller. Only the outermost of a run is named. A part cut off
 *   by something that ends inside the window (a fan of posters, text cut with
 *   an ellipsis) isn't past the edge, and neither is a screen left behind,
 *   moved out of the window;
 * - target: something you press is under 44×44 (a, button, input and the
 *   roles that act like a button, link, tab, checkbox, radio, switch or menu
 *   item), with the web's drawn box as the target (it ignores hitSlop).
 *   Left out: inline text links (an `a` drawn inline in a sentence), what's
 *   in `skip` (the frozen regions' boxes, in CSS pixels from the page's top
 *   left), and the lens pills and the view switch wherever they are (frozen
 *   files, whose 36 and 34 px targets are the owner's remaining issues).
 *   With a sheet or dialog open, only what's in it, and the frozen boxes
 *   don't apply: a frozen region is page content, so one covered by the
 *   sheet (Discover's cards under the confirm-email panel) leaves out nothing.
 */
function findLayoutProblems({ skip }: { skip: { x: number; y: number; width: number; height: number }[] }): string[] {
  const problems: string[] = [];
  const width = innerWidth;
  const round = (n: number) => Math.round(n);
  const describe = (el: Element) => {
    const box = el.getBoundingClientRect();
    const own = el.getAttribute("data-testid");
    const within = el.parentElement?.closest("[data-testid]")?.getAttribute("data-testid");
    const role = el.getAttribute("role");
    const name = (el.getAttribute("aria-label") ?? (el as HTMLElement).innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 48);
    const at = `${round(box.width)}×${round(box.height)} at ${round(box.left + scrollX)},${round(box.top + scrollY)}`;
    return `${el.tagName.toLowerCase()}${role ? `[role=${role}]` : ""}${own ? ` #${own}` : ""}${within ? ` in #${within}` : ""}${name ? ` "${name}"` : ""} ${at}`;
  };
  const sideways = (el: Element) => {
    const { overflowX } = getComputedStyle(el);
    return overflowX === "auto" || overflowX === "scroll";
  };
  const scrollerOf = (el: Element) => {
    for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) if (sideways(parent)) return parent;
    return null;
  };
  const shownAt = (el: Element) => el.checkVisibility({ visibilityProperty: true });

  // Overflow.
  const pageWidth = document.documentElement.scrollWidth;
  if (pageWidth > width + 1) problems.push(`overflow: the page is ${pageWidth} px wide in a ${width} px window`);
  const past = new Set<Element>();
  for (const el of Array.from(document.body.querySelectorAll("*"))) {
    const box = el.getBoundingClientRect();
    // Straddling the right edge: wholly past it is a screen moved out of the window (a part of a straddling parent is named by it).
    if (!box.width || !box.height || box.left >= width - 1 || box.right <= width + 1) continue;
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || scrollerOf(el)) continue;
    let right = box.right;
    for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowX === "visible") continue;
      const edge = parent.getBoundingClientRect().right;
      if (edge < width - 1) right = Math.min(right, edge);
    }
    if (right > width + 1) past.add(el);
  }
  for (const el of past) {
    if (el.parentElement && past.has(el.parentElement)) continue;
    problems.push(`overflow: ${describe(el)} runs ${round(el.getBoundingClientRect().right - width)} px past the right edge`);
  }

  // Targets.
  const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"]')).filter(shownAt);
  const root = dialogs[dialogs.length - 1] ?? document.body;
  const frozen = dialogs.length ? [] : skip;
  const inWindow = (box: DOMRect) => box.right > 0 && box.left < width;
  // Scrolled sideways out of view in a scroller, it can be reached; on a screen moved out of the window, it can't.
  const reachable = (el: Element) => {
    if (inWindow(el.getBoundingClientRect())) return true;
    for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      if (sideways(parent) && parent.scrollWidth > parent.clientWidth + 1) return inWindow(parent.getBoundingClientRect());
    }
    return false;
  };
  const skipped = (box: DOMRect) =>
    frozen.some((b) => box.left + scrollX >= b.x - 1 && box.right + scrollX <= b.x + b.width + 1 && box.top + scrollY >= b.y - 1 && box.bottom + scrollY <= b.y + b.height + 1);
  const pressable = 'a, button, input, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]';
  for (const el of Array.from(root.querySelectorAll(pressable))) {
    if (!shownAt(el) || (el instanceof HTMLInputElement && el.type === "hidden")) continue;
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height || (box.width >= 43.5 && box.height >= 43.5)) continue;
    if (el.tagName === "A" && getComputedStyle(el).display === "inline") continue;
    if (el.closest('[data-testid="lens-row"], [data-testid="discover-view"]') || skipped(box) || !reachable(el)) continue;
    problems.push(`target: ${describe(el)}`);
  }
  return problems;
}

/**
 * The Main buttons on the screen, for the second audit's "one Main per
 * screen": what's filled with primary (or, in a confirmation, the darker
 * danger), by name. Left out: the top bar (chrome: its Sign in doesn't
 * count), what's in `skip` (the frozen regions, when no sheet or dialog is
 * open), and with a sheet or dialog open, what's under it. Runs in the page.
 */
function findMains({ skip }: { skip: { x: number; y: number; width: number; height: number }[] }): string[] {
  // primary and dangerStrong, dark and light (src/theme/colors.ts).
  const fills = new Set(["rgb(227, 165, 60)", "rgb(168, 67, 31)", "rgb(180, 68, 47)", "rgb(179, 38, 30)"]);
  const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"]')).filter((d) => d.checkVisibility({ visibilityProperty: true }));
  const root = dialogs[dialogs.length - 1] ?? document.body;
  const frozen = dialogs.length ? [] : skip;
  const inSkip = (box: DOMRect) => frozen.some((b) => box.left + scrollX >= b.x - 1 && box.right + scrollX <= b.x + b.width + 1 && box.top + scrollY >= b.y - 1 && box.bottom + scrollY <= b.y + b.height + 1);
  return Array.from(root.querySelectorAll('a, button, [role="button"], [role="link"]'))
    .filter((el) => {
      const box = el.getBoundingClientRect();
      return (
        box.width > 0 &&
        el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
        box.right > 0 &&
        box.left < innerWidth &&
        fills.has(getComputedStyle(el).backgroundColor) &&
        !el.closest('[role="banner"], [data-testid="header-sign-in"]') &&
        !inSkip(box)
      );
    })
    .map((el) => (el.getAttribute("aria-label") ?? (el as HTMLElement).innerText ?? "").replace(/\s+/g, " ").trim() || (el.getAttribute("data-testid") ?? el.tagName));
}

/**
 * The frozen regions on the page, as boxes: what the target check leaves out.
 * With the pick page's deck, its Finish too: the row over the cards keeps its
 * 34 px look so the deck doesn't move (ruling D7), one of the owner's
 * remaining issues.
 */
async function frozenBoxes(page: Page): Promise<Box[]> {
  const boxes: Box[] = [];
  for (const region of ["discover", "round", "pick"] as FrozenRegion[]) {
    const box = await unionBox(frozenParts(page, region).parts).catch(() => null);
    if (box) boxes.push(box);
    if (box && region === "pick") boxes.push(await unionBox([shown(page, "pick-finish")]).catch(() => box));
  }
  return boxes;
}

/** The layout checks on the screen as it's shown (findLayoutProblems), and its Main buttons (findMains). A check that can't run says so, as a problem. */
async function layoutProblems(page: Page): Promise<{ problems: string[]; mains: string[] }> {
  try {
    const skip = await frozenBoxes(page);
    return { problems: await page.evaluate(findLayoutProblems, { skip }), mains: await page.evaluate(findMains, { skip }) };
  } catch (error) {
    return { problems: [`the layout checks didn't run: ${String(error instanceof Error ? error.message : error).split("\n")[0]}`], mains: [] };
  }
}

class Camera {
  readonly shots: string[] = [];
  readonly missed: { name: string; error: string }[] = [];
  /** Shots of pages taller than the limit, cut at it. */
  readonly cut: string[] = [];
  /** What the layout checks found on each shot (findLayoutProblems): an empty list when nothing. */
  readonly layout: Record<string, string[]> = {};
  /** The Main buttons on each shot (findMains), for the second audit. */
  readonly mains: Record<string, string[]> = {};

  constructor(
    private readonly dir: string,
    /** The tallest page the device can be shot at, in CSS pixels. */
    private readonly limit: number,
    /** A blank page (no phone emulation), where a tall shot's pieces are put together. */
    private readonly stitcher: Page,
  ) {
    fs.mkdirSync(dir, { recursive: true });
  }

  /** Gets the screen ready (`prepare`), then shoots it. A failure is noted, and the next shot goes ahead. */
  async take(name: string, page: Page, prepare: () => Promise<void>, options: ShotOptions = {}) {
    try {
      await prepare();
      await this.shoot(page, name, options);
      console.log(`[audit] ${path.basename(this.dir)}/${name}`);
    } catch (error) {
      this.miss(name, error);
    }
  }

  /** Runs a group of shots. If a step between them fails (signing in, say), that's noted, and the next group goes ahead. */
  async group(name: string, run: () => Promise<void>) {
    try {
      await run();
    } catch (error) {
      this.miss(`${name} (the rest of the group)`, error);
    }
  }

  private miss(name: string, error: unknown) {
    // The first lines say what was expected and what was there.
    const message = String(error instanceof Error ? error.message : error)
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 8)
      .join(" | ");
    this.missed.push({ name, error: message });
    console.log(`[audit] MISSED ${path.basename(this.dir)}/${name}: ${message}`);
  }

  private async shoot(page: Page, name: string, { mode = "grow", maxHeight = Infinity, toasts = false }: ShotOptions) {
    const viewport = page.viewportSize()!;
    // Away from anything that reacts to hovering (after a click, the pointer is still on the button).
    await page.mouse.move(viewport.width / 2, 2);
    if (mode === "dialog") await page.waitForTimeout(400);
    await settle(page);
    const hide = toasts ? null : await page.addStyleTag({ content: '[data-testid="toast"] { visibility: hidden !important; }' });
    try {
      const { problems, mains } = await layoutProblems(page);
      this.layout[name] = problems;
      this.mains[name] = mains;
      for (const problem of problems) console.log(`[audit] LAYOUT ${path.basename(this.dir)}/${name}: ${problem}`);
      if (mode === "viewport" || mode === "dialog") {
        await this.save(page, name);
        for (let part = 2; mode === "dialog" && part <= 5; part++) {
          if (!(await page.evaluate(scrollDialog))) break;
          await page.waitForTimeout(300);
          await this.save(page, `${name}-${part}`);
        }
        return;
      }
      await growPage(page, mode, Math.min(maxHeight, this.limit));
      await settle(page);
      await this.saveTall(page, name);
      if (await page.evaluate(() => (window as unknown as { __audit?: { cut?: boolean } }).__audit?.cut === true)) this.cut.push(name);
    } finally {
      await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);
      await page.evaluate(undoGrow).catch(() => undefined);
      await hide?.evaluate((el) => (el as Element).remove()).catch(() => undefined);
    }
  }

  /** What's in the window. */
  private async save(page: Page, name: string) {
    const file = path.join(this.dir, `${name}.png`);
    await page.screenshot({ path: file, animations: "disabled", caret: "hide", timeout: 60_000 });
    this.shots.push(path.relative(OUT, file));
  }

  /**
   * The whole page, grown by growOnce: the window scrolls down it a screenful
   * at a time and the pieces are put together. (Playwright's fullPage shot
   * resizes the window while it shoots, and an emulated phone then reports a
   * mouse, so the app would draw what it draws for a computer.)
   */
  private async saveTall(page: Page, name: string) {
    const { width, height: windowHeight } = page.viewportSize()!;
    const { height, dpr } = await page.evaluate(() => ({ height: Math.ceil(document.documentElement.getBoundingClientRect().height), dpr: devicePixelRatio }));
    if (height <= windowHeight) return this.save(page, name);
    // Steps that are whole device pixels (a Pixel 7 has 2.625 to the point), so the pieces meet exactly.
    let step = windowHeight;
    while (step > windowHeight - 16 && Math.abs(step * dpr - Math.round(step * dpr)) > 1e-6) step--;
    const pieces: { y: number; png: string }[] = [];
    for (let top = 0; ; top += step) {
      const last = top + windowHeight >= height;
      await page.evaluate((y) => window.scrollTo(0, y), last ? height - windowHeight : top);
      await page.waitForTimeout(100);
      const png = await page.screenshot({ animations: "disabled", caret: "hide", timeout: 60_000 });
      // The last piece is lined up with the bottom.
      pieces.push({ y: last ? -1 : top, png: png.toString("base64") });
      if (last) break;
    }
    const data = await this.stitcher.evaluate(
      async ({ pieces, width, height, dpr }) => {
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        const context = canvas.getContext("2d")!;
        for (const piece of pieces) {
          const image = new Image();
          image.src = `data:image/png;base64,${piece.png}`;
          await image.decode();
          context.drawImage(image, 0, piece.y < 0 ? canvas.height - image.height : Math.round(piece.y * dpr));
        }
        return canvas.toDataURL("image/png").split(",")[1];
      },
      { pieces, width, height, dpr },
    );
    const file = path.join(this.dir, `${name}.png`);
    fs.writeFileSync(file, Buffer.from(data, "base64"));
    this.shots.push(path.relative(OUT, file));
  }
}

// ---------------------------------------------------------------------------
// The data: people, lists, a friendship, a feed, a sent list, rounds, reports
// ---------------------------------------------------------------------------

interface Person {
  user: TestUser;
  uid: string;
}
interface Account extends Person {
  context: BrowserContext;
  page: Page;
}

interface Seed {
  alex: Person;
  sam: Person;
  kim: Person;
  lee: Person;
  ola: Person;
  eddie: Person;
  noirId: string;
  collectionId: string;
  samListId: string;
  picnicId: string;
  alexEntry: string;
  samEntry: string;
  pickPath: string;
  roundA: string;
  roundB: string;
}

const ROUND_CODE = /\/swipe\/([ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6})(\?|$)/;

async function account(browser: Browser, prefix: string, displayName: string): Promise<Account> {
  const { context, page } = await newPage(browser);
  const user = { ...uniqueUser(prefix), displayName };
  await register(page, user);
  return { context, page, user, uid: (await lookupAccount(user.email)).localId };
}

const listId = (page: Page) => decodeURIComponent(new URL(page.url()).pathname.split("/").pop()!);

/** Creates a list (with a description, if given) and returns its id. */
async function makeList(page: Page, name: string, visibility: "friends" | "private", description = "") {
  await page.goto("/lists");
  await page.getByTestId("create-list").click();
  await page.getByTestId("list-name-input").fill(name);
  if (description) await page.getByTestId("list-description-input").fill(description);
  await page.getByTestId(`visibility-${visibility}`).click();
  await page.getByTestId("list-editor-submit").click();
  await expect(page.getByTestId("list-title")).toHaveText(name);
  return listId(page);
}

async function setBio(page: Page, bio: string) {
  await page.goto("/profile");
  await page.getByTestId("edit-profile").click();
  await page.getByTestId("profile-bio").fill(bio);
  await page.getByTestId("save-profile").click();
  await expect(toast(page)).toContainText("Profile updated");
}

/** Logs a film from its page and returns the log's path (/log/<uid>/<id>). */
async function logFilm(page: Page, movieId: number, { date, rating, like = false, review = "" }: { date?: string; rating: string; like?: boolean; review?: string }) {
  await page.goto(`/movie/${movieId}`);
  await page.getByTestId("log-film").click();
  const sheet = page.getByTestId("log-sheet");
  await expect(sheet).toBeVisible();
  if (date) await sheet.getByTestId("log-date").fill(date);
  else await sheet.getByTestId("log-today").click();
  await sheet.getByTestId(`log-rate-${rating}`).click();
  if (like) await sheet.getByTestId("log-like").click();
  if (review) await sheet.getByTestId("log-review").fill(review);
  await sheet.getByTestId("log-save").click();
  await expect(toast(page)).toContainText("Logged");
  const link = page.getByTestId("my-film-logs").getByRole("link").first();
  await expect(link).toBeVisible();
  return new URL((await link.getAttribute("href"))!, page.url()).pathname;
}

/** Finds `whom` on Friends and sends them a request. */
async function requestFriend(page: Page, whom: TestUser) {
  await page.goto("/friends?view=people");
  await page.getByTestId("people-search").fill(whom.username);
  const row = page.getByTestId("people-results").getByTestId(`user-row-${whom.username}`);
  await row.getByRole("button", { name: "Add friend" }).click();
  await expect(row.getByRole("button", { name: "Cancel request" })).toBeVisible();
}

async function acceptFriend(page: Page, from: TestUser) {
  await page.goto("/friends?view=people");
  await page.getByTestId("incoming-requests").getByTestId(`user-row-${from.username}`).getByRole("button", { name: "Accept" }).click();
  await expect(page.getByTestId("friends-list")).toContainText(from.displayName);
}

/** On a sent list's page: keeps or skips the films in turn, with the deck's buttons. */
async function decide(page: Page, keeps: boolean[]) {
  const progress = page.getByTestId("pick-progress");
  const title = page.getByTestId("pick-card").getByTestId("pick-card-title");
  for (const [i, keep] of keeps.entries()) {
    await expect(progress).toHaveText(`${i} of 4`);
    const before = (await title.textContent()) ?? "";
    await page.getByTestId(keep ? "pick-like" : "pick-pass").click();
    if (i < 3) await expect(title).not.toHaveText(before);
  }
}

/** Starts a round of Swipe together from /swipe as a member; returns its code. */
async function startRound(page: Page) {
  await page.goto("/swipe");
  await expect(page.getByText(/swipe as /)).toBeVisible();
  await page.getByTestId("swipe-start-round").click();
  await expect(onScreen(page, "swipe-card")).toBeVisible();
  await expect(page).toHaveURL(ROUND_CODE);
  return ROUND_CODE.exec(page.url())![1];
}

const settleWrites = (page: Page) =>
  page.evaluate(() => (window as unknown as { __eyelevel?: { waitForPendingWrites(): Promise<void> } }).__eyelevel?.waitForPendingWrites()).catch(() => undefined);

async function seed(browser: Browser): Promise<Seed> {
  const alex = await account(browser, "alex", "Alex Rivera");
  const sam = await account(browser, "sam", "Sam Okafor");
  const jo = await account(browser, "jo", "Jo Lindqvist");
  const kim = await account(browser, "kim", "Kim Park");
  const lee = await account(browser, "lee", "Lee Morgan");
  const ola = await account(browser, "ola", "Ola Nowak");
  const rex = await account(browser, "rex", "Rex Hale");
  const eddie = await account(browser, "eddie", "Eddie Moreau");
  const everyone = [alex, sam, jo, kim, lee, ola, rex, eddie];

  await setBio(alex.page, "Sci-fi on Fridays, noir on Sundays.");
  await setBio(sam.page, "Will watch anything with subtitles.");

  // Alex streams on Netflix and the Criterion Channel.
  await alex.page.goto("/profile");
  await alex.page.getByTestId("settings-streaming").click();
  const services = alex.page.getByTestId("streaming-settings");
  for (const [term, id] of [["netflix", NETFLIX], ["criterion", CRITERION]] as const) {
    await services.getByTestId("service-search").fill(term);
    await services.getByTestId(`service-${id}`).click();
    await expect(services.getByTestId(`my-service-${id}`)).toBeVisible();
  }
  await alex.page.getByTestId("services-done").click();
  await expect(alex.page.getByTestId("services-sheet")).toBeHidden();

  // Alex's lists: the Watchlist (friends see it), a private list to send, and one for friends.
  const noirId = await makeList(alex.page, "Noir", "private");
  await makeList(alex.page, "Date night", "friends", "Easy picks for a Friday in.");
  const alexFilms: [number, string[]][] = [
    [INCEPTION, ["Noir"]],
    [INTERSTELLAR, ["Watchlist", "Noir"]],
    [MATRIX, ["Noir"]],
    [DARK_KNIGHT, ["Noir"]],
    [PARASITE, ["Watchlist"]],
    [AMELIE, ["Watchlist", "Date night"]],
    [SPIRITED_AWAY, ["Date night"]],
    [YOUR_NAME, ["Date night"]],
  ];
  for (const [id, lists] of alexFilms) await addToLists(alex.page, id, lists);
  const alexEntry = await logFilm(alex.page, INCEPTION, {
    date: "2026-12-12",
    rating: "4.5",
    like: true,
    review: "A heist inside a dream, and it still works on the fourth watch. The hallway fight is the best five minutes of the decade.",
  });
  await logFilm(alex.page, MATRIX, { rating: "4" });

  // Sam's lists, overlapping with Alex's.
  const samListId = await makeList(sam.page, "Favourites", "friends", "The ones I make everyone watch.");
  const samFilms: [number, string[]][] = [
    [INCEPTION, ["Watchlist"]],
    [DARK_KNIGHT, ["Watchlist"]],
    [PARASITE, ["Watchlist"]],
    [AMELIE, ["Watchlist"]],
    [PULP_FICTION, ["Favourites"]],
    [MOOD_FOR_LOVE, ["Favourites"]],
    [GOODFELLAS, ["Favourites"]],
    [YOUR_NAME, ["Favourites"]],
  ];
  for (const [id, lists] of samFilms) await addToLists(sam.page, id, lists);

  // Friends: Alex and Sam; Jo has asked Alex; Alex has asked Kim.
  await requestFriend(alex.page, sam.user);
  await acceptFriend(sam.page, alex.user);
  await requestFriend(jo.page, alex.user);
  await requestFriend(alex.page, kim.user);

  // Sam reviews Inception (for Alex's feed and the film's page), and likes and answers Alex's log.
  const samEntry = await logFilm(sam.page, INCEPTION, {
    date: "2026-12-20",
    rating: "4",
    review: "Saw it again on a big screen. Still the best ending argument in the group chat.",
  });
  await sam.page.goto(alexEntry);
  await sam.page.getByTestId("like-entry").click();
  await expect(sam.page.getByTestId("entry-likes")).toHaveText("Liked by you");
  await sam.page.getByTestId("comment-input").fill("The hallway fight!");
  await sam.page.getByTestId("comment-post").click();
  await expect(sam.page.getByTestId("entry-comments")).toContainText("1 comment");
  await alex.page.goto(alexEntry);
  await alex.page.getByTestId("comment-input").fill("Right?! Rewatching it this weekend.");
  await alex.page.getByTestId("comment-post").click();
  await expect(alex.page.getByTestId("entry-comments")).toContainText("2 comments");

  // Alex sends Noir. Sam goes through it (a collection for both), Lee is part-way, Kim hasn't started.
  await alex.page.goto(`/list/${noirId}`);
  await alex.page.getByTestId("send-list").click();
  await alex.page.getByTestId("send-note").fill("Friday night?");
  await alex.page.getByTestId("send-create").click();
  const link = alex.page.getByTestId("send-link");
  await expect(link).toHaveText(/\/pick\/[A-Z2-9]{10}$/);
  const pickPath = new URL((await link.textContent())!).pathname;
  await alex.page.getByTestId("send-done").click();
  await sam.page.goto(pickPath);
  await sam.page.getByTestId("pick-start").click();
  await decide(sam.page, [true, true, false, false]);
  const collection = `${alex.user.displayName} & ${sam.user.displayName}`;
  await expect(sam.page.getByTestId("pick-done")).toContainText(collection);
  await lee.page.goto(pickPath);
  await lee.page.getByTestId("pick-start").click();
  await decide(lee.page, [true]);
  await expect(lee.page.getByTestId("pick-progress")).toHaveText("1 of 4");
  await alex.page.goto("/lists");
  const card = alex.page.getByTestId("collections-section").getByTestId(`list-card-${collection}`);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.click();
  await expect(alex.page.getByTestId("list-title")).toHaveText(collection);
  const collectionId = listId(alex.page);

  // Swipe together: round A, finished by both with matches; round B, which Alex is part-way through.
  const roundA = await startRound(alex.page);
  await sam.page.goto(`/swipe/${roundA}`);
  await expect(onScreen(sam.page, "swipe-card")).toBeVisible();
  await swipeAll(alex.page, [1, 2, 3, 5]);
  await swipeAll(sam.page, [2, 3, 4, 5]);
  await expect(onScreen(alex.page, "round-matches")).toBeVisible();
  const roundB = await startRound(alex.page);
  const progress = onScreen(alex.page, "swipe-progress");
  await expect(progress).toHaveText("1 of 10");
  await onScreen(alex.page, "swipe-like").click();
  await expect(progress).toHaveText("2 of 10");
  await onScreen(alex.page, "swipe-pass").click();
  await expect(progress).toHaveText("3 of 10");
  await sam.page.goto(`/swipe/${roundB}`);
  await expect(onScreen(sam.page, "swipe-card")).toBeVisible();
  await expect(onScreen(alex.page, "round-people")).toContainText(sam.user.displayName);

  // Safety: Sam reports Rex and Alex's review; Alex blocks Rex.
  await sam.page.goto(`/user/${rex.uid}`);
  await openUserMenu(sam.page);
  await sam.page.getByTestId("user-report").click();
  let sheet = sam.page.getByTestId("report-sheet");
  await sheet.getByTestId("report-reason-other").click();
  await sheet.getByTestId("report-note").fill("Keeps sending me links to a betting site.");
  await sheet.getByTestId("report-send").click();
  await expect(toast(sam.page)).toContainText("Thanks for telling us.");
  await sam.page.goto(alexEntry);
  await sam.page.getByTestId("report-review").click();
  sheet = sam.page.getByTestId("report-sheet");
  await sheet.getByTestId("report-reason-spam").click();
  await sheet.getByTestId("report-send").click();
  await expect(toast(sam.page)).toContainText("Thanks for telling us.");
  await alex.page.goto(`/user/${rex.uid}`);
  await openUserMenu(alex.page);
  await alex.page.getByTestId("user-block").click();
  await alex.page.getByTestId("confirm-dialog-confirm").click();
  await expect(toast(alex.page)).toContainText(`Blocked ${rex.user.displayName}`);

  // Eddie is an editor, with a draft list and a draft programme (nothing published, so Discover stays as it is).
  await makeEditor(eddie.uid);
  await eddie.page.goto("/editor");
  await expect(eddie.page.getByTestId("editor-desk")).toBeVisible();
  await eddie.page.getByTestId(`use-starter-${WW2}`).click();
  await expect(eddie.page).toHaveURL(new RegExp(`/editor/${WW2}$`));
  await expect(eddie.page.getByTestId("editor-status")).toHaveText("Draft");
  await eddie.page.goto("/editor");
  await eddie.page.getByTestId("programme-card").getByTestId("programme-start").click();
  await expect(eddie.page).toHaveURL(/\/editor\/programme$/);
  await expect(eddie.page.getByTestId("programme-status")).toHaveText("Draft");

  // Ola has a list to send, for the Send sheet's shots (each takes a new link).
  const picnicId = await makeList(ola.page, "Picnic", "private");
  for (const id of [SPIRITED_AWAY, AMELIE]) await addToLists(ola.page, id, ["Picnic"]);

  // Everything has reached Alex: Sam's lists, Sam's review in the feed.
  await alex.page.goto("/friends?view=activity");
  await expect(alex.page.getByTestId(`feed-log-${INCEPTION}`)).toBeVisible({ timeout: 30_000 });
  await alex.page.goto(`/user/${sam.uid}`);
  await expect(alex.page.getByTestId("shared-list-Favourites")).toBeVisible({ timeout: 30_000 });

  for (const { page } of everyone) await settleWrites(page);
  await Promise.all(everyone.map(({ context }) => context.close()));
  const person = ({ user, uid }: Account): Person => ({ user, uid });
  return {
    alex: person(alex),
    sam: person(sam),
    kim: person(kim),
    lee: person(lee),
    ola: person(ola),
    eddie: person(eddie),
    noirId,
    collectionId,
    samListId,
    picnicId,
    alexEntry,
    samEntry,
    pickPath,
    roundA,
    roundB,
  };
}

/** A small Letterboxd export, for the import's preview. */
function letterboxdExport() {
  const csv = (...lines: string[]) => strToU8(lines.join("\n") + "\n");
  const zip = zipSync({
    "diary.csv": csv(
      "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date",
      '2024-03-02,Inception,2010,https://boxd.it/e1,4.5,,"cinema, imax",2024-03-01',
      "2024-05-10,The Matrix,1999,https://boxd.it/e2,5,Yes,,2024-05-09",
      "2024-06-01,A Film Nobody Made,1901,https://boxd.it/e3,3,,,2024-06-01",
    ),
    "ratings.csv": csv("Date,Name,Year,Letterboxd URI,Rating", "2024-07-01,Parasite,2019,https://boxd.it/f2,4"),
    "watchlist.csv": csv("Date,Name,Year,Letterboxd URI", "2024-08-01,Interstellar,2014,https://boxd.it/f3", "2024-08-02,Amélie,2001,https://boxd.it/f4"),
  });
  return { name: "letterboxd-nia-2026-12-23-utc.zip", mimeType: "application/zip", buffer: Buffer.from(zip) };
}

// ---------------------------------------------------------------------------
// The screens
// ---------------------------------------------------------------------------

/**
 * YouTube's player, stood in for (no real YouTube in the tests): it answers
 * the trailer layer's first message as the player would, so the layer shows
 * the player rather than an error.
 */
const PLAYER = `<!doctype html><meta charset="utf-8"><title>Player</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#000;color:#777;font:14px system-ui">Trailer (YouTube’s player stands here)</body>
<script>
  addEventListener("message", () => parent.postMessage(JSON.stringify({ event: "initialDelivery", info: {}, id: 1, channel: "widget" }), "*"));
</script>`;

async function captureViewport(browser: Browser, viewport: Viewport, data: Seed) {
  const options = { ...viewport.options(browser), colorScheme: SCHEME } as const;
  const dpr = options.deviceScaleFactor ?? 1;
  const contexts: BrowserContext[] = [];
  const stitching = await browser.newContext();
  contexts.push(stitching);
  const stitcher = await stitching.newPage();
  await stitcher.setContent("<!doctype html><title>Stitching</title>");
  // Pages are cut at 16,000 device pixels: enough for every screen but the longest lists, and files that open.
  const cam = new Camera(path.join(OUT, viewport.name), Math.floor(16_000 / dpr), stitcher);
  const open = async () => {
    const context = await browser.newContext(options);
    contexts.push(context);
    await context.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: PLAYER }));
    await context.route("https://www.youtube.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>YouTube</title>" }));
    return patchPage(await context.newPage());
  };
  const signedIn = async (person: Person) => {
    const page = await open();
    await signIn(page, person.user);
    return page;
  };
  const { alex, sam, kim, lee, ola, eddie } = data;

  try {
    // Signed out
    await cam.group("signed out", async () => {
      const page = await open();
      const vh = page.viewportSize()!.height;
      const signInPrompt = async (url: string) => {
        await page.goto(url);
        await expect(shown(page, "sign-in-prompt")).toBeVisible();
      };
      await cam.take(
        "01-discover-cards",
        page,
        async () => {
          await page.goto("/");
          await expect(shown(page, "explore-card")).toBeVisible();
          await expect(shown(page, "editors-choice-picks")).toBeVisible();
        },
        { mode: "overflow" },
      );
      await cam.take(
        "02-discover-grid",
        page,
        async () => {
          await page.goto("/?view=grid");
          await expect(page.getByTestId("movie-grid").getByTestId(/^movie-card-/).first()).toBeVisible();
          await expect(shown(page, "result-count")).toBeVisible();
        },
        { maxHeight: 3 * vh },
      );
      await cam.take(
        "03-discover-lens",
        page,
        async () => {
          await shown(page, "lens-hidden-gems").click();
          await expect(shown(page, "discover-title")).toHaveText("Hidden gems");
          await expect(shown(page, "result-count")).toBeVisible();
        },
        { maxHeight: 3 * vh },
      );
      await cam.take(
        "04-discover-search-suggestions",
        page,
        async () => {
          await page.goto("/?view=grid");
          await shown(page, "search-input").fill("the");
          await expect(shown(page, "search-suggestions")).toBeVisible();
        },
        { mode: "viewport" },
      );
      await cam.take(
        "05-discover-search-results",
        page,
        async () => {
          await shown(page, "search-input").press("Enter");
          await expect(page.getByTestId("search-suggestions")).toHaveCount(0);
          await expect(shown(page, "discover-title")).toHaveText(/Results for/);
        },
        { maxHeight: 3 * vh },
      );
      await cam.take("06-discover-no-results", page, async () => {
        await shown(page, "search-input").fill("qqzzxxvv");
        await expect(shown(page, "discover-empty")).toBeVisible();
      });
      await cam.take(
        "07-discover-filters",
        page,
        async () => {
          await page.goto("/?view=grid");
          await shown(page, "open-filters").click();
          await expect(shown(page, "filter-sheet")).toBeVisible();
        },
        { mode: "dialog" },
      );
      await cam.take("08-movie", page, async () => {
        await page.goto(`/movie/${INCEPTION}`);
        await expect(shown(page, "movie-title")).toHaveText("Inception");
        await expect(shown(page, "where-to-watch").getByTestId("watch-region")).toBeVisible();
      });
      await cam.take(
        "09-movie-trailer",
        page,
        async () => {
          await visible(page.getByRole("button", { name: "Watch trailer" })).first().click();
          await expect(shown(page, "trailer-layer")).toBeVisible();
          await page.waitForTimeout(1500);
        },
        { mode: "viewport" },
      );
      await cam.take("10-movie-not-found", page, async () => {
        await page.goto("/movie/999999");
        await expect(visible(page.getByText("Movie not found")).first()).toBeVisible();
      });
      await cam.take("11-editors-choice", page, async () => {
        await page.goto("/editors-choice");
        await expect(shown(page, "editors-choice-shelf")).toBeVisible();
      });
      await cam.take("12-editors-choice-list", page, async () => {
        await page.goto(`/editors-choice/${WW2}`);
        await expect(shown(page, "editorial-title")).toHaveText("World War II in Cinema");
      });
      await cam.take("13-together", page, async () => {
        await page.goto("/together");
        await expect(shown(page, "together-pitch")).toBeVisible();
      });
      await cam.take("14-lists", page, () => signInPrompt("/lists"));
      await cam.take("15-friends", page, () => signInPrompt("/friends"));
      await cam.take("16-profile", page, async () => {
        await page.goto("/profile");
        await expect(shown(page, "sign-in-prompt")).toBeVisible();
        await expect(shown(page, "about-card")).toBeVisible();
      });
      await cam.take("17-login", page, async () => {
        await page.goto("/login");
        await expect(shown(page, "login-email")).toBeVisible();
      });
      await cam.take("18-register", page, async () => {
        await page.goto("/register");
        await expect(shown(page, "register-name")).toBeVisible();
      });
      await cam.take("19-register-errors", page, async () => {
        await shown(page, "register-submit").click();
        await expect(visible(page.getByRole("alert")).first()).toBeVisible();
      });
      await cam.take("20-forgot-password", page, async () => {
        await page.goto("/forgot-password");
        await expect(shown(page, "reset-email")).toBeVisible();
      });
      await cam.take("21-forgot-password-sent", page, async () => {
        await shown(page, "reset-email").fill(alex.user.email);
        await shown(page, "reset-submit").click();
        await expect(shown(page, "reset-sent")).toBeVisible();
      });
      await cam.take("22-privacy", page, async () => {
        await page.goto("/privacy");
        await expect(shown(page, "privacy-screen")).toBeVisible();
      });
      await cam.take("23-rules", page, async () => {
        await page.goto("/rules");
        await expect(shown(page, "rules-screen")).toBeVisible();
      });
      await cam.take("24-swipe-start", page, async () => {
        await page.goto("/swipe");
        await expect(shown(page, "swipe-name")).toBeVisible();
      });
      await cam.take("25-round-join", page, async () => {
        await page.goto(`/swipe/${data.roundB}`);
        await expect(shown(page, "round-join")).toBeVisible();
      });
      await cam.take("26-pick-preview", page, async () => {
        await page.goto(data.pickPath);
        await expect(shown(page, "pick-preview")).toBeVisible();
      });
      await cam.take("27-pick-unavailable", page, async () => {
        await page.goto("/pick/ABCDEFGHJK");
        await expect(shown(page, "pick-unavailable")).toBeVisible();
      });
      await cam.take("28-invite", page, async () => {
        await page.goto(`/invite/${alex.uid}`);
        await expect(shown(page, "invite-register")).toBeVisible();
      });
      await cam.take("29-not-found", page, async () => {
        await page.goto("/no-such-page");
        await expect(visible(page.getByText("This page doesn't exist")).first()).toBeVisible();
      });
      await cam.take("30-list-signed-out", page, () => signInPrompt(`/list/${data.noirId}`));
      await cam.take("31-user-signed-out", page, () => signInPrompt(`/user/${sam.uid}`));
      await cam.take("32-shared-signed-out", page, () => signInPrompt(`/shared/${sam.uid}/${data.samListId}`));
      await cam.take("33-diary-signed-out", page, () => signInPrompt(`/diary/${alex.uid}`));
      await cam.take("34-log-signed-out", page, () => signInPrompt(data.alexEntry));
      await cam.take("35-import-signed-out", page, () => signInPrompt("/import"));
      await cam.take("36-editor-signed-out", page, () => signInPrompt("/editor"));
      await cam.take("37-reports-signed-out", page, () => signInPrompt("/reports"));
    });

    // A new account: confirming the address, then the empty states.
    await cam.group("new account", async () => {
      const page = await open();
      const nia = { ...uniqueUser("nia"), displayName: "Nia Brooks" };
      await cam.take(
        "38-confirm-email",
        page,
        async () => {
          await page.goto("/register");
          await page.getByTestId("register-name").fill(nia.displayName);
          await page.getByTestId("register-username").fill(nia.username);
          await page.getByTestId("register-email").fill(nia.email);
          await page.getByTestId("register-password").fill(nia.password);
          await expect(page.getByText(`@${nia.username} is available`)).toBeVisible();
          await page.getByTestId("register-submit").click();
          await expect(page.getByTestId("confirm-email")).toBeVisible();
        },
        { mode: "dialog" },
      );
      await confirmOnPanel(page, nia.email);
      await waitForSetup(nia.username);
      const niaUid = (await lookupAccount(nia.email)).localId;
      await cam.take("39-lists-new", page, async () => {
        await page.goto("/lists");
        await expect(shown(page, "list-card-Watchlist")).toBeVisible();
      });
      await cam.take("40-list-empty", page, async () => {
        await shown(page, "list-card-Watchlist").click();
        await expect(shown(page, "list-title")).toHaveText("Watchlist");
        await expect(visible(page.getByText("This list is empty")).first()).toBeVisible();
      });
      await cam.take("41-friends-new", page, async () => {
        await page.goto("/friends");
        await expect(shown(page, "people-search")).toBeVisible();
        await expect(shown(page, "find-friends")).toBeVisible();
      });
      await cam.take("42-friends-activity-new", page, async () => {
        await page.goto("/friends?view=activity");
        await expect(shown(page, "feed-no-friends")).toBeVisible();
      });
      await cam.take("43-friends-incoming-new", page, async () => {
        await page.goto("/friends?view=incoming");
        await expect(shown(page, "incoming-empty")).toBeVisible();
      });
      await cam.take("44-together-no-friends", page, async () => {
        await page.goto("/together");
        await expect(shown(page, "together-no-friends")).toBeVisible();
      });
      await cam.take("45-profile-new", page, async () => {
        await page.goto("/profile");
        await expect(shown(page, "profile-name")).toHaveText(nia.displayName);
        await expect(shown(page, "open-diary")).toBeVisible();
        await expect(shown(page, "activity")).not.toContainText("Loading…");
      });
      await cam.take("46-diary-empty", page, async () => {
        await page.goto(`/diary/${niaUid}`);
        await expect(shown(page, "diary-empty")).toBeVisible();
      });
      await cam.take("47-import", page, async () => {
        await page.goto("/import");
        await expect(shown(page, "import-choose")).toBeVisible();
      });
      await cam.take("48-import-preview", page, async () => {
        await page.getByTestId("import-file").setInputFiles(letterboxdExport());
        await expect(shown(page, "import-preview")).toBeVisible();
      });
      await cam.take("49-editor-not-editor", page, async () => {
        await page.goto("/editor");
        await expect(shown(page, "not-an-editor")).toBeVisible();
      });
      await cam.take("50-user-not-friends", page, async () => {
        await page.goto(`/user/${sam.uid}`);
        await expect(shown(page, "not-friends-notice")).toBeVisible();
      });
      await cam.take("51-shared-not-friends", page, async () => {
        await page.goto(`/shared/${sam.uid}/${data.samListId}`);
        await expect(visible(page.getByText("Only friends can see this list")).first()).toBeVisible();
      });
      await cam.take("52-diary-private", page, async () => {
        await page.goto(`/diary/${sam.uid}`);
        await expect(shown(page, "diary-private")).toBeVisible();
      });
      await cam.take("53-log-private", page, async () => {
        await page.goto(data.samEntry);
        await expect(shown(page, "entry-private")).toBeVisible();
      });
      await cam.take(
        "54-toast",
        page,
        async () => {
          await page.goto(`/movie/${INTERSTELLAR}`);
          // On a phone the header slides away as the page scrolls to the button: click once it has.
          const save = shown(page, "save-movie");
          await save.scrollIntoViewIfNeeded();
          await page.waitForTimeout(600);
          await save.click();
          await expect(toast(page)).toContainText("Interstellar");
        },
        { mode: "viewport", toasts: true },
      );
    });

    // Alex: lists, a friend, a feed, a sent list and a collection, a diary, rounds.
    await cam.group("alex", async () => {
      const page = await signedIn(alex);
      const vh = page.viewportSize()!.height;
      await cam.take(
        "55-discover-cards-signed-in",
        page,
        async () => {
          await page.goto("/");
          await expect(shown(page, "explore-card")).toBeVisible();
          await expect(shown(page, "friends-saving")).toBeVisible();
        },
        { mode: "overflow" },
      );
      await cam.take(
        "56-discover-grid-signed-in",
        page,
        async () => {
          await page.goto("/?view=grid");
          await expect(page.getByTestId("movie-grid").getByTestId(/^movie-card-/).first()).toBeVisible();
          await expect(shown(page, "friends-saving")).toBeVisible();
        },
        { maxHeight: 3 * vh },
      );
      await cam.take("57-movie-signed-in", page, async () => {
        await page.goto(`/movie/${INCEPTION}`);
        await expect(shown(page, "movie-title")).toHaveText("Inception");
        await expect(shown(page, "my-film-logs")).toBeVisible();
        await expect(shown(page, "friends-who-saved")).toBeVisible();
        await expect(shown(page, "friend-reviews")).toBeVisible();
        await expect(shown(page, "where-to-watch").getByTestId("watch-region")).toBeVisible();
      });
      await cam.take(
        "58-movie-list-picker",
        page,
        async () => {
          await shown(page, "choose-lists").click();
          await expect(shown(page, "list-picker")).toBeVisible();
          await expect(shown(page, "list-option-Noir")).toHaveAttribute("aria-checked", "true");
        },
        { mode: "dialog" },
      );
      await cam.take(
        "59-movie-log-sheet",
        page,
        async () => {
          if (await page.getByTestId("list-picker").count()) await closeSheet(page, "list-picker");
          await shown(page, "log-film").click();
          await expect(shown(page, "log-sheet")).toBeVisible();
        },
        { mode: "dialog" },
      );
      await cam.take("60-together", page, async () => {
        await page.goto("/together");
        await expect(shown(page, "match-score")).toBeVisible();
        await expect(shown(page, "together-results")).toBeVisible();
        await expect(shown(page, "together-suggestion-grid").or(shown(page, "together-no-suggestions"))).toBeVisible();
      });
      await cam.take("61-together-pick", page, async () => {
        await shown(page, "pick-for-us").click();
        await expect(shown(page, "together-pick")).toBeVisible();
      });
      await cam.take("62-lists", page, async () => {
        await page.goto("/lists");
        await expect(shown(page, "my-lists")).toBeVisible();
        await expect(shown(page, "collections-section")).toBeVisible();
      });
      await cam.take(
        "63-lists-new-sheet",
        page,
        async () => {
          await shown(page, "create-list").click();
          await expect(shown(page, "list-editor")).toBeVisible();
        },
        { mode: "dialog" },
      );
      await cam.take("64-list", page, async () => {
        await page.goto(`/list/${data.noirId}`);
        await expect(shown(page, "list-title")).toHaveText("Noir");
        await expect(shown(page, "list-sends")).toBeVisible();
      });
      await cam.take(
        "65-list-edit-sheet",
        page,
        async () => {
          await shown(page, "edit-list").click();
          await expect(shown(page, "list-editor")).toBeVisible();
        },
        { mode: "dialog" },
      );
      await cam.take(
        "66-list-confirm-delete",
        page,
        async () => {
          // Delete is at the bottom of the Edit sheet (the edit shot may have left it open).
          if (!(await page.getByTestId("list-editor").count())) await shown(page, "edit-list").click();
          await shown(page, "delete-list").click();
          await expect(shown(page, "confirm-dialog")).toBeVisible();
        },
        { mode: "viewport" },
      );
      if (await page.getByTestId("confirm-dialog").count()) await shown(page, "confirm-dialog").getByRole("button", { name: "Cancel" }).click();
      await cam.take("67-collection", page, async () => {
        await page.goto(`/list/${encodeURIComponent(data.collectionId)}`);
        await expect(shown(page, "collection-from")).toBeVisible();
      });
      await cam.take("68-friends-activity", page, async () => {
        await page.goto("/friends?view=activity");
        await expect(shown(page, `feed-log-${INCEPTION}`)).toBeVisible();
      });
      await cam.take("69-friends-incoming", page, async () => {
        await page.goto("/friends?view=incoming");
        await expect(shown(page, "incoming-comment")).toBeVisible();
      });
      await cam.take("70-friends-people", page, async () => {
        await page.goto("/friends?view=people");
        await expect(shown(page, "incoming-requests")).toBeVisible();
        await expect(shown(page, "friends-list")).toContainText(sam.user.displayName);
        await expect(shown(page, "outgoing-requests")).toBeVisible();
      });
      await cam.take("71-user-friend", page, async () => {
        await page.goto(`/user/${sam.uid}`);
        await expect(shown(page, "taste-match")).toBeVisible();
        await expect(shown(page, "shared-list-Favourites")).toBeVisible();
        await expect(shown(page, "friend-diary")).not.toContainText("Loading…");
      });
      await cam.take(
        "72-report-sheet",
        page,
        async () => {
          await openUserMenu(page);
          await shown(page, "user-report").click();
          await expect(shown(page, "report-sheet")).toBeVisible();
        },
        { mode: "dialog" },
      );
      await cam.take("73-shared-list", page, async () => {
        await page.goto(`/shared/${sam.uid}/${encodeURIComponent(data.samListId)}`);
        await expect(shown(page, "shared-list")).toBeVisible();
      });
      await cam.take("74-diary", page, async () => {
        await page.goto(`/diary/${alex.uid}`);
        await expect(shown(page, "diary-count")).toContainText("2");
      });
      await cam.take("75-diary-friend", page, async () => {
        await page.goto(`/diary/${sam.uid}`);
        await expect(shown(page, "diary-count")).toContainText("1");
      });
      await cam.take("76-log-entry", page, async () => {
        await page.goto(data.alexEntry);
        await expect(shown(page, "entry-comments")).toContainText("2 comments");
      });
      await cam.take("77-profile", page, async () => {
        await page.goto("/profile");
        await expect(shown(page, "profile-name")).toHaveText(alex.user.displayName);
        await expect(shown(page, "diary-card-counts")).toBeVisible();
        await expect(shown(page, "settings-privacy")).toBeVisible();
        await expect(shown(page, "activity")).not.toContainText("Loading…");
      });
      await cam.take(
        "78-profile-edit-sheet",
        page,
        async () => {
          await shown(page, "edit-profile").click();
          await expect(shown(page, "edit-profile-sheet")).toBeVisible();
        },
        { mode: "dialog" },
      );
      await cam.take(
        "79-profile-blocked-sheet",
        page,
        async () => {
          if (await page.getByTestId("edit-profile-sheet").count()) await closeSheet(page, "edit-profile-sheet");
          if ((await shown(page, "settings-privacy").getAttribute("aria-expanded")) !== "true") await shown(page, "settings-privacy").click();
          await shown(page, "blocked-people").click();
          await expect(shown(page, "blocked-sheet")).toBeVisible();
        },
        { mode: "dialog" },
      );
      await cam.take(
        "80-profile-delete-sheet",
        page,
        async () => {
          if (await page.getByTestId("blocked-sheet").count()) await closeSheet(page, "blocked-sheet");
          if ((await shown(page, "settings-account").getAttribute("aria-expanded")) !== "true") await shown(page, "settings-account").click();
          await shown(page, "delete-account").click();
          await expect(shown(page, "delete-account-sheet")).toBeVisible();
        },
        { mode: "dialog" },
      );
      // The rounds before the start page, which then lists them ("Your rounds today").
      await cam.take("82-round-swiping", page, async () => {
        await page.goto(`/swipe/${data.roundB}`);
        await expect(shown(page, "swipe-progress")).toHaveText("3 of 10");
        await expect(shown(page, "swipe-card")).toBeVisible();
      });
      await cam.take("83-round-invite", page, async () => {
        const toggle = page.getByTestId("round-invite-toggle").filter({ visible: true });
        if (await toggle.count()) await toggle.first().click();
        await expect(shown(page, "share-round")).toBeVisible();
      });
      await cam.take("84-round-results", page, async () => {
        await page.goto(`/swipe/${data.roundA}`);
        await expect(shown(page, "round-matches")).toBeVisible();
      });
      await cam.take("81-swipe-start-signed-in", page, async () => {
        await page.goto("/swipe");
        await expect(visible(page.getByText(/swipe as /)).first()).toBeVisible();
        await expect(shown(page, "swipe-recent")).toBeVisible();
      });
      await cam.take("85-pick-status", page, async () => {
        await page.goto(data.pickPath);
        await expect(shown(page, `send-person-${sam.uid}`)).toBeVisible();
      });
      await cam.take("86-editorial-list-signed-in", page, async () => {
        await page.goto(`/editors-choice/${WW2}`);
        await expect(shown(page, "editorial-progress")).toBeVisible();
      });
    });

    // People who were sent Alex's list: not started, part-way, finished.
    await cam.group("kim", async () => {
      const page = await signedIn(kim);
      await cam.take("87-pick-start", page, async () => {
        await page.goto(data.pickPath);
        await expect(shown(page, "pick-start")).toBeVisible();
      });
    });
    await cam.group("lee", async () => {
      const page = await signedIn(lee);
      await cam.take("88-pick-cards", page, async () => {
        await page.goto(data.pickPath);
        await expect(shown(page, "pick-progress")).toHaveText("1 of 4");
        await expect(shown(page, "pick-card")).toBeVisible();
      });
      await cam.take("89-pick-grid", page, async () => {
        await shown(page, "pick-screen").getByRole("radio", { name: "Grid" }).click();
        await expect(shown(page, "pick-grid")).toBeVisible();
      });
    });
    await cam.group("sam", async () => {
      const page = await signedIn(sam);
      await cam.take("90-pick-done", page, async () => {
        await page.goto(data.pickPath);
        await expect(shown(page, "pick-done")).toBeVisible();
      });
    });

    // Sending a list: the Send sheet, then its link with the share panel.
    await cam.group("ola", async () => {
      const page = await signedIn(ola);
      await cam.take(
        "91-send-sheet",
        page,
        async () => {
          await page.goto(`/list/${data.picnicId}`);
          await shown(page, "send-list").click();
          await expect(shown(page, "send-sheet")).toBeVisible();
        },
        { mode: "dialog" },
      );
      await cam.take(
        "92-send-sheet-link",
        page,
        async () => {
          await shown(page, "send-note").fill("For Saturday?");
          await shown(page, "send-create").click();
          await expect(shown(page, "send-link")).toBeVisible();
          await expect(shown(page, "send-sheet").getByTestId("round-qr")).toBeVisible();
        },
        { mode: "dialog" },
      );
    });

    // An editor: the desk, a draft list, the programme, the reports.
    await cam.group("eddie", async () => {
      const page = await signedIn(eddie);
      await cam.take("93-editor-desk", page, async () => {
        await page.goto("/editor");
        await expect(shown(page, "editor-lists")).toBeVisible();
        await expect(shown(page, "programme-card")).toBeVisible();
      });
      await cam.take("94-editor-list", page, async () => {
        await page.goto(`/editor/${WW2}`);
        await expect(shown(page, "film-count")).toBeVisible();
      });
      await cam.take("95-programme", page, async () => {
        await page.goto("/editor/programme");
        await expect(shown(page, "programme-status")).toBeVisible();
      });
      await cam.take("96-reports", page, async () => {
        await page.goto("/reports");
        await expect(shown(page, "report-who")).toBeVisible();
      });
      await cam.take("97-profile-editor", page, async () => {
        await page.goto("/profile");
        await expect(shown(page, "editor-desk-card")).toBeVisible();
        await expect(shown(page, "reports-card")).toBeVisible();
      });
    });
  } finally {
    await Promise.all(contexts.map((context) => context.close().catch(() => undefined)));
  }
  return cam;
}

test("audit: every screen, signed out and signed in, at three sizes", async ({ browser }) => {
  test.setTimeout(150 * 60_000);
  const viewports = chosenViewports();
  const data = await test.step("make the data", () => seed(browser));
  const manifest: Record<string, { shots: string[]; cut: string[]; missed: { name: string; error: string }[]; layout: Record<string, string[]>; mains: Record<string, string[]> }> = {};
  for (const viewport of viewports) {
    const cam = await test.step(`shoot ${viewport.name}`, () => captureViewport(browser, viewport, data));
    manifest[viewport.name] = { shots: cam.shots, cut: cam.cut, missed: cam.missed, layout: cam.layout, mains: cam.mains };
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "manifest.json"), `${JSON.stringify({ scheme: SCHEME, takenAt: new Date().toISOString(), viewports: manifest }, null, 2)}\n`);
  const missed = Object.entries(manifest).flatMap(([name, { missed }]) => missed.map((m) => `${name}/${m.name}: ${m.error}`));
  const layout = Object.entries(manifest).flatMap(([name, { layout }]) => Object.entries(layout).flatMap(([shot, problems]) => problems.map((p) => `${name}/${shot}: ${p}`)));
  expect.soft(missed, "screens that couldn't be shot").toEqual([]);
  if (STRICT) expect.soft(layout, "the layout checks (AUDIT_STRICT=1)").toEqual([]);
});
