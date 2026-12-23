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
  // The line explaining the cards went with the first swipe, and this device remembers that.
  await expect(visible(page.getByTestId("explore-my-lists"))).toBeVisible();
  await expect(page.getByTestId("explore-note")).toHaveCount(0);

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

  // The search is under the cards; tapping it opens the grid (see below), where a search lists
  // its results. Cleared, the grid stays until the switch goes back to the cards.
  await page.getByTestId("discover-view-cards").click();
  await expect(card(page)).toBeVisible();
  await visible(page.getByTestId("open-search")).click();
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
  // (Over the cards the field is a button that looks like it, Search movies.)
  const search = visible(page.getByRole("button", { name: "Search movies", exact: true }));
  await expect(search).toHaveAttribute("data-testid", "open-search");
  const field = (await search.boundingBox())!;
  const filters = (await visible(page.getByTestId("open-filters")).boundingBox())!;
  const hero = (await visible(page.getByTestId("swipe-hero")).boundingBox())!;
  expect(field.y, "the field is under the buttons").toBeGreaterThanOrEqual(pass.y + pass.height);
  expect(filters.y, "Filters is under the buttons").toBeGreaterThanOrEqual(pass.y + pass.height);
  expect(field.y + field.height, "the field is above the hero").toBeLessThanOrEqual(hero.y);
  expect(filters.y + filters.height, "Filters is above the hero").toBeLessThanOrEqual(hero.y);

  // Tapping the field shows the grid, and the field is at its top with the cursor in it.
  await search.click();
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

test("with the keyboard, Tab onto the cards' Search movies stays on the cards and goes on to the switch and Filters; Enter or Space on it opens the grid with the field at the top, focused", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await page.goto("/");
  await expect(topTitle(page)).toBeVisible();
  const title = await topTitle(page).innerText();
  /** What has the keyboard's focus: its name, and its test id (or the nearest one round it). */
  const focused = () =>
    page.evaluate(() => {
      const element = document.activeElement;
      return { name: element?.getAttribute("aria-label") ?? null, testID: element?.closest("[data-testid]")?.getAttribute("data-testid") ?? null };
    });
  const tabUntil = async (key: "Tab" | "Shift+Tab", reached: (now: { name: string | null; testID: string | null }) => boolean, most: number) => {
    for (let i = 0; i < most && !reached(await focused()); i++) await page.keyboard.press(key);
    return focused();
  };

  // From the card, through the deck's buttons, to the search under them.
  await card(page).focus();
  expect((await tabUntil("Tab", (now) => now.name === "Search movies", 12)).name, "Tab reaches Search movies").toBe("Search movies");
  // Focus alone changes nothing (WCAG 3.2.1): still the cards, at the same address, with the same film on top.
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(HOME);
  await expect(topTitle(page)).toHaveText(title);

  // The next Tab reaches the cards/grid switch, and Filters after it.
  await page.keyboard.press("Tab");
  expect((await focused()).testID, "the next Tab reaches the switch").toMatch(/^discover-view-(cards|grid)$/);
  expect((await tabUntil("Tab", (now) => now.testID === "open-filters", 3)).testID, "then Filters").toBe("open-filters");
  await expect(page).toHaveURL(HOME);
  await expect(topTitle(page)).toHaveText(title);

  // Back to it, and Enter opens the grid, where the real field is at the top with the cursor in it.
  expect((await tabUntil("Shift+Tab", (now) => now.name === "Search movies", 4)).name).toBe("Search movies");
  await page.keyboard.press("Enter");
  await expect(visible(page.getByTestId("movie-grid"))).toBeVisible();
  await expect(page).toHaveURL(/\/\?view=grid$/);
  const field = visible(page.getByTestId("search-input"));
  await expect(field).toBeFocused();
  expect((await field.boundingBox())!.y, "the field is at the top of the page").toBeLessThan(150);
  await page.keyboard.type("inception");
  await expect(visible(page.getByTestId("movie-grid")).getByTestId("movie-card-27205")).toBeVisible();

  // Space does the same.
  await page.getByTestId("discover-view-cards").click();
  await expect(topTitle(page)).toBeVisible();
  await visible(page.getByTestId("open-search")).focus();
  await page.keyboard.press(" ");
  await expect(visible(page.getByTestId("movie-grid"))).toBeVisible();
  await expect(visible(page.getByTestId("search-input"))).toBeFocused();
  expect(errors).toEqual([]);
});

test("choosing the other view with the keyboard keeps focus on that choice in the switch now on screen; other ways of changing view move no focus", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await page.goto("/");
  await expect(topTitle(page)).toBeVisible();
  /** What has the keyboard's focus: its test id (or the nearest one round it), and whether it is <body>. */
  const focused = () =>
    page.evaluate(() => ({
      testID: document.activeElement?.closest("[data-testid]")?.getAttribute("data-testid") ?? null,
      body: document.activeElement === document.body,
    }));

  // From the cards, Tab to the switch (Search movies comes first) and choose the grid with the keyboard.
  await visible(page.getByTestId("open-search")).focus();
  await page.keyboard.press("Tab");
  expect((await focused()).testID, "Tab reaches the switch").toMatch(/^discover-view-(cards|grid)$/);
  if ((await focused()).testID !== "discover-view-grid") await page.keyboard.press("Tab");
  expect((await focused()).testID).toBe("discover-view-grid");
  await page.keyboard.press("Enter");
  await expect(visible(page.getByTestId("movie-grid"))).toBeVisible();
  await expect(page).toHaveURL(/\/\?view=grid$/);
  // The switch they pressed went with the cards: focus is on the grid choice of the switch in the grid's top bar, not <body>.
  await expect.poll(focused, { message: "focus stays on the grid choice" }).toEqual({ testID: "discover-view-grid", body: false });
  await expect(visible(page.getByTestId("discover-view-grid"))).toBeFocused();
  await expect(visible(page.getByTestId("discover-view-grid"))).toHaveAttribute("aria-checked", "true");

  // Choosing the cards again (Tab to it, Enter) focuses the cards choice of the switch under the deck.
  await page.keyboard.press("Shift+Tab");
  expect((await focused()).testID).toBe("discover-view-cards");
  await page.keyboard.press("Enter");
  await expect(topTitle(page)).toBeVisible();
  await expect(page).toHaveURL(HOME);
  await expect.poll(focused, { message: "focus stays on the cards choice" }).toEqual({ testID: "discover-view-cards", body: false });
  await expect(visible(page.getByTestId("discover-view-cards"))).toBeFocused();
  await expect(visible(page.getByTestId("movie-grid"))).toHaveCount(0);

  // Other ways to change the view move no focus: a ?view= link, and tapping Discover again.
  await page.goto("/?view=grid");
  await expect(visible(page.getByTestId("movie-grid"))).toBeVisible();
  expect((await focused()).testID ?? "").not.toMatch(/^discover-view-/);
  await visible(page.getByTestId("tab-discover")).click();
  await expect(topTitle(page)).toBeVisible();
  expect((await focused()).testID ?? "").not.toMatch(/^discover-view-/);
  expect(errors).toEqual([]);
});

test("for a visitor who has swiped before, nothing under the deck moves as the cards load", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  // Where the search row under the deck is (its Filters), on every frame from the start of each load, and whether the deck
  // has come yet: the card, or the button under it (Sign in), whichever is first.
  await page.addInitScript(() => {
    const samples: { y: number; deck: boolean }[] = [];
    (window as unknown as { searchRowYs: typeof samples }).searchRowYs = samples;
    const tick = () => {
      const filters = document.querySelector('[data-testid="discover-cards"] [data-testid="open-filters"]');
      if (filters) {
        const y = Math.round(filters.getBoundingClientRect().y);
        const deck = !!document.querySelector('[data-testid="explore-card"], [data-testid="explore-sign-in"]');
        const last = samples[samples.length - 1];
        if (!last || last.y !== y || last.deck !== deck) samples.push({ y, deck });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  /** After a reload: where the row sat just before the deck came, and everywhere it was from then on. */
  const reloadAndWatch = async () => {
    await page.reload();
    await expect(card(page)).toBeVisible();
    await expect(visible(page.getByTestId("explore-sign-in"))).toBeVisible();
    // And a while longer, for any move after the deck came.
    await page.waitForTimeout(1500);
    const samples = await page.evaluate(() => (window as unknown as { searchRowYs: { y: number; deck: boolean }[] }).searchRowYs);
    const at = samples.findIndex((sample) => sample.deck);
    expect(at, "the row was there before the deck came").toBeGreaterThan(0);
    return { before: samples[at - 1].y, after: samples.slice(at).map((sample) => sample.y) };
  };
  await page.goto("/");
  await expect(card(page)).toBeVisible();

  // Swiped once, nothing kept: after a reload, Sign in comes with the deck, and the row stays where it was.
  await swipe(page, "explore-pass");
  const passed = await reloadAndWatch();
  expect(passed.after, "the search row's top from the moment the deck came").toEqual(passed.after.map(() => passed.before));

  // A film kept on this device: its line comes too, and still nothing moves.
  await swipe(page, "explore-like");
  const kept = await reloadAndWatch();
  await expect(visible(page.getByTestId("explore-signed-out"))).toContainText("1 film kept on this device");
  expect(kept.after, "the search row's top from the moment the deck came").toEqual(kept.after.map(() => kept.before));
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
  // This device remembers the swipe: after a reload, with nothing kept (whose line would stand where the hint was), the hint stays gone.
  await page.reload();
  await expect(card(page)).toBeVisible();
  await expect(visible(page.getByTestId("explore-sign-in"))).toBeVisible();
  await expect(hint).toHaveCount(0);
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
