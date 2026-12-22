/**
 * Discover's cards: films one at a time, right to save, left to skip, Undo for
 * a wrong swipe, and the switch between the cards and the grid.
 */
import type { Page } from "@playwright/test";
import { expect, register, test, toast, trackErrors, uniqueUser, visible } from "./helpers";
import { drag, escapeRegExp } from "./swipe-helpers";

const HOME = /:\d+\/$/;
const INTERSTELLAR = 157336;

const card = (page: Page) => visible(page.getByTestId("explore-card"));
const topTitle = (page: Page) => card(page).getByTestId("explore-card-title");

/** Swipes the top card off with a button and waits for the next one (or the end); returns its title. */
async function swipe(page: Page, button: "explore-like" | "explore-pass") {
  const title = await topTitle(page).innerText();
  await visible(page.getByTestId(button)).click();
  await expect(topTitle(page).filter({ hasText: new RegExp(`^${escapeRegExp(title)}$`) })).toHaveCount(0);
  return title;
}

/** The Watchlist's count on My Lists, opened from the tab (no reload, so saves still on their way arrive). */
async function watchlistCount(page: Page) {
  await visible(page.getByTestId("tab-lists")).click();
  return visible(page.getByTestId("list-card-Watchlist"));
}

test("Discover opens on swipe cards: right saves to your watchlist, left skips for good, and Undo takes back a wrong swipe", async ({ page }) => {
  test.setTimeout(150_000);
  const errors = trackErrors(page);
  await register(page, uniqueUser("explore"));
  await page.goto("/");
  await expect(visible(page.getByTestId("discover-cards"))).toBeVisible();
  await expect(page.getByTestId("discover-view-cards")).toHaveAttribute("aria-checked", "true");
  await expect(visible(page.getByTestId("explore-note"))).toContainText("Right adds a film to Watchlist");

  // Right (the button) saves the first film; a drag to the left skips the second.
  await swipe(page, "explore-like");
  const second = await topTitle(page).innerText();
  await drag(page, card(page), -220);
  await expect(topTitle(page)).not.toHaveText(second);
  const third = await topTitle(page).innerText();

  // Undo brings the skipped film back on top; the keys work too.
  await visible(page.getByTestId("explore-undo")).click();
  await expect(topTitle(page)).toHaveText(second);
  await page.keyboard.press("ArrowLeft");
  await expect(topTitle(page)).toHaveText(third);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(topTitle(page)).toHaveText(second);
  // Arrows with Shift, Alt, ⌘ or Ctrl are the browser's, not swipes.
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(topTitle(page)).toHaveText(second);
  // A drag to the right saves it after all.
  await drag(page, card(page), 220);
  await expect(topTitle(page)).toHaveText(third);
  await expect(await watchlistCount(page)).toContainText("2 movies");

  // Saved and skipped films don't come back, even after a reload.
  await visible(page.getByTestId("tab-discover")).click();
  await expect(topTitle(page)).toHaveText(third);
  await swipe(page, "explore-pass");
  const fourth = await topTitle(page).innerText();
  await page.reload();
  await expect(topTitle(page)).toHaveText(fourth);

  // Undoing a save takes the film off the watchlist again.
  await swipe(page, "explore-like");
  await visible(page.getByTestId("explore-undo")).click();
  await expect(topTitle(page)).toHaveText(fourth);
  await expect(await watchlistCount(page)).toContainText("2 movies");

  // A tap on the card opens the film's page.
  await visible(page.getByTestId("tab-discover")).click();
  await card(page).click();
  await expect(page).toHaveURL(/\/movie\/\d+$/);
  await expect(visible(page.getByTestId("movie-title"))).toHaveText(fourth);
  expect(errors).toEqual([]);
});

test("a click on the card opens the film, a short drag and back doesn't, Enter does, and the Trailer button plays its trailer", async ({ page, context }) => {
  await context.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Player</title>" }));
  await context.route("https://www.youtube.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>YouTube</title>" }));
  const errors = trackErrors(page);
  await page.goto("/");
  await expect(topTitle(page)).toBeVisible();
  const title = await topTitle(page).innerText();

  // A drag of 60 px and back is not a tap.
  const box = (await card(page).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 6 });
  await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  await expect(page).toHaveURL(HOME);
  await expect(topTitle(page)).toHaveText(title);

  // A press that wobbles a few pixels (under 10) before it lifts is still a tap; the card is back in place afterwards.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 6, y + 4, { steps: 3 });
  await page.mouse.up();
  await expect(page).toHaveURL(/\/movie\/\d+$/);
  await page.goBack();
  await expect(page).toHaveURL(HOME);
  await expect
    .poll(async () => {
      const now = (await card(page).boundingBox())!;
      return Math.max(Math.abs(now.x - box.x), Math.abs(now.y - box.y));
    })
    .toBeLessThan(0.5);
  await expect(topTitle(page)).toHaveText(title);

  // The Trailer button opens the layer for the top film, which Close dismisses.
  await visible(page.getByTestId("explore-trailer")).click();
  await expect(page.getByTestId("trailer-layer")).toBeVisible();
  await expect(page.getByTestId("trailer-layer")).toContainText(title);
  await page.getByTestId("trailer-close").click();
  await expect(page.getByTestId("trailer-layer")).toHaveCount(0);
  await expect(page).toHaveURL(HOME);

  // A click on the middle of the card opens the film's page (the top film's id).
  await card(page).click();
  await expect(page).toHaveURL(/\/movie\/\d+$/);
  await expect(visible(page.getByTestId("movie-title"))).toHaveText(title);
  await page.goBack();
  await expect(page).toHaveURL(HOME);

  // Enter on the focused card does the same.
  await expect(topTitle(page)).toHaveText(title);
  await card(page).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/movie\/\d+$/);
  await expect(visible(page.getByTestId("movie-title"))).toHaveText(title);
  expect(errors).toEqual([]);
});

test("signed out, films swiped right wait on this device, and go on your watchlist when you sign in", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await page.goto("/");
  await expect(visible(page.getByTestId("explore-signed-out"))).toContainText("Right keeps a film on this device");
  const kept = await swipe(page, "explore-like");
  await expect(visible(page.getByTestId("explore-signed-out"))).toContainText("1 film kept on this device");
  // Still there after a reload.
  await page.reload();
  await expect(visible(page.getByTestId("explore-signed-out"))).toContainText("1 film kept on this device");
  await expect(topTitle(page)).not.toHaveText(kept);

  // The deck's Sign in returns to Discover afterwards.
  await visible(page.getByTestId("explore-sign-in")).click();
  await expect(page).toHaveURL(/\/login\?redirect=(%2F|\/)$/);

  await register(page, uniqueUser("later"), { redirect: "/" });
  await expect(toast(page)).toContainText("Saved the film you swiped right on to Watchlist");
  // (The line about swiping went with the first swipe; the way to your lists stays.)
  await expect(visible(page.getByTestId("explore-my-lists"))).toBeVisible();
  await expect(page.getByTestId("explore-note")).toHaveCount(0);
  await expect(await watchlistCount(page)).toContainText("1 movie");
  expect(errors).toEqual([]);
});

test("Undo is for the swipes on screen: a lens starts afresh", async ({ page }) => {
  await page.goto("/");
  await swipe(page, "explore-pass");
  const undo = visible(page.getByTestId("explore-undo"));
  await expect(undo).toBeEnabled();
  await visible(page.getByTestId("lens-hidden-gems")).click();
  await expect(card(page)).toBeVisible();
  await expect(undo).toBeDisabled();
});

test("tapping Discover again switches between the cards and the grid", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  const tab = visible(page.getByTestId("tab-discover"));
  await tab.click();
  await expect(visible(page.getByTestId("movie-grid"))).toBeVisible();
  await expect(page).toHaveURL(/\/\?view=grid$/);
  await expect(page.getByTestId("discover-view-grid")).toHaveAttribute("aria-checked", "true");
  await tab.click();
  await expect(card(page)).toBeVisible();
  await expect(page).toHaveURL(HOME);

  // The switch beside the search box does the same, and another tab and back keeps it.
  await page.getByTestId("discover-view-grid").click();
  await expect(visible(page.getByTestId("movie-grid"))).toBeVisible();
  await visible(page.getByTestId("tab-together")).click();
  await tab.click();
  await expect(visible(page.getByTestId("movie-grid"))).toBeVisible();

  // The search field is under the cards; tapping it opens the grid (see below), where a search lists
  // its results. Cleared, the grid stays until the switch goes back to the cards.
  await page.getByTestId("discover-view-cards").click();
  await expect(card(page)).toBeVisible();
  await visible(page.getByTestId("search-input")).click();
  await expect(visible(page.getByTestId("movie-grid"))).toBeVisible();
  const search = visible(page.getByTestId("search-input"));
  await search.fill("interstellar");
  await expect(visible(page.getByTestId("movie-grid")).getByTestId(`movie-card-${INTERSTELLAR}`)).toBeVisible();
  await search.fill("");
  await expect(visible(page.getByTestId("movie-grid"))).toBeVisible();
  await page.getByTestId("discover-view-cards").click();
  await expect(card(page)).toBeVisible();

  // The logo starts over on the cards.
  await page.getByTestId("discover-view-grid").click();
  await expect(visible(page.getByTestId("movie-grid"))).toBeVisible();
  // (Each tab visited keeps its header; any of them does it.)
  await visible(page.getByTestId("header-home")).first().click();
  await expect(card(page)).toBeVisible();
  await expect(page).toHaveURL(HOME);

  // A film's links open Discover as a grid to browse.
  await page.goto("/movie/27205");
  await visible(page.getByTestId("movie-genre-878")).click();
  await expect(page).toHaveURL(/\/\?genres=878&view=grid$/);
  await expect(visible(page.getByTestId("movie-grid"))).toBeVisible();
  expect(errors).toEqual([]);
});

test("at the end of the cards: bring back the films you skipped, or browse the grid", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  // Five films from 2010.
  await page.goto("/?yearFrom=2010&yearTo=2010");
  await expect(card(page)).toBeVisible();
  const skipped: string[] = [];
  for (let i = 0; i < 5; i++) skipped.push(await swipe(page, "explore-pass"));
  const done = visible(page.getByTestId("explore-done"));
  await expect(done).toContainText("You've been through them all");
  expect(skipped).toContain("Inception");
  // A wrong swipe on the last card can still be taken back.
  await visible(page.getByTestId("explore-undo-last")).click();
  await expect(topTitle(page)).toHaveText(skipped[4]);
  await swipe(page, "explore-pass");
  await expect(done).toBeVisible();

  await visible(page.getByTestId("explore-restore")).click();
  await expect(topTitle(page)).toHaveText(skipped[0]);
  await swipe(page, "explore-like");
  for (let i = 1; i < 5; i++) await swipe(page, "explore-pass");
  await expect(done).toBeVisible();
  await visible(page.getByTestId("explore-show-grid")).click();
  // The grid shows every film, skipped or not.
  const grid = visible(page.getByTestId("movie-grid"));
  await expect(grid.getByTestId(/^movie-card-\d+$/)).toHaveCount(5);
  await expect(page).toHaveURL(/view=grid/);
  expect(errors).toEqual([]);
});

test("the search field and Filters sit under the cards; tapping the field shows the grid with the field at the top, focused, and typing searches", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  const pass = (await visible(page.getByTestId("explore-pass")).boundingBox())!;
  const field = (await visible(page.getByTestId("search-input")).boundingBox())!;
  const filters = (await visible(page.getByTestId("open-filters")).boundingBox())!;
  const hero = (await visible(page.getByTestId("swipe-hero")).boundingBox())!;
  expect(field.y, "the field is under the buttons").toBeGreaterThanOrEqual(pass.y + pass.height);
  expect(filters.y, "Filters is under the buttons").toBeGreaterThanOrEqual(pass.y + pass.height);
  expect(field.y + field.height, "the field is above the hero").toBeLessThanOrEqual(hero.y);
  expect(filters.y + filters.height, "Filters is above the hero").toBeLessThanOrEqual(hero.y);

  // Tapping the field shows the grid, and the field is at its top with the cursor in it.
  await visible(page.getByTestId("search-input")).click();
  await expect(visible(page.getByTestId("movie-grid"))).toBeVisible();
  await expect(page).toHaveURL(/view=grid/);
  const top = visible(page.getByTestId("search-input"));
  await expect(top).toBeFocused();
  expect((await top.boundingBox())!.y, "the field is at the top of the page").toBeLessThan(150);
  await page.keyboard.type("inception");
  await expect(visible(page.getByTestId("movie-grid")).getByTestId("movie-card-27205")).toBeVisible();
  await expect(page).toHaveURL(/q=inception/);
  expect(errors).toEqual([]);
});

test("the line about swiping goes after the first swipe, also after a reload; what you've kept and the way on stay", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await page.goto("/");
  const hint = page.getByText("Right keeps a film on this device until you sign in. Left skips it.");
  await expect(visible(hint)).toBeVisible();
  // A skip counts as a swipe too, and Sign in stays with nothing kept yet.
  await swipe(page, "explore-pass");
  await expect(hint).toHaveCount(0);
  await expect(visible(page.getByTestId("explore-sign-in"))).toBeVisible();
  await swipe(page, "explore-like");
  await expect(hint).toHaveCount(0);
  await expect(visible(page.getByTestId("explore-signed-out"))).toContainText("1 film kept on this device");
  await expect(visible(page.getByTestId("explore-sign-in"))).toBeVisible();
  await page.reload();
  await expect(card(page)).toBeVisible();
  await expect(visible(page.getByTestId("explore-signed-out"))).toContainText("1 film kept on this device");
  await expect(hint).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("signed in, the line goes after the first swipe and My lists stays", async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, uniqueUser("hint"));
  await page.goto("/");
  await expect(visible(page.getByTestId("explore-note"))).toContainText("Right adds a film to Watchlist");
  await expect(visible(page.getByTestId("explore-my-lists"))).toBeVisible();
  await swipe(page, "explore-pass");
  await expect(page.getByTestId("explore-note")).toHaveCount(0);
  await expect(visible(page.getByTestId("explore-my-lists"))).toBeVisible();
});
