/**
 * The film page: a phone's first screen, the one save button and its list
 * picker, Details, the headings, the Friends section and Where to watch.
 */
import type { Locator, Page } from "@playwright/test";
import { createList, expect, expectFits, newUserPage, register, test, toast, trackErrors, uniqueUser, visible, type TestUser } from "./helpers";

const INCEPTION = 27205;
/** The mock has every Details fact for the Matrix: release date, status, languages, countries, budget and box office. */
const MATRIX = 603;
/** The width of the save button's main part (SaveButton's constant). */
const SAVE_WIDTH = 210;

const box = async (locator: Locator) => (await locator.boundingBox())!;

/** Saves the film to a new list called `name` from the picker (which also keeps the lists it is already in). */
async function saveToNewList(page: Page, name: string) {
  await page.getByTestId("choose-lists").click();
  await page.getByTestId("list-picker-new").click();
  await page.getByTestId("new-list-name").fill(name);
  await page.getByTestId("list-picker-save").click();
  await expect(page.getByTestId("list-picker")).toBeHidden();
}

test("on a phone the poster sits beside the title, and the title, facts and save button are on the first screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/movie/${INCEPTION}`);
  const title = page.getByTestId("movie-title");
  await expect(title).toBeVisible();
  const poster = await box(page.getByTestId("movie-poster"));
  const heading = await box(title);
  expect(Math.abs(poster.width - 120)).toBeLessThanOrEqual(2);
  expect(poster.x + poster.width).toBeLessThanOrEqual(heading.x);
  await expect(title).toBeInViewport();
  await expect(page.getByTestId("movie-facts")).toBeInViewport();
  await expect(page.getByTestId("save-movie")).toBeInViewport();
  await expectFits(page);

  // From 900 px the poster is its own 300 px column again.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => Math.round((await page.getByTestId("movie-poster").boundingBox())?.width ?? 0)).toBe(300);
});

test("one save button: Add to watchlist, then In Watchlist, then In 2 lists; the chevron opens the picker, saved or not", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await register(page, uniqueUser("onesave"));
  await page.goto(`/movie/${INCEPTION}`);
  const save = page.getByTestId("save-movie");
  const chevron = page.getByTestId("choose-lists");
  const picker = page.getByTestId("list-picker");

  // Unsaved: the main action. The chevron opens the picker without saving.
  await expect(save).toContainText("Add to watchlist");
  await expect(chevron).toHaveAccessibleName("Choose lists");
  await expect(chevron).toHaveAttribute("aria-haspopup", "dialog");
  await expect(chevron).toHaveAttribute("aria-expanded", "false");
  const chevronBox = await box(chevron);
  expect([chevronBox.width, chevronBox.height]).toEqual([44, 44]);
  await chevron.click();
  await expect(picker).toBeVisible();
  await expect(chevron).toHaveAttribute("aria-expanded", "true");
  await picker.getByRole("button", { name: "Cancel" }).click();
  await expect(picker).toBeHidden();
  await expect(save).toContainText("Add to watchlist");

  // One press saves it to the default list; the button names it.
  await save.click();
  await expect(toast(page)).toContainText('Added "Inception" to Watchlist');
  await expect(save).toContainText("In Watchlist");
  const placed = { save: await box(save), chevron: await box(chevron) };
  expect(placed.save.width).toBe(SAVE_WIDTH);

  // Saved: the main part opens the picker too.
  await save.click();
  await expect(picker).toBeVisible();
  await picker.getByRole("button", { name: "Cancel" }).click();
  await expect(picker).toBeHidden();

  await saveToNewList(page, "Date night");
  await expect(save).toContainText("In 2 lists");
  await chevron.click();
  await expect(picker).toBeVisible();
  await expect(picker.getByTestId("list-option-Watchlist")).toHaveAttribute("aria-checked", "true");
  await expect(picker.getByTestId("list-option-Date night")).toHaveAttribute("aria-checked", "true");
  await picker.getByRole("button", { name: "Cancel" }).click();

  // The control never moves while its words change.
  expect(await box(chevron)).toEqual(placed.chevron);
  expect((await box(save)).width).toBe(SAVE_WIDTH);
  expect(errors).toEqual([]);
});

test("a long list name truncates inside the save button, at 320 px", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 320, height: 700 });
  await register(page, uniqueUser("longname"));
  await page.goto(`/movie/${INCEPTION}`);
  const chevron = page.getByTestId("choose-lists");
  const before = await box(chevron);
  const name = "The films I will watch again and again on rainy Sundays";
  await chevron.click();
  await page.getByTestId("list-picker-new").click();
  await page.getByTestId("new-list-name").fill(name);
  await page.getByTestId("list-picker-save").click();
  await expect(page.getByTestId("list-picker")).toBeHidden();
  const save = page.getByTestId("save-movie");
  await expect(save).toContainText("In The films I will");
  const saved = await box(save);
  expect(saved.width).toBe(SAVE_WIDTH);
  expect(saved.height).toBeLessThanOrEqual(48);
  expect(await box(chevron)).toEqual(before);
  await expectFits(page);
});

test("Saved in is gone; the picker's checked lists each have Open, which opens the list", async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, uniqueUser("openlist"));
  await page.goto(`/movie/${INCEPTION}`);
  await page.getByTestId("save-movie").click();
  await expect(page.getByTestId("save-movie")).toContainText("In Watchlist");
  await saveToNewList(page, "Date night");
  await expect(page.getByTestId("save-movie")).toContainText("In 2 lists");
  await expect(page.getByTestId("saved-in")).toHaveCount(0);
  await expect(page.getByText(/Saved in:/)).toHaveCount(0);

  const picker = page.getByTestId("list-picker");
  await page.getByTestId("choose-lists").click();
  const opens = picker.locator('[data-testid^="saved-in-"]');
  await expect(opens).toHaveCount(2);
  for (const open of await opens.all()) await expect(open).toHaveAccessibleName(/^Open/);
  // An unchecked list has no Open.
  await picker.getByTestId("list-option-Date night").click();
  await expect(picker.getByTestId("list-option-Date night")).toHaveAttribute("aria-checked", "false");
  await expect(opens).toHaveCount(1);
  await picker.getByTestId("list-option-Date night").click();
  await expect(opens).toHaveCount(2);

  await opens.first().click();
  await expect(picker).toBeHidden();
  await expect(page).toHaveURL(/\/list\/[^/]+$/);
  await expect(visible(page.getByTestId(`list-item-${INCEPTION}`))).toBeVisible();
});

test("Open is only for lists the film is in: a list ticked but not saved has none; a list it was in still opens", async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, uniqueUser("opensaved"));
  await createList(page, "Noir", "friends");
  await page.goto(`/movie/${INCEPTION}`);
  await page.getByTestId("save-movie").click();
  await expect(page.getByTestId("save-movie")).toContainText("In Watchlist");

  const picker = page.getByTestId("list-picker");
  await page.getByTestId("choose-lists").click();
  const noir = picker.getByTestId("list-option-Noir");
  await expect(noir).toHaveAttribute("aria-checked", "false");
  await noir.click();
  await expect(noir).toHaveAttribute("aria-checked", "true");
  // Ticked but not saved: the film isn't in Noir, so there's nothing to open there.
  await expect(picker.getByRole("button", { name: "Open Noir" })).toHaveCount(0);
  await expect(picker.locator('[data-testid^="saved-in-"]')).toHaveCount(1);
  // The list it was already in keeps its Open, which opens it, with the film.
  await picker.getByRole("button", { name: "Open Watchlist" }).click();
  await expect(picker).toBeHidden();
  await expect(page).toHaveURL(/\/list\/[^/]+$/);
  await expect(visible(page.getByTestId("list-title"))).toHaveText("Watchlist");
  await expect(visible(page.getByTestId(`list-item-${INCEPTION}`))).toBeVisible();
});

test("the list picker works by keyboard and screen reader", async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, uniqueUser("keys"));
  await page.goto(`/movie/${INCEPTION}`);
  const chevron = page.getByTestId("choose-lists");
  await chevron.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Save to lists" });
  await expect(dialog).toBeVisible();
  // The sheet moves focus into itself as it opens: onto its title, not its backdrop.
  await expect(chevron).not.toBeFocused();
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"][aria-label]'))).toBe(true);

  // Tab reaches the lists, each a checkbox named for its list; Space toggles one.
  const option = dialog.getByRole("checkbox", { name: "Watchlist" });
  await expect(option).toHaveAttribute("aria-checked", "false");
  for (let i = 0; i < 8 && !(await option.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(option).toBeFocused();
  await page.keyboard.press("Space");
  await expect(option).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Space");
  await expect(option).toHaveAttribute("aria-checked", "false");

  // Escape closes it and gives the focus back to the chevron.
  // (The modal hears Escape once it has faded in: press it until it closes.)
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden({ timeout: 1000 });
  }).toPass();
  await expect(chevron).toBeFocused();
});

test("Watch trailer is in the action row; IMDb is a link inside Details, which starts collapsed", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/movie/${MATRIX}`);
  const actions = page.getByTestId("film-actions");
  for (const id of ["save-movie", "choose-lists", "toggle-watched"]) await expect(actions.getByTestId(id)).toBeVisible();
  await expect(actions.getByRole("button", { name: "Watch trailer" })).toBeVisible();

  const toggle = page.getByTestId("movie-details-toggle");
  const details = page.getByTestId("movie-details");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(details).toBeHidden();
  await expect(page.getByRole("link", { name: "IMDb" })).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  for (const label of ["Released", "Status", "Languages", "Countries", "Budget", "Box office"]) await expect(details).toContainText(label);
  await expect(details.getByRole("link", { name: "IMDb" })).toHaveAttribute("href", /imdb\.com\/title\/tt0000603/);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(details).toBeHidden();
});

test("the headings read About, Cast, More like this and Your diary, with no Synopsis, Ensemble or If you liked this", async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, uniqueUser("heads"));
  await page.goto(`/movie/${INCEPTION}`);
  for (const name of ["About", "Cast", "More like this"]) await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  for (const gone of ["Synopsis", "Ensemble", "If you liked this"]) await expect(page.getByText(gone, { exact: true })).toHaveCount(0);

  // Your diary appears once you've logged the film.
  await expect(page.getByRole("heading", { name: "Your diary" })).toHaveCount(0);
  await page.getByTestId("log-film").click();
  await page.getByTestId("log-save").click();
  await expect(toast(page)).toContainText("Logged “Inception”");
  await expect(page.getByTestId("my-film-logs").getByRole("heading", { name: "Your diary", exact: true })).toBeVisible();
});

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

test("friends who saved the film and friends' reviews are one Friends section, not a card", async ({ browser }) => {
  test.setTimeout(180_000);
  const alice = await newUserPage(browser, "alice");
  const bob = await newUserPage(browser, "bob");
  await befriend(alice, bob);
  await alice.page.goto(`/movie/${INCEPTION}`);
  await alice.page.getByTestId("save-movie").click();
  await expect(alice.page.getByTestId("save-movie")).toContainText("In Watchlist");
  await alice.page.getByTestId("log-film").click();
  await alice.page.getByTestId("log-review").fill("A heist inside a dream.");
  await alice.page.getByTestId("log-save").click();
  await expect(toast(alice.page)).toContainText("Logged “Inception”");

  await bob.page.goto(`/movie/${INCEPTION}`);
  const section = bob.page.getByTestId("friends-section");
  await expect(section.getByRole("heading", { name: "Friends", exact: true })).toBeVisible();
  const saved = section.getByTestId("friends-who-saved");
  await expect(saved).toContainText("1 friend has this");
  await expect(saved).toContainText(alice.user.displayName);
  await expect(section.getByTestId("friend-reviews")).toContainText("A heist inside a dream.");
  // Rows on the page, not a box: no edge and no fill.
  const look = await saved.evaluate((el) => {
    const s = getComputedStyle(el);
    return { border: s.borderTopWidth, fill: s.backgroundColor };
  });
  expect(look).toEqual({ border: "0px", fill: "rgba(0, 0, 0, 0)" });
  await alice.context.close();
  await bob.context.close();
});

test("Where to watch puts Add my services under the country at 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`/movie/${INCEPTION}`);
  const region = await box(page.getByTestId("watch-region"));
  const edit = await box(page.getByTestId("edit-services"));
  expect(edit.y).toBeGreaterThanOrEqual(region.y + region.height - 1);
  expect(Math.abs(edit.x - region.x)).toBeLessThanOrEqual(2);
  await expectFits(page);

  // From 600 px it sits beside the country again.
  await page.setViewportSize({ width: 800, height: 700 });
  await expect
    .poll(async () => {
      const [region, edit] = [await page.getByTestId("watch-region").boundingBox(), await page.getByTestId("edit-services").boundingBox()];
      return !!region && !!edit && edit.y < region.y + region.height;
    })
    .toBe(true);
});

test("the film page fits a 320 px phone, signed out and signed in", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`/movie/${INCEPTION}`);
  await expect(page.getByTestId("movie-title")).toBeVisible();
  await expectFits(page);
  await register(page, uniqueUser("fits"));
  await page.goto(`/movie/${INCEPTION}`);
  await page.getByTestId("save-movie").click();
  await expect(page.getByTestId("save-movie")).toContainText("In Watchlist");
  await page.getByTestId("movie-details-toggle").click();
  await expectFits(page);
});

test("a film's countries are links in its facts line, after the language, with nothing over its title", async ({ page }) => {
  await page.goto(`/movie/${INCEPTION}`);
  const facts = visible(page.getByTestId("movie-facts"));
  await expect(facts.getByTestId("movie-country-GB")).toHaveText("United Kingdom");
  await expect(facts).toContainText(/English\s+·\s+United Kingdom/);
  await expect(page.getByTestId("movie-origin")).toHaveCount(0);
  // Two countries share the line's last place, with a slash between them.
  await page.goto("/movie/120");
  const both = visible(page.getByTestId("movie-facts"));
  await expect(both.getByTestId("movie-country-NZ")).toHaveText("New Zealand");
  await expect(both.getByTestId("movie-country-US")).toBeVisible();
  await expect(both).toContainText(/·\s+New Zealand \/ United States/);
});
