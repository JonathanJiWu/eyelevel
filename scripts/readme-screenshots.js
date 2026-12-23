#!/usr/bin/env node
/**
 * Retakes every screenshot in the README, in light and dark:
 *
 *   node scripts/readme-screenshots.js [https://eyelevel-pi.vercel.app]
 *
 * The pictures need friends with watchlists and diaries, so this signs up four
 * demo members on the Firebase emulators (never on the real project), in a
 * build of the app that uses the emulators (dist-demo/). It fills their
 * watchlists and diaries, makes them friends, and has them like and comment on
 * each other's reviews. Film data comes from the deployed site's API, so
 * posters and details are real.
 *
 * Writes docs/screenshots/<name>-{light,dark}.webp, with rounded corners and a
 * soft shadow on a transparent background, so they suit GitHub in either theme.
 *
 * Env:
 *   SKIP_BUILD=1      reuse dist-demo/
 *   ONLY=diary,feed   take only these pictures (names in SHOTS below)
 *   DEMO_STAMP=abcde  reuse the demo members an earlier run created (it prints
 *                     the stamp), while the emulators are still running
 * Behind an HTTPS proxy, run it with NODE_USE_ENV_PROXY=1 so Node's fetch uses
 * the proxy.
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
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;
const DESKTOP = { viewport: { width: 1280, height: 930 }, deviceScaleFactor: 2 };
const PHONE = { ...devices["iPhone 13"], deviceScaleFactor: 2 };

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
const MOOD_FOR_LOVE = 843; // In the Mood for Love: on Criterion Channel and HBO Max in the US
const DUNE_TWO = 693134; // Dune: Part Two
const MOONLIGHT = 376867;
const day = (daysAgo) => new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);

// Diaries use films no one has saved, so Watch together looks the same.
const PEOPLE = [
  {
    name: "Maya",
    color: "#00897B",
    films: [...SHARED, PORTRAIT, MOOD_FOR_LOVE, 976893 /* Perfect Days */],
    services: { 8: "Netflix", 1899: "HBO Max", 15: "Hulu", 258: "Criterion Channel" },
    logs: [
      { id: 660120 /* The Worst Person in the World */, date: day(33), rating: 4.5 },
      { id: 244786 /* Whiplash */, date: day(26), rating: 4.5, like: true, rewatch: true },
      { id: 569094 /* Across the Spider-Verse */, date: day(19), rating: 4 },
      { id: 792307 /* Poor Things */, date: day(12), rating: 4 },
      { id: 346648 /* Paddington 2 */, date: day(6), rating: 5, like: true },
      { id: 705996 /* Decision to Leave */, date: day(2), rating: 4.5, like: true, review: "A detective story that slowly turns into a love story. Gorgeous to look at." },
    ],
  },
  { name: "Priya", color: "#8E24AA", films: [...SHARED, PORTRAIT, 965150 /* Aftersun */, 915935 /* Anatomy of a Fall */] },
  { name: "Sam", color: "#1E88E5", films: [...SHARED, 76341 /* Mad Max: Fury Road */, DUNE_TWO, 940721 /* Godzilla Minus One */] },
  { name: "Leo", color: "#43A047", films: [840430 /* The Holdovers */, 496243 /* Parasite */] },
];
// Friends' activity, oldest first, so Priya's review is at the top of Maya's feed.
const FRIEND_LOGS = [
  { who: "Leo", id: 313369 /* La La Land */, date: day(3), rating: 3.5 },
  { who: "Sam", id: 872585 /* Oppenheimer */, date: day(1), rating: 4, review: "Three hours that flew by. The sound in that test scene!" },
  { who: "Priya", id: MOONLIGHT, date: day(0), rating: 5, like: true, review: "Every frame is so tender. I want to watch it again already." },
];
const REPLIES = [
  { who: "Sam", comment: "Okay, it's next on my list." },
  { who: "Leo", comment: null },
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

// ---------------------------------------------------------------------------
// The demo members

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

async function signIn(page, username) {
  await open(page, "/login");
  await page.getByTestId("login-email").fill(`${username}@example.com`);
  await page.getByTestId("login-password").fill(PASSWORD);
  await page.getByTestId("login-submit").click();
  await visible(page.getByTestId("header-profile")).waitFor();
}

async function setColor(page, color) {
  await open(page, "/profile");
  await visible(page.getByTestId("edit-profile")).click();
  const sheet = page.getByTestId("edit-profile-sheet");
  await sheet.getByTestId(`avatar-color-${color.replace("#", "")}`).click();
  await sheet.getByTestId("save-profile").click();
  await sheet.waitFor({ state: "hidden" });
}

async function setServices(page, services) {
  await open(page, "/profile");
  await visible(page.getByTestId("settings-streaming")).click();
  const settings = page.getByTestId("streaming-settings");
  for (const [id, name] of Object.entries(services)) {
    // Only the most popular services show before searching.
    await settings.getByTestId("service-search").fill(name);
    await settings.getByTestId(`service-${id}`).click();
    await settings.getByTestId(`my-service-${id}`).waitFor();
  }
  await settings.getByTestId("service-search").fill("");
  await page.getByTestId("services-done").click();
  await page.getByTestId("services-sheet").waitFor({ state: "hidden" });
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

async function logFilm(page, { id, date, rating, like, rewatch, review }) {
  await open(page, `/movie/${id}`);
  await page.getByTestId("log-film").click();
  const sheet = page.getByTestId("log-sheet");
  await sheet.waitFor();
  await sheet.getByTestId("log-date").fill(date);
  await sheet.getByTestId(`log-rate-${rating}`).click();
  if (like) await sheet.getByTestId("log-like").click();
  if (rewatch) await sheet.getByTestId("log-rewatch").click();
  if (review) await sheet.getByTestId("log-review").fill(review);
  await sheet.getByTestId("log-save").click();
  await sheet.waitFor({ state: "hidden" });
}

async function befriend(a, b) {
  await open(a.page, "/friends?view=people");
  await a.page.getByTestId("people-search").fill(b.username);
  const row = a.page.getByTestId("people-results").getByTestId(`user-row-${b.username}`);
  await row.getByRole("button", { name: "Add friend" }).click();
  await row.getByRole("button", { name: "Cancel request" }).waitFor();
  await saved(a.page);
  await open(b.page, "/friends?view=people");
  await b.page.getByTestId("incoming-requests").getByTestId(`user-row-${a.username}`).getByRole("button", { name: "Accept" }).click();
  await b.page.getByTestId("friends-list").getByTestId(`user-row-${a.username}`).waitFor();
  await saved(b.page);
}

/** Replies to a friend's log from their activity feed: a like, and maybe a comment. */
async function reply(page, filmId, comment) {
  await open(page, "/friends?view=activity");
  await page.getByTestId(`feed-log-${filmId}`).getByRole("link", { name: "Read and reply" }).click();
  await page.getByTestId("diary-entry").waitFor();
  await page.getByTestId("like-entry").click();
  await page.getByTestId("entry-likes").filter({ hasText: "Liked by you" }).waitFor();
  if (comment) {
    await page.getByTestId("comment-input").fill(comment);
    await page.getByTestId("comment-post").click();
    await page.getByTestId("entry-comments").filter({ hasText: comment }).waitFor();
  }
}

async function createMembers(browser, errors) {
  const stamp = Date.now().toString(36).slice(-5);
  const members = [];
  for (const person of PEOPLE) {
    const { context, page } = await newContext(browser, DESKTOP, errors, person.name);
    const username = await signUp(page, person, stamp);
    await setColor(page, person.color);
    for (const id of person.films) await want(page, id);
    if (person.services) await setServices(page, person.services);
    members.push({ person, context, page, username });
    console.log(`[demo] ${person.name} wants ${person.films.length} films`);
  }
  // Everyone is friends with everyone.
  for (let i = 0; i < members.length; i += 1) for (let j = i + 1; j < members.length; j += 1) await befriend(members[i], members[j]);
  const byName = (name) => members.find((m) => m.person.name === name);
  for (const log of PEOPLE[0].logs) await logFilm(byName("Maya").page, log);
  for (const { who, ...log } of FRIEND_LOGS) await logFilm(byName(who).page, log);
  for (const { who, comment } of REPLIES) await reply(byName(who).page, MOONLIGHT, comment);
  for (const member of members) {
    await saved(member.page);
    await member.context.close();
  }
  console.log(`[demo] Demo members ready. Reuse them with DEMO_STAMP=${stamp}`);
  return stamp;
}

// ---------------------------------------------------------------------------
// Taking the pictures

/** Waits for the posters on screen and the fonts. */
async function settle(page) {
  await page
    .waitForFunction(() => [...document.images].filter((img) => img.getBoundingClientRect().top < innerHeight).every((img) => img.complete), null, {
      timeout: 20000,
    })
    .catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500);
}

/**
 * Scrolls the element to `gap` px below the top bar. It scrolls a little too
 * far and then back up, because the top bar hides while scrolling down and
 * comes back on the way up (covering the top of the page).
 */
async function reveal(locator, gap = 8) {
  await locator.evaluate(async (el, gap) => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const logo = document.querySelector('[data-testid="header-home"]');
    let bar = logo;
    while (bar && bar !== document.body && bar.getBoundingClientRect().width < innerWidth - 2) bar = bar.parentElement;
    const barBottom = bar && bar !== document.body ? bar.getBoundingClientRect().bottom : 0;
    let scroller = el.parentElement;
    while (scroller && !(/(auto|scroll)/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight)) scroller = scroller.parentElement;
    scroller = scroller ?? document.scrollingElement;
    scroller.scrollBy(0, el.getBoundingClientRect().top - barBottom - gap + 80);
    await sleep(250);
    scroller.scrollBy(0, -80);
    await sleep(700);
  }, gap);
}

/** Rounds the corners, adds a border and a soft shadow, and encodes WebP with a transparent background. */
async function frame(framer, png, dark, { radius, pad }) {
  const dataUrl = await framer.evaluate(
    async ({ src, dark, radius, pad }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width + pad * 2;
      canvas.height = img.height + pad * 2;
      const ctx = canvas.getContext("2d");
      const shape = new Path2D();
      shape.roundRect(pad, pad, img.width, img.height, radius);
      ctx.save();
      ctx.shadowColor = dark ? "rgba(0, 0, 0, 0.45)" : "rgba(30, 24, 12, 0.20)";
      ctx.shadowBlur = pad * 0.8;
      ctx.shadowOffsetY = pad * 0.25;
      ctx.fillStyle = "#000";
      ctx.fill(shape);
      ctx.restore();
      ctx.save();
      ctx.clip(shape);
      ctx.drawImage(img, pad, pad);
      ctx.restore();
      ctx.lineWidth = 2;
      ctx.strokeStyle = dark ? "rgba(255, 255, 255, 0.16)" : "rgba(30, 24, 12, 0.12)";
      ctx.stroke(shape);
      return canvas.toDataURL("image/webp", 0.86);
    },
    { src: `data:image/png;base64,${png.toString("base64")}`, dark, radius, pad },
  );
  if (!dataUrl.startsWith("data:image/webp")) throw new Error("This Chromium can't encode WebP");
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
}

async function capture(page, framer, name, look) {
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(900);
    const png = await page.screenshot({ type: "png" });
    const file = path.join(OUT, `${name}-${colorScheme}.webp`);
    fs.writeFileSync(file, await frame(framer, png, colorScheme === "dark", look));
    console.log(`wrote docs/screenshots/${name}-${colorScheme}.webp (${Math.round(fs.statSync(file).size / 1024)} KB)`);
  }
}

const PHONE_LOOK = { radius: 40, pad: 44 };
const DESKTOP_LOOK = { radius: 28, pad: 64 };

/** Maya's group, Priya and Sam, by its address. */
async function groupUrl(page, members) {
  await open(page, "/together");
  const title = page.getByTestId("together-title");
  await page.getByTestId(`pick-${members.leo}`).waitFor();
  await title.filter({ hasText: "You and Priya" }).waitFor();
  // A tap that lands while the chips are still settling can be lost: try again.
  for (let attempt = 1; ; attempt += 1) {
    await page.getByTestId(`pick-${members.sam}`).click();
    try {
      await title.filter({ hasText: "You, Priya and Sam" }).waitFor({ timeout: 10000 });
      break;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
  const url = new URL(page.url());
  // Start without the groups this session remembered.
  await page.evaluate(() => Object.keys(localStorage).forEach((key) => key.startsWith("eyelevel.together.recent.") && localStorage.removeItem(key)));
  return url.pathname + url.search;
}

async function openGroup(page, members) {
  await open(page, await groupUrl(page, members));
  await page.getByTestId("together-title").filter({ hasText: "You, Priya and Sam" }).waitFor();
  await page.getByTestId("together-results").locator('[data-testid^="movie-card-"]').first().waitFor();
}

// Swipe together: one round that Maya starts, with Priya and Sam in it. By
// position, all three like cards 2, 4 and 6 (three matches), and Priya and
// Sam like card 1, which Maya passes.
const SWIPES = { maya: [2, 3, 4, 6, 8], priya: [1, 2, 4, 6, 7], sam: [1, 2, 4, 5, 6, 9] };
const demoRound = { code: null, swiped: false };

/** Signs `name` in on a phone of their own, does `fn` there, and puts the phone away. */
async function asMember(tools, members, name, fn) {
  const { context, page } = await newContext(tools.browser, PHONE, tools.errors, name);
  try {
    await signIn(page, members[name]);
    await fn(page);
    await saved(page);
  } finally {
    await context.close();
  }
}

/** Swipes from the card on top to card `upTo` (1 to 10), liking the cards at the positions in `likes`. */
async function swipeTo(page, likes, upTo = 10) {
  const progress = visible(page.getByTestId("swipe-progress"));
  await progress.waitFor();
  for (;;) {
    if (!(await progress.isVisible())) return;
    const at = Number((await progress.textContent()).split(" ")[0]);
    if (at > upTo) return;
    await visible(page.getByTestId(likes.includes(at) ? "swipe-like" : "swipe-pass")).click();
    await page.waitForFunction((at) => {
      const shown = [...document.querySelectorAll('[data-testid="swipe-progress"]')].filter((el) => el.offsetParent !== null);
      return !shown.length || !shown[0].textContent.startsWith(`${at} of`);
    }, at);
  }
}

/** Maya's round: she starts it, then Priya and Sam open its link (members are in as soon as they do). */
async function swipeRound(members, tools) {
  if (demoRound.code) return demoRound.code;
  await asMember(tools, members, "maya", async (page) => {
    await open(page, "/swipe");
    await page.getByTestId("swipe-start-round").click();
    await visible(page.getByTestId("swipe-card")).waitFor({ timeout: 60000 });
    demoRound.code = new URL(page.url()).pathname.split("/").pop();
  });
  for (const name of ["priya", "sam"]) {
    await asMember(tools, members, name, async (page) => {
      await open(page, `/swipe/${demoRound.code}`);
      await visible(page.getByTestId("swipe-card")).waitFor();
    });
  }
  return demoRound.code;
}

/** Priya and Sam swipe the whole round. */
async function friendsSwipe(members, tools) {
  if (demoRound.swiped) return;
  for (const name of ["priya", "sam"]) {
    await asMember(tools, members, name, async (page) => {
      await open(page, `/swipe/${demoRound.code}`);
      await swipeTo(page, SWIPES[name]);
      await visible(page.getByTestId("round-results")).waitFor();
    });
  }
  demoRound.swiped = true;
}

/** Each picture: where it's taken from and what's in it. */
const SHOTS = {
  // The README's main picture: Watch together on a computer.
  together: {
    device: DESKTOP,
    look: DESKTOP_LOOK,
    async take(page, members) {
      await openGroup(page, members);
    },
  },
  // How it works, 1: friends, and ways to find more.
  friends: {
    async take(page) {
      await open(page, "/friends?view=people");
      await page.getByTestId("friends-list").waitFor();
      // Maya has seen the "Let friends find you?" question before.
      const prompt = page.getByTestId("findable-prompt");
      if (await prompt.isVisible()) {
        await page.getByTestId("findable-no").click();
        await prompt.waitFor({ state: "hidden" });
        await page.getByTestId("toast").waitFor({ state: "hidden", timeout: 15000 });
      }
      // Ways to find friends, and the friends already here.
      await settle(page);
      await reveal(page.getByTestId("find-friends"));
    },
  },
  // How it works, 2: the films you all want.
  "together-list": {
    async take(page, members) {
      await openGroup(page, members);
      await settle(page);
      await reveal(page.getByTestId("together-summary"));
    },
  },
  // How it works, 3: Pick for us.
  "together-pick": {
    async take(page, members) {
      await openGroup(page, members);
      await page.getByTestId("pick-for-us").click();
      await page.getByTestId("together-pick").waitFor();
      await settle(page);
      await reveal(page.getByTestId("together-summary"));
    },
  },
  // Swipe together, 1: getting everyone in (Priya and Sam have just joined).
  "swipe-invite": {
    async take(page, members, tools) {
      const code = await swipeRound(members, tools);
      await open(page, `/swipe/${code}?invite=1`);
      await visible(page.getByTestId("round-qr")).waitFor();
      await visible(page.getByTestId("round-people")).filter({ hasText: "Sam" }).waitFor();
    },
  },
  // 2: the same ten films for everyone, one card at a time (Maya mid-swipe).
  "swipe-deck": {
    async take(page, members, tools) {
      const code = await swipeRound(members, tools);
      await friendsSwipe(members, tools);
      await open(page, `/swipe/${code}`);
      await swipeTo(page, SWIPES.maya, 2);
      await settle(page);
      const box = await visible(page.getByTestId("swipe-card")).boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 70, box.y + box.height / 2 + 6, { steps: 10 });
    },
  },
  // 3: the films all three want.
  "swipe-matches": {
    async take(page, members, tools) {
      const code = await swipeRound(members, tools);
      await friendsSwipe(members, tools);
      await open(page, `/swipe/${code}`);
      await swipeTo(page, SWIPES.maya);
      await visible(page.getByTestId("round-matches")).waitFor();
      await page.evaluate(() => window.scrollTo(0, 0));
    },
  },
  // Discover, filtered to dramas from the 1990s.
  discover: {
    async take(page) {
      await open(page, "/?genres=18&decades=1990s&view=grid");
      await visible(page.getByTestId("active-filters")).filter({ hasText: "1990s" }).waitFor();
      await visible(page.getByTestId(/^movie-card-\d+$/)).waitFor();
    },
  },
  "where-to-watch": {
    async take(page) {
      await open(page, `/movie/${MOOD_FOR_LOVE}`);
      await page.getByTestId("watch-on-mine").waitFor();
      await settle(page);
      await reveal(page.getByTestId("where-to-watch"));
    },
  },
  "editors-choice": {
    async take(page) {
      await open(page, "/editors-choice/world-war-ii-in-cinema");
      await visible(page.locator('[data-testid^="editorial-film-"]')).waitFor();
    },
  },
  diary: {
    async take(page) {
      await open(page, "/profile");
      await visible(page.getByTestId("open-diary")).click();
      await page.getByTestId("diary-page").getByTestId(/^diary-row-/).first().waitFor();
    },
  },
  feed: {
    async take(page) {
      await open(page, "/friends?view=activity");
      await page.getByTestId(`feed-log-${MOONLIGHT}`).waitFor();
    },
  },
  movie: {
    async take(page) {
      await open(page, `/movie/${DUNE_TWO}`);
      await page.getByTestId("friends-who-saved").waitFor();
    },
  },
};

async function main() {
  fs.mkdirSync(path.join(ROOT, "test-results"), { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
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
    if (process.env.DEMO_STAMP) throw new Error("DEMO_STAMP needs the emulators from the run that created those members");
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
    const stamp = process.env.DEMO_STAMP || (await createMembers(browser, errors));
    const members = Object.fromEntries(PEOPLE.map((p) => [p.name.toLowerCase(), `${p.name.toLowerCase()}_${stamp}`]));
    const framer = await browser.newPage();
    for (const [name, shot] of Object.entries(SHOTS)) {
      if (ONLY && !ONLY.has(name)) continue;
      const { context, page } = await newContext(browser, shot.device ?? PHONE, errors, name);
      try {
        await signIn(page, members.maya);
        await shot.take(page, members, { browser, errors });
        await settle(page);
      } catch (error) {
        const where = path.join("test-results", `demo-${name}-failed.png`);
        await page.screenshot({ path: path.join(ROOT, where) }).catch(() => undefined);
        throw new Error(`${name}: ${error.message.split("\n")[0]} (the page as it was: ${where}, at ${page.url()})`);
      }
      await capture(page, framer, name, shot.look ?? PHONE_LOOK);
      await context.close();
    }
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
