/**
 * The frozen guard. The card-swiping parts of the app that the declutter
 * leaves exactly as they were (frozen.ts) are compared with shots of the
 * pre-declutter build, every channel of every pixel, on a Pixel 7, an iPhone
 * SE and a computer, in both themes; and the files only they use, with the
 * commit those shots were taken at. (Playwright's own comparison runs too, for
 * its diff image, but it leaves out pixels it takes for anti-aliasing.)
 *
 *   E2E_AUDIT=1 node scripts/run-e2e.js e2e/audit/frozen.audit.ts --project=audit --trace off
 *
 * The baselines are made once, from the pre-declutter build, and never again
 * by accident:
 *
 *   FROZEN_BASELINE=1 E2E_AUDIT=1 node scripts/run-e2e.js e2e/audit/frozen.audit.ts --project=audit --trace off --update-snapshots
 *
 * Without FROZEN_BASELINE=1 the guard won't start with no baseline.json, with
 * --update-snapshots, or with a baseline missing (Playwright would write that
 * one from this build and pass the next run). FROZEN_BASELINE=1 won't start
 * without --update-snapshots.
 *
 * The baselines are the audit project's snapshots (playwright.config.ts):
 * .superpowers/sdd/2026-12-23-declutter/audit/frozen/<viewport>/<scheme>/<region>.png,
 * git-ignored, with baseline.json naming the commit. FROZEN_DIR puts them
 * elsewhere.
 *
 * Everything the regions show is fixed, so the pixels match from run to run:
 * the round is written as an admin (a round started in the app shuffles its
 * films), and so is the avatar colour (the app picks it from the uid). Each
 * region is shot where it stands on its page, with the page made as tall as
 * its content, lined up with its own top on a whole device pixel: what moves
 * above it, by a fraction of a pixel or more, doesn't change its pixels.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";
import {
  addToLists,
  createList,
  expect,
  FIRESTORE_EMULATOR,
  lookupAccount,
  newPage,
  patchPage,
  PROJECT,
  register,
  signIn,
  test,
  TMDB,
  uniqueUser,
  visible,
  type TestUser,
} from "../helpers";
import { growPage, settle, shootBox, shown, VIEWPORTS, wholePixels, type Box, type Viewport } from "./camera";
import { FROZEN_FILES, frozenParts, type FrozenRegion } from "./frozen";

const SCHEMES = ["dark", "light"] as const;
type Scheme = (typeof SCHEMES)[number];

/** A region as someone sees it: the name of its baseline. */
type Shot = "discover-signed-out" | "discover-signed-in" | "round" | "round-invite" | "pick-deck";

const ROUND = "GUARDS";
const INCEPTION = 27205;
const INTERSTELLAR = 157336;
/** Inception, Interstellar, The Matrix and The Dark Knight, in that order. */
const NOIR = [INCEPTION, INTERSTELLAR, 603, 155];
/** Then Parasite, Amélie, Spirited Away, Your Name., Pulp Fiction and In the Mood for Love. */
const ROUND_FILMS = [...NOIR, 496243, 194, 129, 372058, 680, 843];
const NETFLIX = 8;
const CRITERION = 258;
const ALEX_COLOR = "#6D4C41";

const MAKE_BASELINES = "FROZEN_BASELINE=1 E2E_AUDIT=1 node scripts/run-e2e.js e2e/audit/frozen.audit.ts --project=audit --trace off --update-snapshots";

const ROOT = path.resolve(__dirname, "..", "..");
const git = (...args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);

/** The shots at a size. The Invite toggle is a phone's: a computer shows the invite panel beside the deck. */
function shotsAt(viewport: Viewport, browser: Browser): Shot[] {
  const phone = viewport.options(browser)?.isMobile === true;
  return ["discover-signed-out", "discover-signed-in", "round", ...(phone ? (["round-invite"] as const) : []), "pick-deck"];
}

// ---------------------------------------------------------------------------
// The data
// ---------------------------------------------------------------------------

interface Person {
  user: TestUser;
  uid: string;
}

interface Data {
  alex: Person;
  lee: Person;
  pickPath: string;
}

async function account(browser: Browser, prefix: string, displayName: string) {
  const { context, page } = await newPage(browser);
  const user = { ...uniqueUser(prefix), displayName };
  await register(page, user);
  return { context, page, user, uid: (await lookupAccount(user.email)).localId };
}

const settleWrites = (page: Page) =>
  page.evaluate(() => (window as unknown as { __eyelevel?: { waitForPendingWrites(): Promise<void> } }).__eyelevel?.waitForPendingWrites()).catch(() => undefined);

type Plain = null | boolean | number | string | Date | Plain[] | { [key: string]: Plain };

/** A value as Firestore's REST API takes it. */
function firestoreValue(value: Plain): unknown {
  if (value === null) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === "string") return { stringValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  return { mapValue: { fields: firestoreFields(value) } };
}

const firestoreFields = (data: { [key: string]: Plain }) => Object.fromEntries(Object.entries(data).map(([key, value]) => [key, firestoreValue(value)]));

/**
 * Reads, writes or deletes a document as an admin on the emulator, as
 * makeEditor does. A write replaces the document, or with `mask` sets only
 * the fields given.
 */
async function asAdmin(method: "GET" | "PATCH" | "DELETE", docPath: string, data?: { [key: string]: Plain }, { mask = false } = {}) {
  const fieldPaths = mask && data ? `?${Object.keys(data).map((key) => `updateMask.fieldPaths=${key}`).join("&")}` : "";
  const res = await fetch(`${FIRESTORE_EMULATOR}/v1/projects/${PROJECT}/databases/(default)/documents/${docPath}${fieldPaths}`, {
    method,
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: data ? JSON.stringify({ fields: firestoreFields(data) }) : undefined,
  });
  expect(res.ok, `${method} ${docPath}: ${await res.clone().text()}`).toBe(true);
  return (await res.json()) as { documents?: { name: string }[] };
}

/** A round's film as the app keeps it, from the mock TMDB's page for the film. */
async function roundFilm(id: number) {
  const res = await fetch(`${TMDB}/3/movie/${id}?api_key=test-key`);
  expect(res.ok, `film ${id}`).toBe(true);
  const film = (await res.json()) as {
    id: number;
    title: string;
    poster_path: string | null;
    release_date: string;
    runtime: number | null;
    vote_average: number;
    genres: { name: string }[];
    overview: string;
  };
  return {
    id: film.id,
    title: film.title,
    posterPath: film.poster_path,
    year: Number(film.release_date.slice(0, 4)) || null,
    runtime: film.runtime,
    voteAverage: film.vote_average,
    genres: film.genres.slice(0, 3).map((genre) => genre.name),
    overview: film.overview,
  };
}

/** The round GUARDS, started by Alex, who is on its third film; Sam, a guest, hasn't swiped. */
async function writeRound(alex: Person) {
  const { documents = [] } = await asAdmin("GET", `swipes/${ROUND}/swipers`);
  for (const { name } of documents) await asAdmin("DELETE", name.split("/documents/")[1]);
  await asAdmin("DELETE", `swipes/${ROUND}`);
  const now = Date.now();
  const expiresAt = new Date(now + 24 * 3600_000);
  await asAdmin("PATCH", `swipes/${ROUND}`, {
    createdBy: alex.uid,
    hostName: "Alex Rivera",
    pool: "Popular right now",
    query: "",
    seen: [],
    films: await Promise.all(ROUND_FILMS.map(roundFilm)),
    filmIds: ROUND_FILMS,
    number: 1,
    prev: null,
    createdAt: new Date(now),
    expiresAt,
  });
  const swiper = (joinedAt: Date, person: { [key: string]: Plain }) => ({ ...person, joinedAt, updatedAt: joinedAt, expiresAt });
  await asAdmin(
    "PATCH",
    `swipes/${ROUND}/swipers/${alex.uid}`,
    swiper(new Date(now), { name: "Alex Rivera", color: ALEX_COLOR, account: true, likes: [INCEPTION], passes: [INTERSTELLAR] }),
  );
  await asAdmin("PATCH", `swipes/${ROUND}/swipers/sam-guard`, swiper(new Date(now + 1000), { name: "Sam", color: "#43A047", account: false, likes: [], passes: [] }));
}

/**
 * Alex, with two streaming services, sends the list Noir; Lee has kept one of
 * its films. Alex has started the round GUARDS.
 */
async function seed(browser: Browser): Promise<Data> {
  const alex = await account(browser, "alex", "Alex Rivera");
  const lee = await account(browser, "lee", "Lee Morgan");
  try {
    await asAdmin("PATCH", `profiles/${alex.uid}`, { avatarColor: ALEX_COLOR }, { mask: true });
    await asAdmin("PATCH", `users/${alex.uid}`, { streaming: { region: "US", services: [NETFLIX, CRITERION] } }, { mask: true });

    await createList(alex.page, "Noir", "private");
    const noir = new URL(alex.page.url()).pathname;
    for (const id of NOIR) await addToLists(alex.page, id, ["Noir"]);
    await alex.page.goto(noir);
    await alex.page.getByTestId("send-list").click();
    await alex.page.getByTestId("send-create").click();
    const link = alex.page.getByTestId("send-link");
    await expect(link).toHaveText(/\/pick\/[A-Z2-9]{10}$/);
    const pickPath = new URL((await link.textContent())!).pathname;
    await alex.page.getByTestId("send-done").click();
    await lee.page.goto(pickPath);
    await lee.page.getByTestId("pick-start").click();
    const progress = lee.page.getByTestId("pick-progress");
    await expect(progress).toHaveText("0 of 4");
    await lee.page.getByTestId("pick-like").click();
    await expect(progress).toHaveText("1 of 4");

    await writeRound(alex);
    await alex.page.goto(`/swipe/${ROUND}`);
    await expect(shown(alex.page, "swipe-progress")).toHaveText("3 of 10");
    await expect(shown(alex.page, "round-remove-Sam")).toBeVisible();

    for (const { page } of [alex, lee]) await settleWrites(page);
    return { alex: { user: alex.user, uid: alex.uid }, lee: { user: lee.user, uid: lee.uid }, pickPath };
  } finally {
    await Promise.all([alex.context.close(), lee.context.close()]);
  }
}

// ---------------------------------------------------------------------------
// Shooting a region
// ---------------------------------------------------------------------------

/**
 * What isn't the region, hidden without moving anything: the tab bar, toasts,
 * and the film grain, a fixed 180 px tile of noise that would differ under a
 * region that moved. And nothing takes the pointer, so the window scrolling
 * under it hovers nothing.
 */
const HIDE = [
  '[role="tablist"]:has([data-testid="tab-discover"]), [data-testid="toast"] { visibility: hidden !important; }',
  "body::after { display: none !important; }",
  ":root, :root * { pointer-events: none !important; }",
].join("\n");

/** The union of the parts' boxes, in CSS pixels from the page's top left. Parts not on the page are left out. */
async function unionBox(parts: Locator[]): Promise<Box> {
  const boxes: { left: number; top: number; right: number; bottom: number }[] = [];
  for (const part of parts) {
    if (!(await part.count())) continue;
    boxes.push(
      await part.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return { left: box.left + scrollX, top: box.top + scrollY, right: box.right + scrollX, bottom: box.bottom + scrollY };
      }),
    );
  }
  if (!boxes.length) throw new Error("None of the region's parts is on the page.");
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  return { x: left, y: top, width: Math.max(...boxes.map((box) => box.right)) - left, height: Math.max(...boxes.map((box) => box.bottom)) - top };
}

/**
 * Lines the region up with its own top and left: the anchor moves up and left
 * until they're on whole device pixels, so the region is drawn the same
 * wherever it lands. The layout's grid is 1/64 of a CSS pixel, so the nearest
 * it can go is a whole number of wholePixels(dpr) CSS pixels: whole CSS pixels
 * at 2×, and every 8 (21 device pixels) at a Pixel 7's 2.625×. Returns the
 * region's box.
 */
async function lineUp(anchor: Locator, parts: Locator[], dpr: number): Promise<Box> {
  const unit = wholePixels(dpr);
  const off = (css: number) => (((Math.round(css * 64) / 64) % unit) + unit) % unit;
  const before = await unionBox(parts);
  await anchor.evaluate(
    (el, { top, left }) => {
      const style = (el as HTMLElement).style;
      style.setProperty("position", "relative", "important");
      style.setProperty("top", `${top}px`, "important");
      style.setProperty("left", `${left}px`, "important");
    },
    { top: -off(before.y), left: -off(before.x) },
  );
  const box = await unionBox(parts);
  if (off(box.x) || off(box.y)) throw new Error(`The region didn't line up with the device pixels: it starts at ${box.x}, ${box.y} CSS px (dpr ${dpr}).`);
  return box;
}

/** Shoots the region on the page, which is ready: as it is at rest, with the page made as tall as its content. */
async function shootRegion(page: Page, stitcher: Page, region: FrozenRegion): Promise<Buffer> {
  const { anchor, parts } = frozenParts(page, region);
  await settle(page);
  // Away from anything that reacts to hovering (after a click, the pointer is still on the button).
  await page.mouse.move(page.viewportSize()!.width / 2, 2);
  await page.addStyleTag({ content: HIDE });
  const dpr = await page.evaluate(() => devicePixelRatio);
  await growPage(page, region === "discover" ? "overflow" : "grow", Math.floor(16_000 / dpr));
  await settle(page);
  return shootBox(page, stitcher, await lineUp(anchor, parts, dpr));
}

/**
 * How a shot differs from its baseline, every channel of every pixel compared:
 * "identical", or the size, or how many pixels differ and the first. Both are
 * decoded on the stitcher page as stored (no colour conversion). Playwright's
 * own comparison (pixelmatch) leaves out pixels it takes for anti-aliasing,
 * which are what a change of a fraction of a pixel touches first.
 */
async function exactDifference(stitcher: Page, shot: Buffer, baseline: Buffer): Promise<string> {
  return stitcher.evaluate(
    async ({ shot, baseline }) => {
      const decode = async (base64: string) => {
        const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob();
        const bitmap = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext("2d", { willReadFrequently: true })!;
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, bitmap.width, bitmap.height);
      };
      const [a, b] = await Promise.all([decode(shot), decode(baseline)]);
      if (a.width !== b.width || a.height !== b.height) return `it is ${a.width}×${a.height} px, its baseline ${b.width}×${b.height} px`;
      let count = 0;
      let first = -1;
      for (let i = 0; i < a.data.length; i += 4) {
        if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) {
          if (first < 0) first = i;
          count++;
        }
      }
      if (!count) return "identical";
      const rgba = (data: Uint8ClampedArray) => `rgba(${Array.from(data.slice(first, first + 4)).join(", ")})`;
      const at = first / 4;
      return `${count} of ${a.width * a.height} pixels differ, the first at x ${at % a.width}, y ${Math.floor(at / a.width)}: ${rgba(a.data)}, its baseline ${rgba(b.data)}`;
    },
    { shot: shot.toString("base64"), baseline: baseline.toString("base64") },
  );
}

/** Discover's cards are dealt and its lenses are in. */
async function discoverReady(page: Page) {
  await expect(shown(page, "explore-card")).toBeVisible();
  await expect(shown(page, "lens-row")).toBeVisible();
  await expect(visible(page.getByTestId("lenses-loading"))).toHaveCount(0);
}

/** The round, as Alex: on the third film, with Sam to take out. */
async function openRound(page: Page) {
  await page.goto(`/swipe/${ROUND}`);
  await expect(shown(page, "swipe-progress")).toHaveText("3 of 10");
  await expect(shown(page, "swipe-card")).toBeVisible();
  await expect(shown(page, "round-remove-Sam")).toBeVisible();
}

/** Each shot at a size and in a theme, given to `compare`. */
async function shootAt(
  browser: Browser,
  stitcher: Page,
  viewport: Viewport,
  scheme: Scheme,
  data: Data,
  compare: (shot: Shot, png: Buffer) => Promise<void>,
) {
  const shots = shotsAt(viewport, browser);
  const options = { ...viewport.options(browser), colorScheme: scheme };
  const contexts: BrowserContext[] = [];
  const open = async (person?: Person) => {
    const context = await browser.newContext(options);
    contexts.push(context);
    const page = patchPage(await context.newPage());
    if (person) await signIn(page, person.user);
    return page;
  };
  const take = async (shot: Shot, page: Page, region: FrozenRegion, ready: () => Promise<void>) => {
    if (!shots.includes(shot)) return;
    await ready();
    await compare(shot, await shootRegion(page, stitcher, region));
    console.log(`[frozen] ${viewport.name}/${scheme}/${shot}`);
  };
  try {
    const visitor = await open();
    await take("discover-signed-out", visitor, "discover", async () => {
      await visitor.goto("/");
      await discoverReady(visitor);
    });
    const alex = await open(data.alex);
    await take("discover-signed-in", alex, "discover", async () => {
      await alex.goto("/");
      await discoverReady(alex);
      await expect(shown(alex, "toggle-my-services")).toBeVisible();
    });
    await take("round", alex, "round", () => openRound(alex));
    await take("round-invite", alex, "round", async () => {
      await openRound(alex);
      await shown(alex, "round-invite-toggle").click();
      await expect(shown(alex, "share-round")).toBeVisible();
      await expect(shown(alex, "round-qr")).toBeVisible();
    });
    const lee = await open(data.lee);
    await take("pick-deck", lee, "pick", async () => {
      await lee.goto(data.pickPath);
      await expect(shown(lee, "pick-progress")).toHaveText("1 of 4");
      await expect(shown(lee, "pick-card")).toBeVisible();
    });
  } finally {
    await Promise.all(contexts.map((context) => context.close().catch(() => undefined)));
  }
}

// ---------------------------------------------------------------------------
// The guard
// ---------------------------------------------------------------------------

test("the frozen card-swiping regions are pixel-identical to the pre-declutter build, and their files are unchanged", async ({ browser }, testInfo) => {
  test.setTimeout(30 * 60_000);
  const making = process.env.FROZEN_BASELINE === "1";
  const update = testInfo.config.updateSnapshots;
  const record = testInfo.snapshotPath("baseline.json");
  const baselines = VIEWPORTS.flatMap((viewport) => SCHEMES.flatMap((scheme) => shotsAt(viewport, browser).map((shot) => testInfo.snapshotPath(viewport.name, scheme, `${shot}.png`))));

  // Refused before any work: anything that would make baselines from this build without saying so.
  if (making) {
    if (update !== "all" && update !== "changed") throw new Error(`FROZEN_BASELINE=1 makes the baselines, with --update-snapshots: ${MAKE_BASELINES}`);
  } else {
    if (!fs.existsSync(record)) throw new Error(`There are no frozen baselines (no ${record}). Make them once, from the pre-declutter build: ${MAKE_BASELINES}`);
    if (update !== "missing" && update !== "none") {
      throw new Error(`--update-snapshots (${update}) would replace the frozen baselines with this build's shots. They're made only with FROZEN_BASELINE=1.`);
    }
    const missing = baselines.filter((file) => !fs.existsSync(file));
    if (missing.length) {
      throw new Error(`Frozen baselines are missing, which this run would write from this build and pass next time:\n${missing.join("\n")}`);
    }
  }

  // The files: unchanged since the baselines' commit (with what isn't committed yet).
  const commit = making ? git("rev-parse", "HEAD")[0] : (JSON.parse(fs.readFileSync(record, "utf8")) as { commit: string }).commit;
  if (!making) expect.soft(git("diff", "--name-only", commit, "--", ...FROZEN_FILES), `frozen files changed since ${commit}`).toEqual([]);

  // The regions.
  const data = await test.step("make the data", () => seed(browser));
  const stitching = await browser.newContext();
  try {
    const stitcher = await stitching.newPage();
    await stitcher.setContent("<!doctype html><title>Stitching</title>");
    for (const viewport of VIEWPORTS) {
      for (const scheme of SCHEMES) {
        await test.step(`shoot ${viewport.name}, ${scheme}`, () =>
          shootAt(browser, stitcher, viewport, scheme, data, async (shot, png) => {
            const name = [viewport.name, scheme, `${shot}.png`];
            // Playwright's comparison, for its diff image and for writing the baselines.
            expect.soft(png).toMatchSnapshot(name, { threshold: 0, maxDiffPixels: 0 });
            // And every pixel exactly, anti-aliasing included.
            const baseline = testInfo.snapshotPath(...name);
            const difference = await exactDifference(stitcher, png, fs.readFileSync(baseline));
            // A bare --update-snapshots rewrites only what Playwright's comparison sees: what only this one sees is rewritten here.
            if (making && difference !== "identical") fs.writeFileSync(baseline, png);
            if (!making) expect.soft(difference, `${name.join("/")}, every channel of every pixel`).toBe("identical");
          }),
        );
      }
    }
  } finally {
    await stitching.close();
  }

  if (making && !testInfo.errors.length) {
    fs.mkdirSync(path.dirname(record), { recursive: true });
    fs.writeFileSync(record, `${JSON.stringify({ commit, takenAt: new Date().toISOString() }, null, 2)}\n`);
    console.log(`[frozen] ${baselines.length} baselines, from ${commit}`);
  }
});
