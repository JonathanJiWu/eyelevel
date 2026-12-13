import { devices, type Page } from "@playwright/test";
import { expect, patchPage, test, trackErrors } from "./helpers";

const grid = (page: Page) => page.getByTestId("movie-grid");
/** The ids of the films in the grid, in order. */
const gridIds = (page: Page) =>
  grid(page)
    .locator('[data-testid^="movie-card-"]')
    .evaluateAll((cards) => cards.map((card) => Number(card.getAttribute("data-testid")!.replace("movie-card-", ""))));

test.describe("lenses", () => {
  test("with a mouse, arrows scroll the lens row a page at a time and hide at its ends", async ({ page }) => {
    const errors = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");
    await expect(page.getByTestId("lens-hidden-gems")).toBeVisible();
    const row = page.getByTestId("lenses");
    const back = page.getByTestId("lenses-back");
    const forward = page.getByTestId("lenses-forward");
    const scrolled = () => row.evaluate((el) => el.scrollLeft);
    const width = await row.evaluate((el) => el.clientWidth);

    // At the start there is nothing to go back to.
    await expect(forward).toBeVisible();
    await expect(back).toHaveCount(0);
    await expect(page.getByTestId("lens-slow-burn")).not.toBeInViewport();

    // A page forward, keeping the last lens of the page in view.
    await forward.click();
    await expect.poll(scrolled).toBeGreaterThan(width / 2);
    await expect.poll(scrolled).toBeLessThan(width);
    await expect(back).toBeVisible();

    // At the end there is nothing more. (The row's own scrollTo is React Native's, so set scrollLeft.)
    await row.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    await expect(forward).toHaveCount(0);
    await expect(page.getByTestId("lens-slow-burn")).toBeInViewport();
    const end = await scrolled();
    await back.click();
    await expect.poll(scrolled).toBeLessThan(end - width / 2);
    await expect(forward).toBeVisible();

    // Back at the start, the back arrow goes again.
    await row.evaluate((el) => {
      el.scrollLeft = 0;
    });
    await expect(back).toHaveCount(0);
    await expect(page.getByTestId("lens-hidden-gems")).toBeInViewport();
    expect(errors).toEqual([]);
  });

  test("the films don't move when the lenses arrive after them", async ({ page }) => {
    // Hold the lenses back until the films are on screen.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/lenses", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/");
    await expect(grid(page).locator('[data-testid^="movie-card-"]').first()).toBeVisible();
    await expect(page.getByTestId("lenses-loading")).toBeVisible();
    // How far below the top of the lens row the first film is, measured in one
    // go, so nothing that appears above the row (Editor's Choice) matters.
    const filmBelow = (row: string) =>
      page.evaluate((rowTestId) => {
        const top = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().top;
        return top('[data-testid="movie-grid"] [data-testid^="movie-card-"]') - top(`[data-testid="${rowTestId}"]`);
      }, row);
    const before = await filmBelow("lenses-loading");

    release();
    await expect(page.getByTestId("lens-hidden-gems")).toBeVisible();
    await expect(page.getByTestId("lenses-loading")).toHaveCount(0);
    expect(await filmBelow("lens-row")).toBe(before);
  });

  test("phones swipe the lens row instead: no arrows", async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 7"] });
    const page = patchPage(await context.newPage());
    await page.goto("/");
    await expect(page.getByTestId("lens-hidden-gems")).toBeVisible();
    expect(await page.evaluate(() => matchMedia("(any-hover: hover) and (any-pointer: fine)").matches)).toBe(false);
    await expect(page.getByTestId("lenses-forward")).toHaveCount(0);
    await expect(page.getByTestId("lenses-back")).toHaveCount(0);
    await context.close();
  });

  test("a collection shows its hand-picked films in its own order, and other filters narrow it", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/");
    // Off screen to the right at first: clicking scrolls it into view.
    await page.getByTestId("lens-non-english-25").click();
    await expect(page).toHaveURL(/collection=non-english-25/);
    await expect(page.getByRole("heading", { name: "The non-English 25" })).toBeVisible();
    // The blurb, on the lens and under the heading.
    await expect(page.getByText("Essential world cinema, from M to Parasite")).toHaveCount(2);
    await expect(page.getByTestId("lens-non-english-25")).toHaveAttribute("aria-selected", "true");
    // The collection's order (the films this TMDB has): Bicycle Thieves, Tokyo Story, Seven Samurai,
    // The 400 Blows, Breathless, In the Mood for Love, City of God, Parasite.
    await expect.poll(() => gridIds(page)).toEqual([5156, 18148, 346, 147, 269, 843, 598, 496243]);
    await expect(page.getByTestId("result-count")).toHaveText("8 films");
    await expect(page.getByTestId("end-of-results")).toBeVisible();

    // Narrow it down in the filter sheet, where the collection is chosen too.
    await page.getByTestId("open-filters").click();
    const sheet = page.getByTestId("filter-sheet");
    await expect(sheet.getByTestId("collection-non-english-25")).toHaveAttribute("aria-checked", "true");
    await sheet.getByTestId("language-ja").click();
    await sheet.getByTestId("filters-apply").click();
    await expect(page).toHaveURL(/language=ja/);
    await expect(page.getByRole("heading", { name: "The non-English 25" })).toBeVisible();
    await expect.poll(() => gridIds(page)).toEqual([18148, 346]);

    // The chip removes the collection and keeps the other filters.
    await page.getByRole("button", { name: "Remove filter The non-English 25" }).click();
    await expect(page).not.toHaveURL(/collection=/);
    await expect(page).toHaveURL(/language=ja/);
    await expect(page.getByRole("heading", { name: "The non-English 25" })).toHaveCount(0);

    // A shared link opens the collection, sorted as asked.
    await page.goto("/?collection=non-english-25&sort=title");
    await expect(page.getByRole("heading", { name: "The non-English 25" })).toBeVisible();
    await expect.poll(() => gridIds(page)).toEqual([5156, 269, 598, 843, 496243, 346, 147, 18148]);
    expect(errors).toEqual([]);
  });

  test("“The internet hated it” finds well-known films voters scored 4.5 or less", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/");
    await page.getByTestId("lens-internet-hated-it").click();
    await expect(page.getByRole("heading", { name: "The internet hated it" })).toBeVisible();
    const chips = page.getByTestId("active-filters");
    await expect(chips).toContainText("Score 4.5 or less");
    await expect(chips).toContainText("1k+ votes");
    await expect(grid(page).locator('[data-testid^="movie-card-"]').first()).toBeVisible();
    expect(errors).toEqual([]);
  });
});
