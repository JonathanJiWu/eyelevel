/**
 * The shared parts of the declutter: one set of buttons, chips, segments and
 * fields at touch size, with edges that can be seen; the trailer layer, dark
 * in both themes; the page's column; and the frozen row over Discover's cards,
 * which keeps the parts it had.
 */
import type { Locator } from "@playwright/test";
import glyphs from "../src/components/ui/iconGlyphs.json";
import { expect, patchPage, test, trackErrors, visible } from "./helpers";

/** The icon font draws each icon as a character: this is the check. */
const CHECK = String.fromCodePoint(glyphs.check);
const INCEPTION = 27205;
/** The mock TMDB lists trailers for films with even ids. */
const MATRIX_RELOADED = 604;

test.use({ colorScheme: "dark", viewport: { width: 1280, height: 860 } });

const size = async (locator: Locator) => {
  const box = (await locator.boundingBox())!;
  return { width: box.width, height: box.height };
};

test("shared parts: Main 48, Secondary 44, icon buttons and chips 44 with a check when selected, inputs with a 3:1 edge", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/login");
  expect((await size(page.getByTestId("login-submit"))).height, "Sign in (Main)").toBe(48);
  // The field's edge: borderStrong, 3:1 on the page (the input sits inside the bordered field).
  await expect(page.getByTestId("login-email").locator("..")).toHaveCSS("border-top-color", "rgb(107, 98, 87)");
  expect(await size(visible(page.getByTestId("theme-toggle"))), "the theme toggle").toEqual({ width: 44, height: 44 });

  await page.goto("/?view=grid");
  await visible(page.getByTestId("open-filters")).click();
  const sheet = page.getByTestId("filter-sheet");
  await expect(sheet).toBeVisible();
  expect((await size(sheet.getByTestId("filters-apply"))).height, "Show results (Main)").toBe(48);
  expect((await size(sheet.getByTestId("filters-reset"))).height, "Reset (Secondary)").toBe(44);
  // Centred on one line: Reset (44) sits in the middle of Show results (48).
  const apply = (await sheet.getByTestId("filters-apply").boundingBox())!;
  const reset = (await sheet.getByTestId("filters-reset").boundingBox())!;
  expect(reset.y + reset.height / 2, "Reset and Show results share a centre line").toBeCloseTo(apply.y + apply.height / 2, 0);
  const chosen = sheet.getByTestId("sort-relevance");
  expect((await size(chosen)).height, "a chip").toBeGreaterThanOrEqual(44);
  await expect(chosen).toHaveAttribute("aria-checked", "true");
  await expect(chosen).toContainText(CHECK);
  const other = sheet.getByTestId("sort-popularity");
  await expect(other).toHaveAttribute("aria-checked", "false");
  await expect(other).not.toContainText(CHECK);
  expect(await size(sheet.getByRole("button", { name: "Close", exact: true })), "the sheet's Close").toEqual({ width: 44, height: 44 });
  expect(errors).toEqual([]);
});

test("segments look like chips: 44 high, the chosen one with a check, which isn't read out as part of its name", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/login");
  const appearance = visible(page.getByTestId("theme-mode"));
  const chosen = appearance.getByRole("tab", { name: "System", exact: true });
  await expect(chosen).toHaveAttribute("aria-selected", "true");
  await expect(chosen).toContainText(CHECK);
  expect((await size(chosen)).height).toBe(44);
  const other = appearance.getByRole("tab", { name: "Dark", exact: true });
  await expect(other).not.toContainText(CHECK);
  await other.click();
  await expect(appearance.getByRole("tab", { name: "Dark", exact: true })).toHaveAttribute("aria-selected", "true");
  expect(errors).toEqual([]);
});

test("the frozen row over the cards keeps its parts; the grid's search bar has the new ones and lines up with the grid", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/");
  const cards = visible(page.getByTestId("discover-cards"));
  await expect(cards.getByTestId("explore-card")).toBeVisible();
  expect((await size(cards.getByTestId("open-filters"))).height, "Filters over the cards, as before the declutter").toBe(42);

  await page.goto("/?view=grid");
  const firstFilm = visible(page.getByTestId("movie-grid")).getByTestId(/^movie-card-\d+$/).first();
  await expect(firstFilm).toBeVisible();
  const filters = visible(page.getByTestId("open-filters"));
  expect((await size(filters)).height, "Filters in the grid (Secondary)").toBe(44);
  const field = visible(page.getByTestId("search-input")).locator("..");
  expect((await size(field)).height, "the search field").toBeGreaterThanOrEqual(44);
  // The bar keeps the grid's 16 px edge on a computer, so the field starts over the first film.
  expect((await field.boundingBox())!.x).toBeCloseTo((await firstFilm.boundingBox())!.x, 0);
  expect(errors).toEqual([]);
});

test("the trailer layer is dark in both themes, and so are its buttons: in the light theme its Secondary is light on dark", async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: "light", viewport: { width: 1280, height: 860 } });
  // No real YouTube (the tests run offline): an empty page stands in for its player.
  await context.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Player</title>" }));
  const page = patchPage(await context.newPage());
  const errors = trackErrors(page);
  await page.goto(`/movie/${MATRIX_RELOADED}`);
  await page.getByRole("button", { name: "Watch trailer" }).click();
  const watch = page.getByTestId("trailer-watch-youtube");
  await expect(watch).toBeVisible();
  // The dark theme's Secondary: textStrong text and a borderStrong edge.
  await expect(watch.getByText("Watch on YouTube")).toHaveCSS("color", "rgb(246, 240, 228)");
  await expect(watch).toHaveCSS("border-top-color", "rgb(107, 98, 87)");
  expect(errors).toEqual([]);
  await context.close();
});

test("on a computer a page's column is 1200 px less a 16 px edge each side, and the page sizes from it: More like this is six films to a row", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto(`/movie/${INCEPTION}`);
  const films = visible(page.getByTestId(/^movie-card-\d+$/));
  await expect(films.nth(5)).toBeVisible();
  const row = films.first().locator("..");
  const rowBox = (await row.boundingBox())!;
  expect(rowBox.width, "the page's column").toBe(1168);
  const boxes = await Promise.all([0, 1, 2, 3, 4, 5].map(async (i) => (await films.nth(i).boundingBox())!));
  expect(new Set(boxes.map((box) => Math.round(box.y))).size, "the first six films share a row").toBe(1);
  expect(boxes[0].x).toBeCloseTo(rowBox.x, 0);
  // Tiles are whole pixels (floor), so up to 5 px of the 1168 is left at the end of the row.
  expect(rowBox.x + rowBox.width - (boxes[5].x + boxes[5].width)).toBeLessThan(6);
  expect(errors).toEqual([]);
});
