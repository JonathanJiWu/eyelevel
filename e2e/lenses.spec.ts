import { devices, type Page } from "@playwright/test";
import { expect, patchPage, test, trackErrors, visible } from "./helpers";

const grid = (page: Page) => page.getByTestId("movie-grid");

test.describe("lenses", () => {
  test("with a mouse, arrows scroll the lens row a page at a time and hide at its ends", async ({ page }) => {
    const errors = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/?view=grid");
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
    await page.goto("/?view=grid");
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

  test("in the grid, lenses are the same one-line pills as over the cards, and the heading is the lens's title", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?view=grid");
    const pill = page.getByTestId("lens-hidden-gems");
    await expect(pill).toBeVisible();
    // LensRow's compact height, one line, no number and no blurb in it.
    expect(Math.round((await pill.boundingBox())!.height)).toBe(36);
    await expect(pill).not.toContainText("No. 01");
    await expect(page.getByTestId("lens-row")).not.toContainText("No. ");
    await expect(page.getByTestId("lens-row").getByText("Lenses", { exact: true })).toHaveCount(0);
    await pill.click();
    await expect(page.getByTestId("discover-title")).toHaveText("Hidden gems");
    await expect(page.getByTestId("discover-eyebrow")).toHaveCount(0);
    await expect(page.getByTestId("discover-note")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("phones swipe the lens row instead: no arrows", async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 7"] });
    const page = patchPage(await context.newPage());
    await page.goto("/?view=grid");
    await expect(page.getByTestId("lens-hidden-gems")).toBeVisible();
    expect(await page.evaluate(() => matchMedia("(any-hover: hover) and (any-pointer: fine)").matches)).toBe(false);
    await expect(page.getByTestId("lenses-forward")).toHaveCount(0);
    await expect(page.getByTestId("lenses-back")).toHaveCount(0);
    await context.close();
  });

  test("hand-picked lists are Editor’s Choice lists, not lenses or filters", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?view=grid");
    await expect(page.getByTestId("lens-hidden-gems")).toBeVisible();
    await expect(page.getByTestId("lens-internet-hated-it")).toHaveCount(1);
    await expect(page.getByTestId("lens-so-bad-its-good")).toHaveCount(0);
    await expect(page.getByTestId("lens-non-english-25")).toHaveCount(0);
    await page.getByTestId("open-filters").click();
    await expect(page.getByTestId("filter-sheet")).toBeVisible();
    await expect(page.getByTestId("collection-any")).toHaveCount(0);
    // A link from when they were a Discover filter opens the list.
    await page.goto("/?collection=non-english-25&sort=title");
    await expect(page).toHaveURL(/\/editors-choice\/non-english-25$/);
    await expect(visible(page.getByTestId("editorial-list")).getByTestId("editorial-title")).toHaveText("The Non-English 25");
    expect(errors).toEqual([]);
  });

  test("“The internet hated it” finds well-known films voters scored 4.5 or less", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?view=grid");
    await page.getByTestId("lens-internet-hated-it").click();
    await expect(page.getByRole("heading", { name: "The internet hated it" })).toBeVisible();
    const chips = page.getByTestId("active-filters");
    await expect(chips).toContainText("Score 4.5 or less");
    await expect(chips).toContainText("1k+ votes");
    await expect(grid(page).locator('[data-testid^="movie-card-"]').first()).toBeVisible();
    expect(errors).toEqual([]);
  });
});
