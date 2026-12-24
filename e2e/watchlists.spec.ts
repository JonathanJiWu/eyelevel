import type { Browser, Page } from "@playwright/test";
import { addToLists, askToDeleteList, createList, expect, expectFits, filmRating, patchPage, register, signIn, signOut, test, toast, trackErrors, uniqueUser, visible } from "./helpers";

const INTERSTELLAR = 157336;
const INCEPTION = 27205;
const MATRIX = 603;

test("watchlists: create, add, organize, rate, persist and delete", async ({ page }) => {
  test.setTimeout(180_000);
  const errors = trackErrors(page);
  const user = uniqueUser("lists");
  await register(page, user);

  // A default "Watchlist" exists for new accounts.
  await page.goto("/lists");
  await expect(page.getByTestId("list-card-Watchlist")).toContainText("0 movies");

  // Quick add from Discover (the search under the cards opens the grid, with its field).
  await page.goto("/");
  await page.getByTestId("open-search").click();
  await page.getByTestId("search-input").fill("interstellar");
  await page.getByTestId(`quick-add-${INTERSTELLAR}`).click();
  await expect(toast(page)).toContainText('Added "Interstellar" to Watchlist');
  await expect(page.getByTestId(`quick-add-${INTERSTELLAR}`)).toHaveAttribute("aria-label", /is in your lists/);

  // Create a private list.
  await page.goto("/lists");
  await page.getByTestId("create-list").click();
  const editor = page.getByTestId("list-editor");
  await editor.getByTestId("list-editor-submit").click();
  await expect(editor.getByText("Give your list a name.")).toBeVisible();
  await editor.getByTestId("list-name-input").fill("Date night");
  await editor.getByTestId("list-description-input").fill("Cozy picks");
  await editor.getByTestId("visibility-private").click();
  await editor.getByTestId("list-editor-submit").click();
  await expect(page.getByTestId("list-title")).toHaveText("Date night");
  await expect(page.getByTestId("list-visibility")).toContainText("Private");

  // Duplicate names are rejected.
  await page.goto("/lists");
  await page.getByTestId("create-list").click();
  await page.getByTestId("list-name-input").fill("date NIGHT");
  await page.getByTestId("list-editor-submit").click();
  await expect(page.getByText("You already have a list with that name.")).toBeVisible();
  await page.keyboard.press("Escape");

  // Add movies to several lists from the detail page; create a list inline.
  await addToLists(page, INCEPTION, ["Watchlist", "Date night"]);
  await expect(page.getByTestId("save-movie")).toContainText("In 2 lists");
  await page.goto(`/movie/${MATRIX}`);
  await page.getByTestId("choose-lists").click();
  await page.getByTestId("list-picker-new").click();
  await page.getByTestId("new-list-name").fill("Classics");
  await page.getByTestId("list-picker-save").click();
  await expect(page.getByTestId("list-picker")).toBeHidden();
  await expect(page.getByTestId("save-movie")).toContainText("In Classics");

  // The save button names the lists, and the picker marks them and links to each.
  await page.goto(`/movie/${INCEPTION}`);
  await expect(page.getByTestId("save-movie")).toContainText("In 2 lists");
  await page.getByTestId("choose-lists").click();
  const picker = page.getByTestId("list-picker");
  await expect(picker.getByTestId("list-option-Watchlist")).toHaveAttribute("aria-checked", "true");
  await expect(picker.getByTestId("list-option-Date night")).toHaveAttribute("aria-checked", "true");
  await expect(picker.locator('[data-testid^="saved-in-"]')).toHaveCount(2);
  await picker.getByRole("button", { name: "Cancel" }).click();
  await expect(picker).toBeHidden();

  // Rate and mark watched.
  await page.getByTestId("rate-4").click();
  await expect(filmRating(page)).toHaveAttribute("aria-valuenow", "4");
  await page.getByTestId("toggle-watched").click();
  await expect(page.getByTestId("toggle-watched")).toHaveText(/Watched/);

  // Organize inside a list.
  await page.goto("/lists");
  await expect(page.getByTestId("list-card-Watchlist")).toContainText("2 movies");
  await page.getByTestId("list-card-Watchlist").click();
  await expect(page.getByTestId(`list-item-${INTERSTELLAR}`)).toBeVisible();
  await expect(page.getByTestId(`list-item-${INCEPTION}`)).toContainText("Watched");
  await page.getByRole("tab", { name: /Watched \(1\)/ }).click();
  await expect(page.getByTestId(`list-item-${INTERSTELLAR}`)).toHaveCount(0);
  await page.getByRole("tab", { name: /All \(2\)/ }).click();
  await page.getByTestId("list-sort").click();
  await page.getByTestId("list-sort-title").click();
  const order = await page.getByTestId(/^list-item-/).evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  expect(order).toEqual([`list-item-${INCEPTION}`, `list-item-${INTERSTELLAR}`]);

  // Remove + undo.
  await page.getByTestId(`row-menu-${INTERSTELLAR}`).click();
  await page.getByTestId(`remove-${INTERSTELLAR}`).click();
  await expect(page.getByTestId(`list-item-${INTERSTELLAR}`)).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId(`list-item-${INTERSTELLAR}`)).toBeVisible();

  // Rename and change visibility.
  await page.goto("/lists");
  await page.getByTestId("list-card-Date night").click();
  await page.getByTestId("edit-list").click();
  await page.getByTestId("list-name-input").fill("Date nights");
  await page.getByTestId("visibility-friends").click();
  await page.getByTestId("list-editor-submit").click();
  await expect(page.getByTestId("list-title")).toHaveText("Date nights");
  await expect(page.getByTestId("list-visibility")).toContainText("Friends can see");

  // Everything persists across reloads and new sessions.
  await page.reload();
  await expect(page.getByTestId("list-title")).toHaveText("Date nights");
  await signOut(page);
  await signIn(page, user);
  await page.goto("/lists");
  await expect(page.getByTestId("list-card-Watchlist")).toContainText("2 movies");
  await expect(page.getByTestId("list-card-Date nights")).toContainText("1 movie");
  await expect(page.getByTestId("list-card-Classics")).toContainText("1 movie");
  await page.goto(`/movie/${INCEPTION}`);
  await expect(filmRating(page)).toHaveAttribute("aria-valuenow", "4");

  // Delete a list (with confirmation); movies in other lists remain.
  await page.goto("/lists");
  await page.getByTestId("list-card-Date nights").click();
  await askToDeleteList(page);
  await expect(page.getByTestId("confirm-dialog")).toContainText("Delete “Date nights”?");
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page).toHaveURL(/\/lists$/);
  await expect(page.getByTestId("list-card-Date nights")).toHaveCount(0);
  await expect(page.getByTestId("list-card-Watchlist")).toContainText("2 movies");

  // Activity log reflects what happened.
  await page.goto("/profile");
  // The log shows the last 5; the rest is behind Show all.
  await page.getByTestId("activity-show-all").click();
  await expect(page.getByTestId("activity")).toContainText("Deleted the list Date nights");
  await expect(page.getByTestId("activity")).toContainText("Rated Inception");
  expect(errors).toEqual([]);
});

/** What a visitor taps on a film page, under its title. */
const CONTROLS = ["choose-lists", "toggle-watched", "rate-4", "like-film", "log-film"];

/** Where each control sits once the page and its fonts have settled. */
async function controlsAt(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  const boxes: Record<string, { x: number; y: number }> = {};
  for (const id of CONTROLS) boxes[id] = (await visible(page.getByTestId(id)).boundingBox())!;
  return boxes;
}

/** The film page as it first appears to everyone: signed out, which is also how it shows until a signed-in visitor's lists load. */
async function firstAppearance(browser: Browser, viewport: { width: number; height: number }) {
  const context = await browser.newContext({ viewport });
  const page = patchPage(await context.newPage());
  await page.goto(`/movie/${INCEPTION}`);
  const boxes = await controlsAt(page);
  await context.close();
  return boxes;
}

test("a film's buttons and stars stay put while your lists load, on a computer and a phone", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await register(page, uniqueUser("steady"));
  await addToLists(page, INCEPTION, ["Watchlist"]);
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(`/movie/${INCEPTION}`);
    // Loaded: the button names the list.
    await expect(visible(page.getByTestId("save-movie"))).toContainText("In Watchlist");
    const loaded = await controlsAt(page);
    const first = await firstAppearance(browser, viewport);
    for (const id of CONTROLS) {
      const [dx, dy] = [loaded[id].x - first[id].x, loaded[id].y - first[id].y];
      expect(Math.hypot(dx, dy), `${id} moved ${Math.round(dx)}px across and ${Math.round(dy)}px down at ${viewport.width}px wide`).toBeLessThan(1);
    }
  }
});

/** A new account whose Watchlist holds Inception and Interstellar, open on its page. */
async function watchlistOfTwo(page: Page, prefix: string) {
  await register(page, uniqueUser(prefix));
  await addToLists(page, INCEPTION, ["Watchlist"]);
  await addToLists(page, INTERSTELLAR, ["Watchlist"]);
  await page.goto("/lists");
  await page.getByTestId("list-card-Watchlist").click();
  await expect(page.getByTestId(`list-item-${INTERSTELLAR}`)).toBeVisible();
}

test("My Lists says '3 lists', and its cards say no more than the name, the count and the icon", async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, uniqueUser("mylists"));
  for (const name of ["Date night", "Classics"]) {
    await page.goto("/lists");
    await page.getByTestId("create-list").click();
    await page.getByTestId("list-name-input").fill(name);
    await page.getByTestId("visibility-friends").click();
    await page.getByTestId("list-editor-submit").click();
    await expect(page.getByTestId("list-title")).toHaveText(name);
  }
  await page.goto("/lists");
  await expect(page.getByTestId("my-lists-count")).toHaveText("3 lists");
  const cards = page.getByTestId("my-lists");
  await expect(cards.getByTestId("list-card-Classics")).toContainText("0 movies");
  await expect(cards).not.toContainText("Friends can see");
  await expect(cards).not.toContainText("Private");
  // The icon still says it, to a screen reader.
  await expect(cards.getByTestId("list-card-Classics")).toHaveAttribute("aria-label", /shared with friends/);
});

test("the list header has Send and Edit, with no Delete, no 'Back to my lists' and no counts line; Send is hidden on an empty list; Private reads 'Private'", async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, uniqueUser("header"));
  await createList(page, "Empty one", "private");
  await expect(page.getByTestId("list-title")).toHaveText("Empty one");
  await expect(page.getByRole("heading", { name: "Empty one" })).toBeVisible();
  await expect(page.getByTestId("edit-list")).toBeVisible();
  await expect(page.getByTestId("send-list")).toHaveCount(0);
  await expect(page.getByTestId("list-visibility")).toHaveText("Private");

  await addToLists(page, INCEPTION, ["Empty one"]);
  await page.goto("/lists");
  await page.getByTestId("list-card-Empty one").click();
  const detail = page.getByTestId("list-detail");
  await expect(page.getByTestId("send-list")).toBeVisible();
  await expect(page.getByTestId("edit-list")).toBeVisible();
  // Delete is in the Edit sheet, not the header.
  await expect(page.getByTestId("delete-list")).toHaveCount(0);
  await expect(detail).not.toContainText("Back to my lists");
  await expect(detail).not.toContainText(/\d+ movies? · \d+ watched/);
  await page.getByTestId("edit-list").click();
  await expect(page.getByTestId("list-editor").getByTestId("delete-list")).toBeVisible();
});

test("All / To watch / Watched and Sort share one row", async ({ page }) => {
  test.setTimeout(120_000);
  await watchlistOfTwo(page, "onerow");
  const centre = async (box: ReturnType<typeof page.getByTestId>) => {
    const b = (await box.boundingBox())!;
    return b.y + b.height / 2;
  };
  const sort = page.getByTestId("list-sort");
  await expect(sort).toContainText("Sort: Recently added");
  const sortY = await centre(sort);
  for (const name of [/All \(2\)/, /To watch \(2\)/, /Watched \(0\)/]) expect(Math.abs((await centre(page.getByRole("tab", { name })) ) - sortY)).toBeLessThan(4);
  await expect(page.getByTestId("list-sort-title")).toHaveCount(0);
});

test("on a computer a list's page is a 760 px column", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 860 });
  await watchlistOfTwo(page, "column");
  for (const id of ["list-detail", `list-item-${INTERSTELLAR}`]) {
    const box = (await page.getByTestId(id).boundingBox())!;
    expect(box.width, id).toBeLessThanOrEqual(760.5);
    expect(box.width, id).toBeGreaterThan(600);
  }
});

test("a row's ⋯ menu and Sort work by keyboard and screen reader", async ({ page }) => {
  test.setTimeout(120_000);
  await watchlistOfTwo(page, "menus");
  // A row's ⋯: Enter opens a dialog named after the film, whose items are menu items.
  const trigger = page.getByTestId(`row-menu-${INTERSTELLAR}`);
  await expect(trigger).toHaveAttribute("aria-haspopup", "menu");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("dialog", { name: "Interstellar" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Move or copy" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Remove from Watchlist" })).toBeVisible();
  // Focus is in the dialog, not on its backdrop.
  const focusInDialog = () => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"][aria-label]'));
  await expect.poll(focusInDialog).toBe(true);
  // The arrow keys move through the items (Down from the title to the first, round from the last), Home and End go to the ends.
  const move = menu.getByRole("menuitem", { name: "Move or copy" });
  const remove = menu.getByRole("menuitem", { name: "Remove from Watchlist" });
  await page.keyboard.press("ArrowDown");
  await expect(move).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(remove).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(move).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(remove).toBeFocused();
  await page.keyboard.press("Home");
  await expect(move).toBeFocused();
  await page.keyboard.press("End");
  await expect(remove).toBeFocused();
  // (Escape is heard once the sheet has finished fading in: press it until it closes.)
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden({ timeout: 1000 });
  }).toPass();
  await expect(trigger).toBeFocused();

  // Sort shows the current one checked.
  const sort = page.getByTestId("list-sort");
  await expect(sort).toHaveAttribute("aria-haspopup", "menu");
  await sort.focus();
  await page.keyboard.press("Enter");
  const items = page.getByRole("dialog", { name: "Sort by" });
  const choice = (name: string) => items.getByRole("menuitemradio", { name, exact: true });
  await expect(choice("Recently added")).toHaveAttribute("aria-checked", "true");
  await expect(choice("Title")).toHaveAttribute("aria-checked", "false");
  // Space picks the item with focus, and the menu closes.
  await expect.poll(focusInDialog).toBe(true);
  await page.keyboard.press("ArrowDown");
  await expect(choice("Recently added")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(choice("Title")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(items).toBeHidden();
  await expect(sort).toContainText("Sort: Title");
  // So does Enter.
  await sort.focus();
  await page.keyboard.press("Enter");
  await expect(choice("Title")).toHaveAttribute("aria-checked", "true");
  await expect.poll(focusInDialog).toBe(true);
  await page.keyboard.press("End");
  await expect(choice("TMDB score")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(items).toBeHidden();
  await expect(sort).toContainText("Sort: TMDB score");
  // And a click.
  await sort.click();
  await page.getByTestId("list-sort-title").click();
  await expect(items).toBeHidden();
  await expect(sort).toContainText("Sort: Title");
  await sort.click();
  await expect(choice("Title")).toHaveAttribute("aria-checked", "true");
});

test("a menu opened again while it fades out runs the pick at once, and closing it then runs nothing more", async ({ page }) => {
  test.setTimeout(120_000);
  await watchlistOfTwo(page, "reopen");
  const sort = page.getByTestId("list-sort");
  const items = page.getByRole("dialog", { name: "Sort by" });
  const choice = (name: string) => items.getByRole("menuitemradio", { name, exact: true });
  await sort.click();
  await expect(choice("Recently added")).toHaveAttribute("aria-checked", "true");
  // Title, then Sort again at once: the click goes through the menu while it fades out.
  await choice("Title").click();
  await sort.click();
  await expect(choice("Title")).toHaveAttribute("aria-checked", "true");
  await expect(sort).toContainText("Sort: Title");
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(items).toBeHidden({ timeout: 1000 });
  }).toPass();
  await expect(sort).toContainText("Sort: Title");
});

test("a sheet takes focus when it opens: the list picker's focus is inside it, not on its backdrop", async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, uniqueUser("focus"));
  await page.goto(`/movie/${INCEPTION}`);
  const trigger = page.getByTestId("choose-lists");
  await trigger.focus();
  await page.keyboard.press("Enter");
  const picker = page.getByTestId("list-picker");
  await expect(picker).toBeVisible();
  await page.waitForTimeout(500); // past the fade-in
  const where = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return { inside: !!el?.closest('[role="dialog"][aria-label]'), tag: el?.outerHTML.slice(0, 120) ?? "" };
  });
  expect(where.inside, JSON.stringify(where)).toBe(true);
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden({ timeout: 1000 });
  }).toPass();
  await expect(trigger).toBeFocused();
});

test("a control focused in a sheet as it opens keeps the focus: the sheet's title doesn't take it back", async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, uniqueUser("keepfocus"));
  await page.goto(`/movie/${INCEPTION}`);
  // Focuses the picker's New list as soon as it can take the focus, before the sheet's next frame.
  await page.evaluate(() => {
    const focusOnArrival = new MutationObserver(() => {
      const button = document.querySelector<HTMLElement>('[data-testid="list-picker-new"]');
      button?.focus();
      if (button && document.activeElement === button) focusOnArrival.disconnect();
    });
    focusOnArrival.observe(document.body, { childList: true, subtree: true, attributes: true });
  });
  await page.getByTestId("choose-lists").click();
  const picker = page.getByTestId("list-picker");
  await expect(picker).toBeVisible();
  await page.waitForTimeout(500); // past the fade-in
  await expect(picker.getByTestId("list-picker-new")).toBeFocused();
});

test("a list's page fits at 320 px, and a title like Interstellar isn't broken mid-word", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 320, height: 640 });
  await watchlistOfTwo(page, "narrow");
  await expectFits(page);
  const title = page.getByTestId(`list-item-${INTERSTELLAR}`).getByText("Interstellar", { exact: true });
  const [box, word] = await title.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const lines = new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top)));
    return [lines.size, el.getBoundingClientRect().width] as const;
  });
  expect(box, "Interstellar is on one line").toBe(1);
  expect(word).toBeGreaterThan(60);
  await page.getByTestId(`row-menu-${INTERSTELLAR}`).click();
  await expectFits(page);
});

test("at 320 px the All / To watch / Watched row scrolls sideways when it doesn't fit, whatever the type: it never runs past the edge", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 320, height: 640 });
  await watchlistOfTwo(page, "tabs320");
  const tabs = page.getByTestId("list-detail").getByRole("tablist");
  await expect(tabs.getByRole("tab")).toHaveCount(3);
  // Type wider than this machine's (CI's fonts, a phone's larger text, three-digit counts): the row needs more than the 288 px it has.
  await page.addStyleTag({ content: '[data-testid="list-detail"] [role="tab"] div { letter-spacing: 3px; }' });
  await expect.poll(() => tabs.evaluate((el) => el.scrollWidth - el.clientWidth), "it scrolls sideways").toBeGreaterThan(1);
  const row = (await tabs.boundingBox())!;
  expect(row.x + row.width, "it stops at the page's edge").toBeLessThanOrEqual(320 - 16 + 0.5);
  await expectFits(page);
  // The last tab is still there to choose, scrolled into view.
  const watched = tabs.getByRole("tab", { name: /^Watched/ });
  await watched.click();
  await expect(watched).toHaveAttribute("aria-selected", "true");
  await expectFits(page);
});

test("toasts sit 16 px above the bottom on pages without a tab bar, and above the tab bar on the tabs", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await register(page, uniqueUser("toast"));
  await page.setViewportSize({ width: 412, height: 915 });

  // The film's page has no tab bar: the toast is 16 px from the bottom and doesn't cover Save.
  await page.goto(`/movie/${INTERSTELLAR}`);
  const save = page.getByTestId("save-movie");
  await save.click();
  const sheet = toast(page);
  await expect(sheet).toContainText("Interstellar");
  const viewport = page.viewportSize()!;
  const bottom = (await sheet.boundingBox())!.y + (await sheet.boundingBox())!.height;
  expect(Math.abs(viewport.height - bottom - 16)).toBeLessThanOrEqual(2);
  const saveBox = (await save.boundingBox())!;
  const toastBox = (await sheet.boundingBox())!;
  const overlaps = saveBox.y < toastBox.y + toastBox.height && saveBox.y + saveBox.height > toastBox.y && saveBox.x < toastBox.x + toastBox.width && saveBox.x + saveBox.width > toastBox.x;
  expect(overlaps).toBe(false);

  // On a tab (Discover's grid) it clears the tab bar: 72 up.
  await page.goto("/?view=grid");
  const add = page.getByTestId("movie-grid").getByTestId(/^quick-add-/).first();
  await add.click();
  const onTab = toast(page).last();
  await expect(onTab).toContainText("Added");
  const box = (await onTab.boundingBox())!;
  expect(Math.abs(viewport.height - (box.y + box.height) - 72)).toBeLessThanOrEqual(2);
  expect(errors).toEqual([]);
});

test("on a wide screen toasts sit in the bottom-right corner, clear of the film's buttons", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await register(page, uniqueUser("toastwide"));
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/movie/${INTERSTELLAR}`);
  const save = page.getByTestId("save-movie");
  await save.click();
  const sheet = toast(page);
  await expect(sheet).toContainText("Interstellar");
  const viewport = page.viewportSize()!;
  const box = (await sheet.boundingBox())!;
  expect(Math.abs(viewport.width - (box.x + box.width) - 24)).toBeLessThanOrEqual(2);
  expect(Math.abs(viewport.height - (box.y + box.height) - 24)).toBeLessThanOrEqual(2);
  expect(box.width).toBeLessThanOrEqual(361);
  const saveBox = (await save.boundingBox())!;
  const overlaps = saveBox.y < box.y + box.height && saveBox.y + saveBox.height > box.y && saveBox.x < box.x + box.width && saveBox.x + saveBox.width > box.x;
  expect(overlaps).toBe(false);
  expect(errors).toEqual([]);
});
