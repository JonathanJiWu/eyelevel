import { expect, patchPage, register, test, trackErrors, uniqueUser, visible, wheel } from "./helpers";

const VIEWPORTS = [
  { name: "phone", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1440, height: 900 },
];

for (const vp of VIEWPORTS) {
  test(`layout fits a ${vp.name} screen (${vp.width}x${vp.height})`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = patchPage(await context.newPage());
    for (const path of ["/", "/together", "/movie/27205", "/editors-choice", "/login", "/register", "/lists", "/privacy"]) {
      await page.goto(path);
      await page.waitForLoadState("load");
      await page.waitForTimeout(800);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
      await page.screenshot({ path: `test-results/responsive-${vp.name}${path.replace(/\//g, "_") || "_home"}.png` });
    }
    // Navigation is reachable and labels are fully visible.
    await page.goto("/?view=grid");
    const tab = page.getByTestId("tab-friends");
    await expect(tab).toBeVisible();
    const box = await tab.boundingBox();
    expect(box && box.y + box.height).toBeLessThanOrEqual(vp.height + 1);
    // Columns adapt to the width.
    const cards = page.getByTestId("movie-grid").getByTestId(/^movie-card-/);
    await expect(cards.first()).toBeVisible();
    const perRow = () =>
      cards.evaluateAll((els) => {
        const tops = els.slice(0, 12).map((e) => Math.round(e.getBoundingClientRect().top));
        return tops.filter((t) => t === tops[0]).length;
      });
    if (vp.name === "phone") await expect.poll(perRow).toBe(2);
    if (vp.name === "desktop") await expect.poll(perRow).toBeGreaterThanOrEqual(6);
    await context.close();
  });
}

test("on phones the top bars slide away while scrolling down and come back on the way up", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = patchPage(await context.newPage());
  const errors = trackErrors(page);
  await page.goto("/?view=grid");
  const grid = page.getByTestId("movie-grid");
  await expect(grid.getByTestId(/^movie-card-/).first()).toBeVisible();
  const search = page.getByTestId("search-input");
  const header = visible(page.getByTestId("theme-toggle"));
  await expect(search).toBeInViewport();
  await expect(header).toBeInViewport();

  await test.step("scrolling down hides the header and the search bar, not the tabs", async () => {
    await wheel(page, grid, 900);
    await expect(header).not.toBeInViewport();
    await expect(search).not.toBeInViewport();
    await expect(page.getByTestId("tab-discover")).toBeInViewport();
    await expect.poll(() => grid.evaluate((el) => el.scrollTop)).toBeGreaterThan(600);
    // Once they have finished sliding, nothing of them is left at the top.
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => document.elementFromPoint(195, 1)?.closest("[data-testid=movie-grid]") != null)).toBe(true);
    await page.screenshot({ path: "test-results/responsive-phone-bars-hidden.png" });
  });

  await test.step("a little scrolling up brings them back, and down hides them again", async () => {
    await wheel(page, grid, -120);
    await expect(header).toBeInViewport();
    await expect(search).toBeInViewport();
    await wheel(page, grid, 600);
    await expect(header).not.toBeInViewport();
  });

  await test.step("focusing the search brings it back, and it stays while searching", async () => {
    await search.focus();
    await expect(search).toBeInViewport();
    await wheel(page, grid, 600);
    await page.waitForTimeout(600);
    await expect(search).toBeInViewport();
    await search.blur();
    // (The screen notices the blur a moment later, so a tap on a suggestion still counts.)
    await page.waitForTimeout(300);
    // Up first: without Swipe together and Editor's Choice above them, the first page of films can run out under the scrolling so far, and down needs room.
    await wheel(page, grid, -400);
    await wheel(page, grid, 600);
    await expect(search).not.toBeInViewport();
  });

  await test.step("back at the top, they are in view", async () => {
    await wheel(page, grid, -100_000);
    await expect(header).toBeInViewport();
    await expect(search).toBeInViewport();
  });

  await test.step("other tabs start with their bars in view and hide them the same way", async () => {
    await wheel(page, grid, 900);
    await expect(header).not.toBeInViewport();
    // A shorter screen, so the shorter Together page still has room to scroll.
    await page.setViewportSize({ width: 390, height: 200 });
    await page.getByTestId("tab-together").click();
    const together = page.getByTestId("together-screen");
    await expect(together).toBeVisible();
    // Visited tabs stay mounted underneath, each with its own header: take
    // the one on the Together screen.
    const togetherHeader = together.locator("xpath=ancestor::div[.//header][1]").getByTestId("theme-toggle");
    await expect(togetherHeader).toBeInViewport();
    // (The bars hide only with 320 px left to scroll, so a shorter page takes a shorter screen and a shorter scroll.)
    await wheel(page, together, 80);
    await expect(togetherHeader).not.toBeInViewport();
    await wheel(page, together, -60);
    await expect(togetherHeader).toBeInViewport();
  });
  expect(errors).toEqual([]);
  await context.close();
});

test("bigger screens keep their top bars while scrolling", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = patchPage(await context.newPage());
  await page.goto("/?view=grid");
  const grid = page.getByTestId("movie-grid");
  await expect(grid.getByTestId(/^movie-card-/).first()).toBeVisible();
  await wheel(page, grid, 900);
  // The grid no longer has Swipe together and Editor's Choice above its films, so the first page scrolls less far.
  await expect.poll(() => grid.evaluate((el) => el.scrollTop)).toBeGreaterThan(400);
  await page.waitForTimeout(600);
  await expect(page.getByTestId("search-input")).toBeInViewport();
  await expect(visible(page.getByTestId("theme-toggle"))).toBeInViewport();
  await context.close();
});

test("on phones, pages opened from the tabs hide their header while scrolling down too", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = patchPage(await context.newPage());
  const errors = trackErrors(page);
  // A watchlist long enough to scroll: quick-add the first films on Discover.
  await register(page, uniqueUser("bars"));
  await page.goto("/?view=grid");
  const adds = page.getByTestId("movie-grid").getByTestId(/^quick-add-/);
  for (let i = 0; i < 12; i++) {
    await adds.nth(i).click();
    await expect(adds.nth(i)).toHaveAttribute("aria-label", /is in your lists/);
  }
  await page.setViewportSize({ width: 390, height: 700 });
  const header = visible(page.getByTestId("theme-toggle"));

  await test.step("a movie page", async () => {
    await page.goto("/movie/27205");
    const movie = visible(page.getByTestId("movie-detail"));
    await expect(movie).toBeVisible();
    await expect(header).toBeInViewport();
    await wheel(page, movie, 600);
    await expect(header).not.toBeInViewport();
    await page.waitForTimeout(400);
    await page.screenshot({ path: "test-results/responsive-phone-movie-header-hidden.png" });
    await wheel(page, movie, -100);
    await expect(header).toBeInViewport();
  });

  await test.step("a watchlist", async () => {
    await page.goto("/lists");
    await page.getByTestId("list-card-Watchlist").click();
    await expect(page.getByTestId("list-title")).toHaveText("Watchlist");
    await expect(page.getByTestId(/^list-item-/)).toHaveCount(12);
    const list = visible(page.getByTestId("list-scroll"));
    await expect(header).toBeInViewport();
    await wheel(page, list, 300);
    await expect(header).not.toBeInViewport();
    await wheel(page, list, -100);
    await expect(header).toBeInViewport();
  });

  await test.step("the privacy page", async () => {
    await page.goto("/privacy");
    const privacy = visible(page.getByTestId("privacy-screen"));
    await expect(privacy).toBeVisible();
    await expect(header).toBeInViewport();
    await wheel(page, privacy, 400);
    await expect(header).not.toBeInViewport();
    await wheel(page, privacy, -100);
    await expect(header).toBeInViewport();
  });
  expect(errors).toEqual([]);
  await context.close();
});

test("on a short phone screen, the sign-up form's header slides away too", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 400 } });
  const page = patchPage(await context.newPage());
  await page.goto("/register");
  await expect(page.getByTestId("register-name")).toBeVisible();
  const header = visible(page.getByTestId("theme-toggle"));
  await expect(header).toBeInViewport();
  await page.mouse.move(195, 250);
  await page.mouse.wheel(0, 150);
  await expect(header).not.toBeInViewport();
  await page.mouse.wheel(0, -60);
  await expect(header).toBeInViewport();
  await context.close();
});
