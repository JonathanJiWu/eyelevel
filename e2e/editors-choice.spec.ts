import { devices, type Page } from "@playwright/test";
import { expect, patchPage, test, trackErrors, visible } from "./helpers";

// Nothing is published while these run (the editorial tests run last), so the
// shelf is the built-in lists, in their order.
const FIRST_THREE = ["world-war-ii-in-cinema", "lost-money-won-hearts", "non-english-25"];
const THE_ROOM = 17473;

/** The box of an element, by test id. */
const box = async (page: Page, testId: string) => (await page.getByTestId(testId).boundingBox())!;

test.describe("Editor’s Choice on Discover", () => {
  test("a slim row of three lists that holds its place while it loads", async ({ page }) => {
    const errors = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    // Hold the database back until the films are on screen.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/google.firestore.v1.Firestore/Listen/**", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/?view=grid");
    const firstFilm = page.locator('[data-testid="movie-grid"] [data-testid^="movie-card-"]').first();
    await expect(firstFilm).toBeVisible();
    await expect(page.getByTestId("lens-hidden-gems")).toBeVisible();
    await expect(page.getByTestId("editors-choice-loading")).toBeVisible();
    const before = (await firstFilm.boundingBox())!.y;

    release();
    const picks = page.getByTestId("editors-choice-picks");
    await expect(picks).toBeVisible();
    await expect(page.getByTestId("editors-choice-loading")).toHaveCount(0);
    expect((await firstFilm.boundingBox())!.y).toBe(before);

    // The first three lists on the shelf, side by side across the page.
    await expect(picks.locator('[data-testid^="editors-choice-pick-"]')).toHaveCount(3);
    const boxes = await Promise.all(FIRST_THREE.map((slug) => box(page, `editors-choice-pick-${slug}`)));
    expect(new Set(boxes.map((b) => Math.round(b.y))).size).toBe(1);
    const strip = await box(page, "editors-choice-strip");
    expect(boxes[0].x).toBeCloseTo(strip.x, 0);
    expect(boxes[2].x + boxes[2].width).toBeCloseTo(strip.x + strip.width, 0);
    // Slim: well under the height of the lens row below it.
    expect(strip.height).toBeLessThan(110);
    await expect(page.getByTestId("editors-choice-pick-world-war-ii-in-cinema")).toContainText("World War II in Cinema");
    await expect(page.getByTestId("editors-choice-pick-world-war-ii-in-cinema")).toContainText("69 films");
    await expect(page.getByTestId("editors-choice-all")).toContainText("All 11 lists");
    await page.screenshot({ path: "test-results/editors-choice-strip.png" });

    // It makes way for a lens, and opens its lists.
    await page.getByTestId("lens-hidden-gems").click();
    await expect(page.getByTestId("editors-choice-strip")).toHaveCount(0);
    await page.getByTestId("lens-hidden-gems").click();
    await page.getByTestId("editors-choice-pick-lost-money-won-hearts").click();
    await expect(page).toHaveURL(/\/editors-choice\/lost-money-won-hearts$/);
    await expect(visible(page.getByTestId("editorial-title"))).toHaveText("Lost Money, Won Hearts");
    expect(errors).toEqual([]);
  });

  test("on a phone, two lists one above the other, without sideways scrolling", async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 7"] });
    const page = patchPage(await context.newPage());
    await page.goto("/?view=grid");
    const picks = page.getByTestId("editors-choice-picks");
    await expect(picks.locator('[data-testid^="editors-choice-pick-"]')).toHaveCount(2);
    const [a, b] = await Promise.all(FIRST_THREE.slice(0, 2).map((slug) => box(page, `editors-choice-pick-${slug}`)));
    expect(b.y).toBeGreaterThan(a.y + a.height - 1);
    const strip = await box(page, "editors-choice-strip");
    expect(a.width).toBeCloseTo(strip.width, 0);
    expect(strip.height).toBeLessThan(180);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: "test-results/editors-choice-strip-phone.png" });
    await context.close();
  });

  test("“All lists” opens the shelf: the built-in lists, each with its own page", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/");
    await page.getByTestId("editors-choice-all").click();
    await expect(page).toHaveURL(/\/editors-choice$/);
    const shelf = page.getByTestId("editors-choice-shelf");
    await expect(shelf.locator('[data-testid^="editorial-card-"]')).toHaveCount(11);
    await expect(shelf.locator('[data-testid^="editorial-card-"]').first()).toHaveAttribute("data-testid", "editorial-card-world-war-ii-in-cinema");
    await shelf.getByTestId("editorial-card-so-bad-its-good").click();

    await expect(page).toHaveURL(/\/editors-choice\/so-bad-its-good$/);
    const list = visible(page.getByTestId("editorial-list"));
    await expect(list.getByTestId("editorial-title")).toHaveText("So Bad It’s Good");
    await expect(list.getByTestId("editorial-meta")).toHaveText("19 films");
    await expect(list).toContainText("Editor’s Choice · Gloriously, lovably terrible");
    // One run of films, no chapters.
    await expect(list.getByTestId("editorial-chapters")).toHaveCount(0);
    await list.getByTestId(`editorial-film-${THE_ROOM}`).getByRole("link").first().click();
    await expect(page).toHaveURL(new RegExp(`/movie/${THE_ROOM}$`));
    await expect(visible(page.getByTestId("movie-title"))).toHaveText("The Room");

    // A direct link works too, and an unknown list says so.
    await page.goto("/editors-choice/scarred-us-as-kids");
    await expect(visible(page.getByTestId("editorial-title"))).toHaveText("Scarred Us as Kids");
    await page.goto("/editors-choice/no-such-list");
    await expect(visible(page.getByTestId("editorial-not-found"))).toBeVisible();
    expect(errors).toEqual([]);
  });
});
