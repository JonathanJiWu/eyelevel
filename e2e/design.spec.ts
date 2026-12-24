/**
 * The shared parts of the declutter: one set of buttons, chips, segments and
 * fields at touch size, with edges that can be seen; a setting's switch and a
 * rating as one control each, a row's or the stars' whole box; the trailer
 * layer, dark in both themes; the page's column; and Discover's search row,
 * drawn the same over the cards as in the grid.
 */
import type { Locator } from "@playwright/test";
import glyphs from "../src/components/ui/iconGlyphs.json";
import {
  buttonLook,
  expect,
  expectOneCentreLine,
  lookupAccount,
  newUserPage,
  openProfileSection,
  openUserMenu,
  patchPage,
  register,
  signedOutHeader,
  test,
  toast,
  trackErrors,
  TRANSPARENT,
  uniqueUser,
  visible,
} from "./helpers";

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

test("a sheet's footer puts its buttons on one centre line: Cancel (44) in the middle of Save (48)", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await register(page, uniqueUser("footer"));
  await page.goto(`/movie/${INCEPTION}`);
  await page.getByTestId("choose-lists").click();
  const picker = page.getByTestId("list-picker");
  await expect(picker).toBeVisible();
  const cancel = picker.getByRole("button", { name: "Cancel" });
  const save = picker.getByTestId("list-picker-save");
  expect((await size(cancel)).height, "Cancel (Secondary)").toBe(44);
  expect((await size(save)).height, "Save (Main)").toBe(48);
  await expectOneCentreLine(cancel, save);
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

test("a setting's switch is its whole row: 48 high, a switch with its state to a screen reader, described by its line, toggled by a click, Space and Enter", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await register(page, uniqueUser("toggle"));
  await openProfileSection(page, "privacy");
  const appear = visible(page.getByTestId("toggle-discoverable"));
  await expect(appear).toHaveAttribute("role", "switch");
  await expect(appear).toHaveAccessibleName("Appear in search");
  await expect(appear).toHaveAccessibleDescription("Let people find you by name or username.");
  const watched = visible(page.getByTestId("toggle-share-watched"));
  const box = (await watched.boundingBox())!;
  expect(box.height, "the row is the target").toBeGreaterThanOrEqual(48);
  expect(box.width).toBeGreaterThan(200);
  // No second control inside it (react-native-web's Switch puts a 40 × 20 checkbox there).
  await expect(watched.locator("input, [role=switch]")).toHaveCount(0);
  const flip = async (how: () => Promise<void>, to: boolean) => {
    await how();
    await expect(watched).toHaveAttribute("aria-checked", String(to));
    await expect(toast(page)).toContainText("Privacy settings saved");
    // Saved: it takes the next press (react-native-web leaves aria-disabled out when it's false).
    await expect(watched).not.toHaveAttribute("aria-disabled", "true");
  };
  const was = (await watched.getAttribute("aria-checked")) === "true";
  await flip(() => watched.click(), !was);
  await watched.focus();
  await flip(() => page.keyboard.press("Space"), was);
  await flip(() => page.keyboard.press("Enter"), !was);
  expect(errors).toEqual([]);
});

test("a rating is one slider, 44 high, named by its label, with its value for a screen reader: a press sets the half star under it, and the arrow keys, Home and End change it (below half a star clears it)", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await register(page, uniqueUser("rater"));
  await page.goto(`/movie/${INCEPTION}`);
  const stars = visible(page.getByTestId("rate-stars"));
  // Its value as a screen reader on the web reads it (react-native-web takes aria-value*, not accessibilityValue).
  const value = async (now: string, text: string) => {
    await expect(stars).toHaveAttribute("aria-valuenow", now);
    await expect(stars).toHaveAttribute("aria-valuetext", text);
  };
  await value("0", "No rating");
  await expect(stars).toHaveAttribute("aria-valuemin", "0");
  await expect(stars).toHaveAttribute("aria-valuemax", "5");
  await expect(stars).toHaveAttribute("role", "slider");
  // Named by the label over it, which its value doesn't repeat.
  await expect(stars).toHaveAccessibleName("Your rating");
  expect((await stars.boundingBox())!.height, "the row is the target").toBeGreaterThanOrEqual(44);
  // No small target inside it: the halves of the stars have no role of their own.
  await expect(stars.getByRole("button")).toHaveCount(0);
  const set = async (how: () => Promise<void>, now: string, text: string) => {
    await how();
    await value(now, text);
    // Saved: it takes the next key (react-native-web leaves aria-disabled out when it's false).
    await expect(stars).not.toHaveAttribute("aria-disabled", "true");
  };
  await set(() => visible(page.getByTestId("rate-3.5")).click(), "3.5", "3½ stars");
  await stars.focus();
  await set(() => page.keyboard.press("ArrowRight"), "4", "4 stars");
  await set(() => page.keyboard.press("End"), "5", "5 stars");
  await set(() => page.keyboard.press("Home"), "0.5", "½ star");
  await expect(stars, "still focused after saving").toBeFocused();
  await set(() => page.keyboard.press("ArrowLeft"), "0", "No rating");
  expect(errors).toEqual([]);
});

test("Enter on a rating changes nothing and throws nothing: a slider takes the arrow keys", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await register(page, uniqueUser("enter"));
  await page.goto(`/movie/${INCEPTION}`);
  const stars = visible(page.getByTestId("rate-stars"));
  await visible(page.getByTestId("rate-3.5")).click();
  await expect(toast(page)).toContainText("Rated 3½ stars");
  await expect(stars).not.toHaveAttribute("aria-disabled", "true");
  await stars.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  // react-native-web presses on Enter, with the browser's own key event (no pointer, no nativeEvent): no page error, no change.
  expect(errors).toEqual([]);
  await expect(stars).toHaveAttribute("aria-valuenow", "3.5");
});

test("a screen reader's click on a rating (detail 0, at its centre) changes nothing; a real click still rates", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await register(page, uniqueUser("readerclick"));
  await page.goto(`/movie/${INCEPTION}`);
  const stars = visible(page.getByTestId("rate-stars"));
  await expect(stars).toBeVisible();
  const box = (await stars.boundingBox())!;
  await stars.dispatchEvent("click", { detail: 0, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 });
  await page.waitForTimeout(1000);
  // At the centre it would set 3 stars: nothing saved, nothing said (counted once: a toast goes away by itself).
  expect(await page.getByTestId("toast").count(), "a toast for a rating").toBe(0);
  await expect(stars).toHaveAttribute("aria-valuenow", "0");
  await visible(page.getByTestId("rate-4")).click();
  await expect(toast(page)).toContainText("Rated 4 stars");
  await expect(stars).toHaveAttribute("aria-valuenow", "4");
  expect(errors).toEqual([]);
});

test("holding Space on a switch flips it once, not again and again", async ({ browser }) => {
  test.setTimeout(120_000);
  const ana = await newUserPage(browser, "holder");
  const ben = await newUserPage(browser, "held");
  const errors = trackErrors(ana.page);
  const { localId } = await lookupAccount(ben.user.email);
  await ana.page.goto(`/user/${localId}`);
  await openUserMenu(ana.page);
  await ana.page.getByTestId("user-report").click();
  // A switch kept in the sheet until it's sent, so nothing holds it off while saving.
  const block = visible(ana.page.getByTestId("report-block"));
  await expect(block).toHaveAttribute("aria-checked", "false");
  await block.focus();
  // Held down, the key repeats (each repeat marked as one): one flip.
  for (let i = 0; i < 4; i++) await ana.page.keyboard.down("Space");
  await ana.page.keyboard.up("Space");
  await expect(block).toHaveAttribute("aria-checked", "true");
  // Pressed again, it flips back.
  await ana.page.keyboard.press("Space");
  await expect(block).toHaveAttribute("aria-checked", "false");
  expect(errors).toEqual([]);
  await Promise.all([ana.context.close(), ben.context.close()]);
});

test("a field takes a press anywhere in its box (its icon is drawn over the input), and a narrow one keeps room for what's typed", async ({ page }) => {
  const errors = trackErrors(page);
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto("/?view=grid");
  const input = visible(page.getByTestId("search-input"));
  const field = input.locator("..");
  await expect(input).toBeVisible();
  const boxes = async () => ({ input: (await input.boundingBox())!, field: (await field.boundingBox())! });
  let { input: inputBox, field: fieldBox } = await boxes();
  // Inside the field's 1 px edge.
  expect(inputBox.x).toBeCloseTo(fieldBox.x + 1, 0);
  expect(inputBox.width).toBeCloseTo(fieldBox.width - 2, 0);
  // A press on the search icon puts the cursor in the field.
  await page.mouse.click(fieldBox.x + 20, fieldBox.y + fieldBox.height / 2);
  await expect(input).toBeFocused();

  // On the smallest phone the grid's field is narrow, beside the view switch and Filters: it leaves out its icon and
  // its 44 px clear button, so what's typed has room (with both, the input had none).
  await page.setViewportSize({ width: 320, height: 568 });
  await input.fill("the");
  ({ input: inputBox, field: fieldBox } = await boxes());
  expect(inputBox.width).toBeCloseTo(fieldBox.width - 2, 0);
  expect(inputBox.width, "the input, on the smallest phone").toBeGreaterThanOrEqual(44);
  await expect(field.getByRole("button", { name: "Clear" })).toHaveCount(0);
  // What's typed is in view: it doesn't run past the input's room.
  expect(await input.evaluate((el) => el.scrollWidth <= el.clientWidth), "the typed text fits").toBe(true);
  expect(errors).toEqual([]);
});

test("the search row has the new parts over the cards as in the grid, and the grid's lines up with the grid", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/");
  const cards = visible(page.getByTestId("discover-cards"));
  await expect(cards.getByTestId("explore-card")).toBeVisible();
  // The row under the deck isn't frozen any more (the owner's ruling, December 24, 2026).
  expect((await size(cards.getByTestId("open-filters"))).height, "Filters over the cards (Secondary)").toBe(44);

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

test("signed out, the header's Sign in is Secondary (an edge, no fill, 44 high), so a page's own sign-in prompt is its one Main", async ({ page }) => {
  await page.goto("/lists");
  const header = signedOutHeader(page);
  await expect(header).toBeVisible();
  expect(await buttonLook(header)).toMatchObject({ fill: TRANSPARENT, edge: "1px", height: 44 });
  const prompt = visible(page.getByTestId("sign-in-prompt")).first().getByRole("button", { name: "Sign in or create an account" });
  await expect(prompt).toBeVisible();
  expect((await buttonLook(prompt)).fill).not.toBe(TRANSPARENT);
});
