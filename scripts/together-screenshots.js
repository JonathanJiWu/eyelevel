#!/usr/bin/env node
/**
 * Retakes the Watch together screenshots at the top of the README, in light
 * and dark:
 *
 *   node scripts/together-screenshots.js [https://eyelevel-pi.vercel.app]
 *
 * Watch together needs friends with watchlists, so this signs up four demo
 * members on the Firebase emulators (never on the real project), fills their
 * watchlists and makes them friends, in a build of the app that uses the
 * emulators (dist-demo/). The app's film data comes from the deployed site's
 * API, so posters and details are real. Writes docs/screenshots/
 * together-{light,dark}.jpg (a computer) and together-phone-{light,dark}.jpg
 * (a phone, after Pick for us).
 *
 * Env: SKIP_BUILD=1 reuses dist-demo/. Behind an HTTPS proxy, run it with
 * NODE_USE_ENV_PROXY=1 so Node's fetch uses the proxy.
 */
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { chromium, devices } = require("playwright");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "docs", "screenshots");
const LIVE = (process.argv[2] || "https://eyelevel-pi.vercel.app").replace(/\/+$/, "");
const PROJECT = "demo-eyelevel";
const PORTS = { auth: 9199, firestore: 8180, app: Number(process.env.DEMO_PORT || 3300) };
const APP = `http://127.0.0.1:${PORTS.app}`;
const PASSWORD = "movies2024";

// TMDB ids. Everyone in the pictured group wants the first six.
const SHARED = [
  329865, // Arrival
  545611, // Everything Everywhere All at Once
  496243, // Parasite
  666277, // Past Lives
  129, // Spirited Away
  120467, // The Grand Budapest Hotel
];
const PORTRAIT = 531428; // Portrait of a Lady on Fire
const PEOPLE = [
  { name: "Maya", color: "#00897B", films: [...SHARED, PORTRAIT, 843 /* In the Mood for Love */, 976893 /* Perfect Days */] },
  { name: "Priya", color: "#8E24AA", films: [...SHARED, PORTRAIT, 965150 /* Aftersun */, 915935 /* Anatomy of a Fall */] },
  { name: "Sam", color: "#1E88E5", films: [...SHARED, 76341 /* Mad Max: Fury Road */, 693134 /* Dune: Part Two */, 940721 /* Godzilla Minus One */] },
  { name: "Leo", color: "#43A047", films: [840430 /* The Holdovers */, 496243 /* Parasite */] },
];

const children = [];
function start(name, command, args, env = {}) {
  const child = spawn(command, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  const log = fs.createWriteStream(path.join(ROOT, "test-results", `demo-${name}.log`));
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  children.push(child);
}
async function stopAll() {
  const signal = (sig) => {
    for (const child of [...children].reverse()) {
      try {
        process.kill(-child.pid, sig);
      } catch {
        // already exited
      }
    }
  };
  signal("SIGINT");
  await new Promise((resolve) => setTimeout(resolve, 5000));
  signal("SIGKILL");
}

async function isUp(url) {
  try {
    return (await fetch(url)).status < 500;
  } catch {
    return false;
  }
}
async function waitFor(url, label, timeoutMs = 120000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await isUp(url)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timed out waiting for ${label} (${url})`);
}

/** Answers the app's /api calls from the deployed site. */
async function forward(route) {
  const url = new URL(route.request().url());
  try {
    const response = await fetch(LIVE + url.pathname + url.search, { signal: AbortSignal.timeout(30000) });
    const headers = { "content-type": response.headers.get("content-type") ?? "application/json" };
    const retryAfter = response.headers.get("retry-after");
    if (retryAfter) headers["retry-after"] = retryAfter;
    await route.fulfill({ status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) });
  } catch (error) {
    console.error(`[demo] ${url.pathname}: ${error.message}`);
    await route.abort();
  }
}

/** Waits for the page's Firestore writes to be saved (leaving a page drops the rest). */
async function saved(page) {
  await page
    .evaluate(() => Promise.race([window.__eyelevel?.waitForPendingWrites(), new Promise((resolve) => setTimeout(resolve, 10000))]))
    .catch(() => undefined);
}

/** Navigates once pending writes are saved, and waits for the app to hydrate. */
async function open(page, url) {
  await saved(page);
  await page.goto(APP + url);
  await page.waitForSelector('html[data-hydrated="true"]', { state: "attached", timeout: 30000 });
}

const visible = (locator) => locator.filter({ visible: true }).first();

async function newContext(browser, options, errors, label) {
  const context = await browser.newContext({ locale: "en-US", ...options });
  await context.route((url) => url.origin === APP && url.pathname.startsWith("/api/"), forward);
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) errors.push(`${label}: ${message.text()}`);
  });
  page.on("pageerror", (error) => errors.push(`${label}: ${error.message}`));
  return { context, page };
}

async function signUp(page, person, stamp) {
  const username = `${person.name.toLowerCase()}_${stamp}`;
  await open(page, "/register");
  await page.getByTestId("register-name").fill(person.name);
  await page.getByTestId("register-username").fill(username);
  await page.getByTestId("register-email").fill(`${username}@example.com`);
  await page.getByTestId("register-password").fill(PASSWORD);
  await page.getByTestId("register-confirm").fill(PASSWORD);
  await page.getByText(`@${username} is available`).waitFor();
  await page.getByTestId("register-submit").click();
  await visible(page.getByTestId("header-profile")).waitFor();
  return username;
}

async function setColor(page, color) {
  await open(page, "/profile");
  await visible(page.getByTestId("edit-profile")).click();
  const sheet = page.getByTestId("edit-profile-sheet");
  await sheet.getByLabel(`Color ${color}`).click();
  await sheet.getByTestId("save-profile").click();
  await sheet.waitFor({ state: "hidden" });
}

async function signIn(page, username) {
  await open(page, "/login");
  await page.getByTestId("login-email").fill(`${username}@example.com`);
  await page.getByTestId("login-password").fill(PASSWORD);
  await page.getByTestId("login-submit").click();
  await visible(page.getByTestId("header-profile")).waitFor();
}

async function want(page, id) {
  await open(page, `/movie/${id}`);
  await page.getByTestId("choose-lists").click();
  const picker = page.getByTestId("list-picker");
  await picker.waitFor();
  const option = picker.getByTestId("list-option-Watchlist");
  if ((await option.getAttribute("aria-checked")) !== "true") await option.click();
  await picker.getByTestId("list-picker-save").click();
  await picker.waitFor({ state: "hidden" });
}

async function befriend(a, b) {
  await open(a.page, "/friends?view=people");
  await a.page.getByTestId("people-search").fill(b.username);
  const row = a.page.getByTestId("people-results").getByTestId(`user-row-${b.username}`);
  await row.getByRole("button", { name: "Add friend" }).click();
  await row.getByRole("button", { name: "Cancel request" }).waitFor();
  await open(b.page, "/friends?view=people");
  await b.page.getByTestId("incoming-requests").getByTestId(`user-row-${a.username}`).getByRole("button", { name: "Accept" }).click();
  await b.page.getByTestId("friends-list").getByTestId(`user-row-${a.username}`).waitFor();
}

/** Waits for the cards, posters and fonts on screen. */
async function settle(page) {
  const screen = page.getByTestId("together-screen");
  await screen.getByTestId("together-results").locator('[data-testid^="movie-card-"]').first().waitFor();
  await page
    .waitForFunction(() => [...document.images].filter((img) => img.getBoundingClientRect().top < innerHeight).every((img) => img.complete), null, {
      timeout: 20000,
    })
    .catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500);
}

async function shoot(page, file) {
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT, `${file}-${colorScheme}.jpg`), type: "jpeg", quality: 82 });
    console.log(`wrote docs/screenshots/${file}-${colorScheme}.jpg`);
  }
}

async function main() {
  fs.mkdirSync(path.join(ROOT, "test-results"), { recursive: true });
  const publicEnv = {
    EXPO_PUBLIC_USE_FIREBASE_EMULATORS: "true",
    EXPO_PUBLIC_FIREBASE_PROJECT_ID: PROJECT,
    EXPO_PUBLIC_FIREBASE_API_KEY: "demo-api-key",
    EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: `${PROJECT}.firebaseapp.com`,
    EXPO_PUBLIC_FIREBASE_APP_ID: "demo-app-id",
    EXPO_PUBLIC_FIREBASE_EMULATOR_HOST: "127.0.0.1",
    EXPO_PUBLIC_AUTH_EMULATOR_PORT: String(PORTS.auth),
    EXPO_PUBLIC_FIRESTORE_EMULATOR_PORT: String(PORTS.firestore),
  };
  if (process.env.SKIP_BUILD !== "1" || !fs.existsSync(path.join(ROOT, "dist-demo", "server"))) {
    console.log("[demo] Building the web app for the emulators…");
    const build = spawnSync("npx", ["expo", "export", "-p", "web", "--output-dir", "dist-demo"], { cwd: ROOT, env: { ...process.env, ...publicEnv, CI: "1" }, stdio: "inherit" });
    if (build.status !== 0) throw new Error("Web build failed");
  }
  const csp = spawnSync("node", ["server/csp.js", "--write", "dist-demo"], { cwd: ROOT, env: { ...process.env, ...publicEnv }, stdio: "inherit" });
  if (csp.status !== 0) throw new Error("Writing the CSP failed");

  if (!(await isUp(`http://127.0.0.1:${PORTS.auth}/`)) || !(await isUp(`http://127.0.0.1:${PORTS.firestore}/`))) {
    start("emulators", "npx", ["--yes", "firebase-tools@15.37.0", "emulators:start", "--config", "firebase.e2e.json", "--only", "auth,firestore", "--project", PROJECT]);
  }
  // The browser's /api calls go to the deployed site, so this server's own
  // movie routes are never used.
  start("server", "node", ["server/index.js"], { PORT: String(PORTS.app), EXPO_DIST_DIR: "dist-demo", TMDB_API_KEY: "unused" });
  await waitFor(`http://127.0.0.1:${PORTS.auth}/`, "Auth emulator");
  await waitFor(`http://127.0.0.1:${PORTS.firestore}/`, "Firestore emulator");
  await waitFor(`${APP}/healthz`, "app server");
  if (!(await isUp(`${LIVE}/api/health`))) throw new Error(`${LIVE} isn't answering (behind a proxy? set NODE_USE_ENV_PROXY=1)`);

  const browser = await chromium.launch();
  const errors = [];
  try {
    const stamp = Date.now().toString(36).slice(-5);
    const desktop = { viewport: { width: 1280, height: 880 }, deviceScaleFactor: 2 };
    const members = [];
    for (const person of PEOPLE) {
      const { context, page } = await newContext(browser, desktop, errors, person.name);
      const username = await signUp(page, person, stamp);
      await setColor(page, person.color);
      for (const id of person.films) await want(page, id);
      members.push({ person, context, page, username });
      console.log(`[demo] ${person.name} wants ${person.films.length} films`);
    }
    const [maya, ...friends] = members;
    for (const friend of friends) await befriend(maya, friend);
    for (const friend of friends) {
      await saved(friend.page);
      await friend.context.close();
    }

    // Maya, with Priya and Sam: it opens on Priya (the most films in common).
    const page = maya.page;
    await open(page, "/together");
    await page.getByTestId(`pick-${members[3].username}`).waitFor();
    const title = page.getByTestId("together-title");
    await title.filter({ hasText: "You and Priya" }).waitFor();
    await page.getByTestId(`pick-${members[2].username}`).click();
    await title.filter({ hasText: "You, Priya and Sam" }).waitFor();
    const groupUrl = new URL(page.url());
    // Start without the groups this session remembered.
    await page.evaluate(() => Object.keys(localStorage).forEach((key) => key.startsWith("eyelevel.together.recent.") && localStorage.removeItem(key)));
    await open(page, groupUrl.pathname + groupUrl.search);
    await title.filter({ hasText: "You, Priya and Sam" }).waitFor();
    await page.getByTestId("together-suggestion-grid").locator('[data-testid^="movie-card-"]').first().waitFor({ timeout: 60000 });
    await settle(page);
    await shoot(page, "together");
    await maya.context.close();

    // On a phone, after Pick for us.
    const phone = await newContext(browser, devices["iPhone 13"], errors, "Maya on a phone");
    await signIn(phone.page, maya.username);
    await open(phone.page, groupUrl.pathname + groupUrl.search);
    await phone.page.getByTestId("together-title").filter({ hasText: "You, Priya and Sam" }).waitFor();
    await settle(phone.page);
    await phone.page.getByTestId("pick-for-us").click();
    await phone.page.getByTestId("together-pick").waitFor();
    // The match, Tonight's pick and the views, from the top of the screen.
    await phone.page.getByTestId("together-summary").evaluate((el) => {
      el.style.scrollMarginTop = "12px";
      el.scrollIntoView({ block: "start" });
    });
    await settle(phone.page);
    await shoot(phone.page, "together-phone");
    await phone.context.close();
  } finally {
    await browser.close();
  }
  if (errors.length) throw new Error(`Console errors in the app:\n${errors.join("\n")}`);
}

main()
  .then(() => stopAll())
  .catch(async (error) => {
    console.error(`[demo] ${error.message}`);
    await stopAll();
    process.exit(1);
  });
