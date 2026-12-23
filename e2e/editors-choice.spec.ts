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
    // Hold the database back until the lists would arrive.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/google.firestore.v1.Firestore/Listen/**", async (route) => {
      await held;
      await route.continue();
    });
    // The strip is on the cards view, the front page.
    await page.goto("/");
    await expect(page.getByTestId("lens-hidden-gems")).toBeVisible();
    await expect(page.getByTestId("editors-choice-loading")).toBeVisible();
    const loading = await box(page, "editors-choice-strip");
    const above = (await box(page, "editors-choice-loading")).y;

    release();
    const picks = page.getByTestId("editors-choice-picks");
    await expect(picks).toBeVisible();
    await expect(page.getByTestId("editors-choice-loading")).toHaveCount(0);
    // The same height loading and loaded, so nothing below it moves.
    expect((await box(page, "editors-choice-strip")).height).toBe(loading.height);
    expect((await box(page, "editors-choice-picks")).y).toBe(above);

    // The first three lists on the shelf, side by side across the page.
    await expect(picks.locator('[data-testid^="editors-choice-pick-"]')).toHaveCount(3);
    const boxes = await Promise.all(FIRST_THREE.map((slug) => box(page, `editors-choice-pick-${slug}`)));
    expect(new Set(boxes.map((b) => Math.round(b.y))).size).toBe(1);
    const strip = await box(page, "editors-choice-strip");
    expect(boxes[0].x).toBeCloseTo(strip.x, 0);
    expect(boxes[2].x + boxes[2].width).toBeCloseTo(strip.x + strip.width, 0);
    // Slim: a 44 px section heading row with its link, and the picks.
    expect(strip.height).toBeLessThan(130);
    // The heading is a section heading; its link is a 44 px target.
    await expect(page.getByTestId("editors-choice-strip").getByRole("heading", { name: "Editor’s Choice" })).toBeVisible();
    expect((await box(page, "editors-choice-all")).height).toBeGreaterThanOrEqual(44);
    // One card look: radius 8, a 1 px border, no shadow.
    const pick = page.getByTestId("editors-choice-pick-world-war-ii-in-cinema");
    await expect(pick).toHaveCSS("border-top-left-radius", "8px");
    await expect(pick).toHaveCSS("border-top-width", "1px");
    await expect(pick).toHaveCSS("box-shadow", "none");
    await expect(pick).toContainText("World War II in Cinema");
    await expect(pick).toContainText("69 films");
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

  test("Swipe together's pitch never runs into its buttons, at 600 and 640 px", async ({ page }) => {
    for (const width of [600, 640]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      const pitch = page.getByTestId("swipe-hero").getByText(/Swipe through the same ten films/);
      await expect(pitch).toBeVisible();
      // The text's own extent (a Range over it), not the element's fixed-height box: overflowing text doesn't change the box.
      const textBottom = await pitch.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect().bottom;
      });
      const start = (await page.getByTestId("swipe-hero-start").boundingBox())!;
      expect(textBottom, `the pitch's last line ends above Start swiping at ${width} px`).toBeLessThanOrEqual(start.y);
    }
  });

  test("the grid opens on films: no Editor’s Choice strip and no Swipe together card", async ({ page }) => {
    await page.goto("/?view=grid");
    await expect(page.locator('[data-testid="movie-grid"] [data-testid^="movie-card-"]').first()).toBeVisible();
    await expect(page.getByTestId("editors-choice-strip")).toHaveCount(0);
    await expect(page.getByTestId("swipe-hero")).toHaveCount(0);
  });

  test("on a phone, two lists one above the other, without sideways scrolling", async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 7"] });
    const page = patchPage(await context.newPage());
    await page.goto("/");
    const picks = page.getByTestId("editors-choice-picks");
    await expect(picks.locator('[data-testid^="editors-choice-pick-"]')).toHaveCount(2);
    const [a, b] = await Promise.all(FIRST_THREE.slice(0, 2).map((slug) => box(page, `editors-choice-pick-${slug}`)));
    expect(b.y).toBeGreaterThan(a.y + a.height - 1);
    const strip = await box(page, "editors-choice-strip");
    expect(a.width).toBeCloseTo(strip.width, 0);
    expect(strip.height).toBeLessThan(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: "test-results/editors-choice-strip-phone.png" });
    await context.close();
  });

  test("“All lists” opens the shelf: the built-in lists, each with its own page", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/");
    await page.getByTestId("editors-choice-all").click();
    await expect(page).toHaveURL(/\/editors-choice$/);
    // The head: the title, and the tagline under it (no icon eyebrow over it).
    await expect(page.getByRole("heading", { name: "Editor’s Choice", level: 1 })).toBeVisible();
    await expect(page.getByTestId("editors-choice-tagline")).toHaveText("Programmed, not recommended");
    await expect(page.getByText("Histories, canons")).toHaveCount(0);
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
