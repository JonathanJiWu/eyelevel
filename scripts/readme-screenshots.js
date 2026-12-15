#!/usr/bin/env node
/**
 * Retakes the Discover and movie page screenshots in the README from a
 * deployed site, in light and dark (scripts/together-screenshots.js takes the
 * Watch together ones):
 *
 *   node scripts/readme-screenshots.js [https://eyelevel-pi.vercel.app]
 *
 * Writes docs/screenshots/discover-{light,dark}.jpg (desktop, Discover) and
 * movie-{light,dark}.jpg (phone, a movie page). Uses the Playwright Chromium
 * that the end-to-end tests use.
 */
const path = require("path");
const { chromium, devices } = require("playwright");

const BASE = (process.argv[2] || "https://eyelevel-pi.vercel.app").replace(/\/+$/, "");
const OUT = path.join(__dirname, "..", "docs", "screenshots");

async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  // Wait for the posters on screen and the web fonts.
  await page
    .waitForFunction(() => [...document.images].filter((img) => img.getBoundingClientRect().top < innerHeight).every((img) => img.complete), null, {
      timeout: 15000,
    })
    .catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200);
}

async function shoot(browser, options, url, file, errors) {
  const context = await browser.newContext({ ...options, locale: "en-US" });
  const page = await context.newPage();
  page.on("console", (message) => message.type() === "error" && errors.push(`${file}: ${message.text()}`));
  await page.goto(url);
  await settle(page);
  await page.screenshot({ path: path.join(OUT, file), type: "jpeg", quality: 82 });
  await context.close();
  console.log(`wrote docs/screenshots/${file}`);
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  for (const colorScheme of ["light", "dark"]) {
    await shoot(browser, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme }, `${BASE}/`, `discover-${colorScheme}.jpg`, errors);
    await shoot(browser, { ...devices["iPhone 13"], colorScheme }, `${BASE}/movie/27205`, `movie-${colorScheme}.jpg`, errors);
  }
  await browser.close();
  if (errors.length) {
    console.error(`Console errors on the site:\n${errors.join("\n")}`);
    process.exit(1);
  }
})();
