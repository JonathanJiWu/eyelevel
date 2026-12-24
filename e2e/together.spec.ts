import type { Locator, Page } from "@playwright/test";
import { addToLists, expect, expectFits, newUserPage, test, toast, trackErrors, type TestUser, visible } from "./helpers";

const INCEPTION = 27205;
const INTERSTELLAR = 157336;
const PARASITE = 496243;
const MATRIX = 603;
const PULP_FICTION = 680;
const MEMENTO = 77;
const DUNE = 438631;

type Person = { page: Page; user: TestUser };

/** `a` sends `b` a friend request and `b` accepts it. */
async function befriend(a: Person, b: Person) {
  await a.page.goto("/friends?view=people");
  await a.page.getByTestId("people-search").fill(b.user.username);
  const row = a.page.getByTestId("people-results").getByTestId(`user-row-${b.user.username}`);
  await row.getByRole("button", { name: "Add friend" }).click();
  await expect(row.getByRole("button", { name: "Cancel request" })).toBeVisible();
  await b.page.goto("/friends?view=people");
  await b.page.getByTestId("incoming-requests").getByTestId(`user-row-${a.user.username}`).getByRole("button", { name: "Accept" }).click();
  await expect(b.page.getByTestId("friends-list")).toContainText(a.user.displayName);
}

/** The ids of the film cards in a grid, in order. */
const cardIds = (grid: Locator) =>
  grid.locator('[data-testid^="movie-card-"]').evaluateAll((els) => els.map((el) => Number(el.getAttribute("data-testid")!.replace("movie-card-", ""))));

/** Switches Watch together to the view whose tab starts with `label`. */
async function showView(page: Page, label: string) {
  const tab = page.getByTestId("together-views").getByRole("tab", { name: new RegExp(`^${label}`) });
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

test("signed out, Watch together explains itself and leads to an account", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/");
  await expect(visible(page.getByTestId("tab-together"))).toBeVisible();
  // Swipe together's card on Discover no longer links here: the tab is one tap away.
  await expect(page.getByTestId("swipe-hero")).toBeVisible();
  await expect(page.getByTestId("swipe-hero-together")).toHaveCount(0);
  await visible(page.getByTestId("tab-together")).click();
  await expect(page).toHaveURL(/\/together$/);
  const pitch = visible(page.getByTestId("together-pitch"));
  await expect(pitch).toContainText("Find the film you’ll all want to watch.");
  // Three short lines, no step cards, no eyebrow, no "Browse films first".
  const titles = ["Add your friends", "See what you all want", "Narrow it down, or let us pick"];
  for (const [i, title] of titles.entries()) {
    const line = pitch.getByTestId(`together-line-${i}`);
    await expect(line).toContainText(title);
    const box = await line.evaluate((el) => {
      const style = getComputedStyle(el);
      return { border: style.borderTopWidth, background: style.backgroundColor };
    });
    expect(box, `"${title}" is a line, not a card`).toEqual({ border: "0px", background: "rgba(0, 0, 0, 0)" });
  }
  await expect(pitch.getByText("Watch together", { exact: true })).toHaveCount(0);
  await expect(pitch).not.toContainText("Browse films first");
  await expect(pitch.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await visible(page.getByTestId("together-sign-up")).click();
  await expect(page).toHaveURL(/\/register\?redirect=%2Ftogether$/);
  expect(errors).toEqual([]);
});

test("with no friends yet, Watch together leads to finding them", async ({ browser }) => {
  const { context, page } = await newUserPage(browser, "solo");
  await visible(page.getByTestId("tab-together")).click();
  await expect(page).toHaveURL(/\/together$/);
  const empty = page.getByTestId("together-no-friends");
  await expect(empty).toBeVisible();
  await expect(empty).toContainText("Who are you watching with?");
  await expect(empty.getByText("Watch together", { exact: true })).toHaveCount(0);
  // One empty state: the Find-friends card lives on Friends.
  await expect(page.getByTestId("find-friends")).toHaveCount(0);
  const find = page.getByTestId("together-find-people");
  await expect(find).toHaveText("Find friends");
  expect(await find.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
  await find.click();
  await expect(page).toHaveURL(/\/friends\?view=people$/);
  await context.close();
});

test("a group: the films you all want, narrowed down and picked, and new ones for all of you", async ({ browser }) => {
  test.setTimeout(300_000);
  const alice = await newUserPage(browser, "alice");
  const bob = await newUserPage(browser, "bob");
  const carol = await newUserPage(browser, "carol");
  const errors = trackErrors(alice.page);

  for (const id of [INCEPTION, INTERSTELLAR, PARASITE, MATRIX, PULP_FICTION]) await addToLists(alice.page, id, ["Watchlist"]);
  for (const id of [INCEPTION, PARASITE, PULP_FICTION, MEMENTO]) await addToLists(bob.page, id, ["Watchlist"]);
  for (const id of [INCEPTION, INTERSTELLAR, DUNE]) await addToLists(carol.page, id, ["Watchlist"]);
  await befriend(alice, bob);
  await befriend(alice, carol);

  const page = alice.page;
  // Discover stays mounted behind the tab, with its own filters and cards.
  const screen = page.getByTestId("together-screen");
  const results = screen.getByTestId("together-results");

  await test.step("it opens on the friend you share the most films with", async () => {
    await page.goto("/");
    await visible(page.getByTestId("tab-together")).click();
    await expect(page.getByTestId("together-title")).toHaveText(`You and ${bob.user.displayName}`);
    await expect(page).toHaveURL(/\/together\?with=[A-Za-z0-9_-]+$/);
    await expect(page.getByTestId(`pick-${bob.user.username}`)).toHaveAttribute("aria-checked", "true");
    // 3 of the 6 films either of you wants.
    await expect(page.getByTestId("match-score")).toHaveText("50% match");
    // The tab holds the count; nothing repeats it under the score.
    await expect(page.getByTestId("together-views").getByRole("tab", { name: "Both want (3)" })).toBeVisible();
    await expect(page.getByTestId("together-headline")).toHaveCount(0);
    await expect(page.getByTestId("together-count")).toHaveCount(0);
    // No eyebrow, no explainer, no box around the group.
    await expect(screen.getByText("Watch together", { exact: true })).toHaveCount(0);
    await expect(screen).not.toContainText("Pick who’s watching");
    await expect(page.getByTestId("together-group")).toHaveCount(0);
    await expect(screen.getByTestId("toggle-hide-seen")).toContainText(/Hide seen$/);
    // Pick for us is the only filled button.
    const fill = (id: string) => screen.getByTestId(id).evaluate((el) => getComputedStyle(el).backgroundColor);
    const main = await fill("pick-for-us");
    expect(main).not.toBe("rgba(0, 0, 0, 0)");
    expect(await fill("open-filters")).not.toBe(main);
    expect(await fill("toggle-hide-seen")).not.toBe(main);
    await expect.poll(() => cardIds(results)).toEqual([INCEPTION, PARASITE, PULP_FICTION]);
    await showView(page, `Only ${bob.user.displayName}`);
    await expect.poll(() => cardIds(results)).toEqual([MEMENTO]);
    await showView(page, "Only you");
    await expect.poll(() => cardIds(results)).toEqual([INTERSTELLAR, MATRIX]);
  });

  const bobUid = new URL(page.url()).searchParams.get("with")!;

  await test.step("adding a friend makes it a group, with films some of you want", async () => {
    await page.getByTestId(`pick-${carol.user.username}`).click();
    await expect(page.getByTestId("together-title")).toHaveText(`You, ${bob.user.displayName} and ${carol.user.displayName}`);
    // Only you is still the view; Inception is the only film all three want.
    await expect.poll(() => cardIds(results)).toEqual([MATRIX]);
    await showView(page, "All want");
    await expect.poll(() => cardIds(results)).toEqual([INCEPTION]);
    await expect(page.getByTestId("match-score")).toHaveText("14% match");
    await showView(page, "Some want");
    await expect.poll(() => cardIds(results)).toEqual([INTERSTELLAR, PARASITE, PULP_FICTION]);
    await expect(results.getByTestId(`movie-card-${PARASITE}`)).toContainText(`You and ${bob.user.displayName} want it`);
    await showView(page, "Only friends");
    await expect.poll(() => cardIds(results)).toEqual([DUNE, MEMENTO]);
  });

  await test.step("filters and orders narrow down the films some of you want", async () => {
    await showView(page, "Some want");
    await screen.getByTestId("open-filters").click();
    const sheet = visible(page.getByTestId("filter-sheet"));
    await expect(sheet).toBeVisible();
    // In a group, "Recommended" is "Most wanted".
    await expect(sheet.getByTestId("sort-relevance")).toContainText("Most wanted");
    await sheet.getByTestId("sort-rating").click();
    await sheet.getByTestId("filters-apply").click();
    // Pulp Fiction and Parasite are both 8.5 (more votes for Pulp Fiction), Interstellar 8.4.
    await expect.poll(() => cardIds(results)).toEqual([PULP_FICTION, PARASITE, INTERSTELLAR]);
    await expect(page).toHaveURL(/sort=rating/);

    await screen.getByTestId("open-filters").click();
    await sheet.getByTestId("genre-878").click();
    await sheet.getByTestId("filters-apply").click();
    // Only Interstellar is science fiction (from its full list of genres, looked up).
    await expect.poll(() => cardIds(results)).toEqual([INTERSTELLAR]);
    await expect(page.getByTestId("together-count")).toHaveText("1 film");
    await expect(screen.getByTestId("open-filters")).toContainText("Filters (1)");
    // With a filter on, Filters is still not filled.
    expect(await screen.getByTestId("open-filters").evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(
      await screen.getByTestId("pick-for-us").evaluate((el) => getComputedStyle(el).backgroundColor),
    );
  });

  await test.step("the view, the group and the filters survive a reload", async () => {
    await page.reload();
    await expect(page.getByTestId("together-title")).toHaveText(`You, ${bob.user.displayName} and ${carol.user.displayName}`);
    await expect(page.getByTestId("together-views").getByRole("tab", { name: /^Some want/ })).toHaveAttribute("aria-selected", "true");
    await expect.poll(() => cardIds(results)).toEqual([INTERSTELLAR]);
    // Clearing the genre (included → excluded → off) brings the others back, still by rating.
    await screen.getByTestId("open-filters").click();
    const sheet = visible(page.getByTestId("filter-sheet"));
    await sheet.getByTestId("genre-878").click();
    await sheet.getByTestId("genre-878").click();
    await sheet.getByTestId("filters-apply").click();
    await expect.poll(() => cardIds(results)).toEqual([PULP_FICTION, PARASITE, INTERSTELLAR]);
  });

  await test.step("Pick for us picks one of them, and picks again", async () => {
    await page.getByTestId("pick-for-us").click();
    const pick = page.getByTestId("together-pick");
    await expect(pick).toBeVisible();
    // The film's title is the card's heading, with no eyebrow over it.
    await expect(pick).not.toContainText(/tonight.s pick/i);
    const first = await page.getByTestId("pick-title").textContent();
    expect(["Pulp Fiction", "Parasite", "Interstellar"]).toContain(first);
    await page.getByTestId("pick-again").click();
    await expect(page.getByTestId("pick-title")).not.toHaveText(first!);
    await page.getByTestId("pick-close").click();
    await expect(pick).toHaveCount(0);
  });

  await test.step("adding a friend's film to your list makes it one you both want", async () => {
    await showView(page, "Only friends");
    // Still by rating: Memento 8.2, Dune 7.8.
    await expect.poll(() => cardIds(results)).toEqual([MEMENTO, DUNE]);
    await results.getByTestId(`quick-add-${DUNE}`).click();
    await expect(toast(page)).toContainText('Added "Dune" to Watchlist');
    await expect.poll(() => cardIds(results)).toEqual([MEMENTO]);
    await showView(page, "Some want");
    await expect(results.getByTestId(`movie-card-${DUNE}`)).toContainText(`You and ${carol.user.displayName} want it`);
  });

  await test.step("suggestions are films none of you has, filtered like the rest", async () => {
    // One line, no eyebrow.
    await expect(page.getByTestId("together-suggestions").getByText("Discover together")).toHaveCount(0);
    await expect(page.getByTestId("together-suggestions-line")).toHaveText(/^Like .+, and new to all of you$/);
    const suggestions = page.getByTestId("together-suggestion-grid");
    await expect(suggestions.locator('[data-testid^="movie-card-"]').first()).toBeVisible();
    const ids = await cardIds(suggestions);
    for (const id of [INCEPTION, INTERSTELLAR, PARASITE, MATRIX, PULP_FICTION, MEMENTO, DUNE]) expect(ids).not.toContain(id);
    // Saving one keeps it in place, ticked.
    const first = ids[0];
    await suggestions.getByTestId(`quick-add-${first}`).click();
    await expect(toast(page)).toContainText("Watchlist");
    await expect.poll(() => cardIds(suggestions)).toContain(first);
  });

  await test.step("a group you've used comes back in one tap", async () => {
    // Picking and saving films for the group above remembered it.
    await page.getByTestId(`pick-${bob.user.username}`).click();
    await expect(page.getByTestId("together-title")).toHaveText(`You and ${carol.user.displayName}`);
    const recent = page.getByTestId("recent-group-0");
    await expect(recent).toContainText(`${bob.user.displayName} and ${carol.user.displayName}`);
    await recent.click();
    await expect(page.getByTestId("together-title")).toHaveText(`You, ${bob.user.displayName} and ${carol.user.displayName}`);
  });

  await test.step("old comparison links open Watch together", async () => {
    await page.goto(`/compare?with=${bobUid}`);
    await expect(page).toHaveURL(new RegExp(`/together\\?with=${bobUid}$`));
    await expect(page.getByTestId("together-title")).toHaveText(`You and ${bob.user.displayName}`);
  });

  await test.step("on a phone it fits without sideways scrolling", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("together-summary")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: "test-results/together-phone.png", fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
  });

  await test.step("Discover leads here from what your friends want", async () => {
    await page.goto("/");
    const row = page.getByTestId("friends-saving");
    const inception = row.getByTestId(`movie-card-${INCEPTION}`);
    await expect(inception).toContainText(bob.user.displayName);
    await expect(inception).toContainText(carol.user.displayName);
    await expect(inception).toContainText("want it");
    await row.getByTestId("friends-saving-together").click();
    await expect(page).toHaveURL(/\/together/);
    await expect(page.getByTestId("together-summary")).toBeVisible();
    await page.screenshot({ path: "test-results/together-desktop.png", fullPage: true });
  });

  expect(errors).toEqual([]);
});

test("Watch together fits the smallest phone, signed out and signed in", async ({ browser }) => {
  const { context, page } = await newUserPage(browser, "tiny");
  await page.setViewportSize({ width: 320, height: 640 });
  await visible(page.getByTestId("tab-together")).click();
  await expect(page.getByTestId("together-no-friends")).toBeVisible();
  await expectFits(page);
  await context.close();

  const out = await browser.newContext({ viewport: { width: 320, height: 640 } });
  const signedOut = await out.newPage();
  await signedOut.goto("/together");
  await expect(visible(signedOut.getByTestId("together-pitch"))).toBeVisible();
  await expectFits(signedOut);
  await out.close();
});
