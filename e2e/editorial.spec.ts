import { expect, newPage, newUserPage, patchPage, test, toast, trackErrors, visible, wheel } from "./helpers";

const FIRESTORE = process.env.E2E_FIRESTORE_EMULATOR ?? "http://127.0.0.1:8180";
const PROJECT = process.env.E2E_PROJECT ?? "demo-eyelevel";

const WW2 = "world-war-ii-in-cinema";
const COLD_WAR = "cold-war-cinema";
const DUNKIRK = 374720;
const WIND_RISES = 149870;
const THIRD_MAN = 1092; // in the mock TMDB catalogue
const BICYCLE_THIEVES = 5156;

/** What the site owner does in the Firebase console: add the account to `editors`. */
async function makeEditor(uid: string) {
  const res = await fetch(`${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/editors/${uid}`, {
    method: "PATCH",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { name: { stringValue: "E2E editor" } } }),
  });
  expect(res.ok, await res.text()).toBe(true);
}

const overflow = (page: import("@playwright/test").Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("editor's choice", () => {
  test("an editor curates and publishes lists, and everyone sees them", async ({ browser }) => {
    test.setTimeout(240_000);
    const { context, page } = await newUserPage(browser, "editor");
    const errors = trackErrors(page);

    await test.step("the editor's desk explains how to become an editor, then unlocks by itself", async () => {
      await page.goto("/editor");
      await expect(page.getByTestId("not-an-editor")).toBeVisible();
      const uid = ((await page.getByTestId("editor-uid").textContent()) ?? "").trim();
      expect(uid).toMatch(/^[A-Za-z0-9]{20,}$/);
      await makeEditor(uid);
      await expect(page.getByTestId("editor-desk")).toBeVisible();
      await expect(page.getByTestId(`starter-${WW2}`)).toBeVisible();
      await expect(page.getByTestId("starter-coming-of-age-canon")).toBeVisible();
      await expect(page.getByTestId("starter-so-bad-its-good")).toBeVisible();
    });

    await test.step("start from the World War II starter, edit it and publish it", async () => {
      await page.getByTestId(`use-starter-${WW2}`).click();
      await expect(page).toHaveURL(new RegExp(`/editor/${WW2}$`));
      await expect(page.getByTestId("film-count")).toHaveText("69 of 200 films · 7 chapters");
      await expect(page.getByTestId("editor-status")).toHaveText("Draft");
      await page.getByTestId("edit-kicker").fill("A history in 69 films");
      await expect(page.getByTestId("save-state")).toHaveText(/^Saved /);
      // Chronological order can be adjusted: The Wind Rises opens the list.
      await page.getByTestId(`film-down-${WIND_RISES}`).click();
      await page.getByTestId(`film-up-${WIND_RISES}`).click();
      await page.getByTestId("publish-list").click();
      await page.getByTestId("confirm-dialog-confirm").click();
      await expect(toast(page)).toContainText("Published “World War II in Cinema”");
      await expect(page.getByTestId("editor-status")).toHaveText("Published");
      await expect(page.getByTestId("view-live")).toBeVisible();
      await page.screenshot({ path: "test-results/editorial-editor.png" });

      // On a phone, the header and the toolbar slide away while editing further down.
      await page.setViewportSize({ width: 390, height: 760 });
      const body = visible(page.getByTestId("editor-body"));
      const header = visible(page.getByTestId("theme-toggle"));
      const saved = page.getByTestId("save-state");
      await expect(saved).toBeInViewport();
      await wheel(page, body, 900);
      await expect(header).not.toBeInViewport();
      await expect(saved).not.toBeInViewport();
      await wheel(page, body, -120);
      await expect(header).toBeInViewport();
      await expect(saved).toBeInViewport();
      await page.setViewportSize({ width: 1280, height: 860 });
    });

    await test.step("build a new list: search TMDB, write notes, name the chapter, preview", async () => {
      await page.goto("/editor");
      await expect(page.getByTestId(`starter-${WW2}`)).toHaveCount(0);
      await page.getByTestId("new-list").click();
      const create = page.getByTestId("new-list-sheet");
      await create.getByTestId("new-list-title").fill("Cold War Cinema");
      await expect(create.getByTestId("new-list-slug")).toHaveValue(COLD_WAR);
      await create.getByTestId("new-list-kicker").fill("Spies, walls and bombs");
      await create.getByTestId("new-list-submit").click();
      await expect(page).toHaveURL(new RegExp(`/editor/${COLD_WAR}$`));
      await expect(page.getByTestId("film-count")).toHaveText("0 of 200 films");

      await page.getByTestId("add-films-s1").click();
      const search = page.getByTestId("film-search-sheet");
      await search.getByTestId("film-search-input").fill("the third man");
      await search.getByTestId(`film-add-${THIRD_MAN}`).click();
      await expect(search.getByTestId(`film-result-${THIRD_MAN}`)).toContainText("✓ Added");
      await search.getByTestId("film-search-done").click();
      await expect(page.getByTestId(`edit-film-${THIRD_MAN}`)).toContainText("No note yet");

      await page.getByTestId(`edit-film-open-${THIRD_MAN}`).click();
      const filmSheet = page.getByTestId("film-sheet");
      await filmSheet.getByTestId("film-depicts").fill("1948 · Vienna");
      await filmSheet.getByTestId("film-note").fill("Occupied Vienna, divided four ways, and a friend who isn’t dead.");
      await filmSheet.getByTestId("film-save").click();
      await expect(page.getByTestId(`edit-film-${THIRD_MAN}`)).toContainText("Occupied Vienna");

      await page.getByTestId("edit-chapter-open-s1").click();
      const chapter = page.getByTestId("chapter-sheet");
      await chapter.getByTestId("chapter-title").fill("The Iron Curtain");
      await chapter.getByTestId("chapter-period").fill("1946–1955");
      await chapter.getByTestId("chapter-save").click();
      await expect(page.getByTestId("edit-chapter-s1")).toContainText("The Iron Curtain");
      await expect(page.getByTestId("film-count")).toHaveText("1 of 200 films · 1 chapter");

      // A second chapter with a film: deleting it asks first (over the open sheet) and can be undone.
      await page.getByTestId("add-chapter").click();
      await page.getByTestId("chapter-sheet").getByTestId("chapter-title").fill("The Thaw");
      await page.getByTestId("chapter-sheet").getByTestId("chapter-save").click();
      await expect(page.getByTestId("edit-chapter-s2")).toContainText("The Thaw");
      await page.getByTestId("add-films-s2").click();
      await search.getByTestId("film-search-input").fill("bicycle thieves");
      await search.getByTestId(`film-add-${BICYCLE_THIEVES}`).click();
      await search.getByTestId("film-search-done").click();
      await expect(page.getByTestId("film-count")).toHaveText("2 of 200 films · 2 chapters");
      await page.getByTestId("edit-chapter-open-s2").click();
      await page.getByTestId("chapter-sheet").getByTestId("chapter-delete").click();
      await expect(page.getByTestId("confirm-dialog")).toContainText("Delete chapter II?");
      await page.getByTestId("confirm-dialog-confirm").click();
      await expect(page.getByTestId("edit-chapter-s2")).toHaveCount(0);
      await expect(page.getByTestId("film-count")).toHaveText("1 of 200 films · 1 chapter");
      await toast(page).getByRole("button", { name: "Undo" }).click();
      await expect(page.getByTestId(`edit-film-${BICYCLE_THIEVES}`)).toBeVisible();
      await expect(page.getByTestId("film-count")).toHaveText("2 of 200 films · 2 chapters");
      // Films move across chapters with the arrows.
      await page.getByTestId(`film-up-${BICYCLE_THIEVES}`).click();
      await expect(page.getByTestId("edit-chapter-s1").getByTestId(`edit-film-${BICYCLE_THIEVES}`)).toBeVisible();

      const editor = page.getByTestId("list-editor");
      await editor.getByTestId("editor-mode").getByRole("tab", { name: "Preview" }).click();
      await expect(editor.getByTestId("editorial-title")).toHaveText("Cold War Cinema");
      await expect(editor.getByTestId(`editorial-film-${THIRD_MAN}`)).toContainText("1948 · Vienna");
      await expect(editor.getByTestId(`editorial-save-${THIRD_MAN}`)).toHaveCount(0); // no actions in previews
      await editor.getByTestId("editor-mode").getByRole("tab", { name: "Edit" }).click();
      await expect(page.getByTestId("save-state")).toHaveText(/^Saved /);
      await page.getByTestId("publish-list").click();
      await page.getByTestId("confirm-dialog-confirm").click();
      await expect(page.getByTestId("editor-status")).toHaveText("Published");
    });

    await test.step("order the shelf from the desk", async () => {
      await page.goto("/editor");
      const lists = page.getByTestId("editor-lists");
      await expect(lists.getByTestId(`draft-status-${WW2}`)).toHaveText("Published");
      await expect(lists.getByTestId(`draft-status-${COLD_WAR}`)).toHaveText("Published");
      const top = async (slug: string) => (await lists.getByTestId(`draft-${slug}`).boundingBox())?.y ?? 0;
      // The shelf order arrives with the lists; wait for it to settle.
      await expect.poll(async () => (await top(WW2)) < (await top(COLD_WAR))).toBe(true);
      await lists.getByTestId(`up-${COLD_WAR}`).click();
      await expect.poll(async () => (await top(COLD_WAR)) < (await top(WW2))).toBe(true);
    });

    await test.step("signed out: Discover, the Editor's Choice tab and the list page", async () => {
      const { context: guestContext, page: guest } = await newPage(browser);
      const guestErrors = trackErrors(guest);
      await guest.goto("/");
      // Published lists come first, in the desk's order; the third is the first built-in list left.
      const picks = guest.getByTestId("editors-choice-picks");
      await expect(picks.locator('[data-testid^="editors-choice-pick-"]')).toHaveCount(3);
      await expect(picks.getByTestId(`editors-choice-pick-${COLD_WAR}`)).toContainText("Cold War Cinema");
      await expect(picks.getByTestId(`editors-choice-pick-${WW2}`)).toContainText("World War II in Cinema");
      await expect(picks.getByTestId("editors-choice-pick-lost-money-won-hearts")).toBeVisible();
      // The published World War II list replaces the built-in one: 2 published + 10 built-in.
      await expect(guest.getByTestId("editors-choice-all")).toContainText("All 12 lists");

      await visible(guest.getByTestId("tab-editors-choice")).click();
      await expect(guest).toHaveURL(/\/editors-choice$/);
      const shelf = guest.getByTestId("editors-choice-shelf");
      await expect(shelf.getByTestId(`editorial-card-${COLD_WAR}`)).toBeVisible();
      await expect(shelf.locator('[data-testid^="editorial-card-"]')).toHaveCount(12);
      await expect(shelf.locator('[data-testid^="editorial-card-"]').first()).toHaveAttribute("data-testid", `editorial-card-${COLD_WAR}`);
      await shelf.getByTestId(`editorial-card-${WW2}`).click();

      await expect(guest).toHaveURL(new RegExp(`/editors-choice/${WW2}$`));
      const list = visible(guest.getByTestId("editorial-list"));
      await expect(list.getByTestId("editorial-title")).toHaveText("World War II in Cinema");
      await expect(list.getByTestId("editorial-meta")).toHaveText(/^69 films · 7 chapters · 1918–1950s · Curated by /);
      await expect(list).toContainText("Editor’s Choice · A history in 69 films");
      await expect(list.getByTestId("editorial-chapter-the-long-fuse")).toContainText("The Long Fuse");
      await expect(list.getByTestId("editorial-chapter-aftermath")).toContainText("Aftermath");
      await expect(list.getByTestId(`editorial-film-${DUNKIRK}`)).toContainText("May–June 1940 · France");
      await expect(list.getByText("Sign in to save these films and keep track of the ones you’ve seen.")).toBeVisible();
      await expect(list.getByTestId(`editorial-seen-${DUNKIRK}`)).toHaveCount(0);
      await guest.screenshot({ path: "test-results/editorial-list.png" });

      // A direct link works too (static page, then live data).
      await guest.goto(`/editors-choice/${COLD_WAR}`);
      await expect(visible(guest.getByTestId("editorial-list")).getByTestId(`editorial-film-${THIRD_MAN}`)).toContainText("Occupied Vienna");
      await guest.goto("/editors-choice/no-such-list");
      await expect(visible(guest.getByTestId("editorial-not-found"))).toBeVisible();
      expect(guestErrors).toEqual([]);
      await guestContext.close();
    });

    await test.step("on a phone Editor’s Choice and the list fit the screen", async () => {
      const phone = await browser.newContext({ viewport: { width: 375, height: 812 } });
      const small = patchPage(await phone.newPage());
      for (const path of ["/", "/editors-choice", `/editors-choice/${WW2}`]) {
        await small.goto(path);
        await small.waitForTimeout(800);
        expect(await overflow(small), `horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
      }
      // The list page's header slides away while scrolling down and comes back on the way up.
      const list = visible(small.getByTestId("editorial-list"));
      const header = visible(small.getByTestId("theme-toggle"));
      await expect(header).toBeInViewport();
      await wheel(small, list, 900);
      await expect(header).not.toBeInViewport();
      await wheel(small, list, -120);
      await expect(header).toBeInViewport();
      await small.goto("/");
      await expect(visible(small.getByTestId("tab-editors-choice"))).toContainText("Picks");
      await expect(small.getByTestId(`editors-choice-pick-${COLD_WAR}`)).toBeVisible();
      await small.screenshot({ path: "test-results/editorial-phone-discover.png" });
      await phone.close();
    });

    await test.step("signed in: save films and mark them seen", async () => {
      const viewer = await newUserPage(browser, "viewer");
      await viewer.page.goto(`/editors-choice/${WW2}`);
      const list = visible(viewer.page.getByTestId("editorial-list"));
      await expect(list.getByTestId("editorial-progress")).toContainText("None of the 69 seen yet");
      await list.getByTestId(`editorial-seen-${DUNKIRK}`).click();
      await expect(toast(viewer.page)).toContainText("Marked “Dunkirk” as seen");
      await expect(list.getByTestId("editorial-progress")).toContainText("Seen 1 of 69");
      await list.getByTestId("editorial-chapter-blitzkrieg").scrollIntoViewIfNeeded();
      await viewer.page.screenshot({ path: "test-results/editorial-list-signed-in.png" });
      await list.getByTestId("editorial-show").getByRole("tab", { name: /^Seen/ }).click();
      await expect(list.getByTestId(`editorial-film-${DUNKIRK}`)).toBeVisible();
      await expect(list.getByTestId(`editorial-film-${WIND_RISES}`)).toHaveCount(0);
      await list.getByTestId("editorial-show").getByRole("tab", { name: /^All/ }).click();
      await list.getByTestId(`editorial-save-${WIND_RISES}`).click();
      await expect(toast(viewer.page)).toContainText("The Wind Rises");
      // Not an editor: the desk stays locked and drafts stay private.
      await viewer.page.goto("/editor");
      await expect(viewer.page.getByTestId("not-an-editor")).toBeVisible();
      await viewer.page.goto(`/editor/${WW2}`);
      await expect(viewer.page.getByTestId("not-an-editor")).toBeVisible();
      await viewer.context.close();
    });

    await test.step("unpublish and delete", async () => {
      await page.goto(`/editor/${COLD_WAR}`);
      await page.getByTestId("unpublish-list").click();
      await page.getByTestId("confirm-dialog-confirm").click();
      await expect(page.getByTestId("editor-status")).toHaveText("Draft");
      await page.getByTestId("delete-list").click();
      await page.getByTestId("confirm-dialog-confirm").click();
      await expect(page).toHaveURL(/\/editor$/);
      await expect(page.getByTestId(`draft-${COLD_WAR}`)).toHaveCount(0);
      // Leave only the built-in lists on the shelf: the built-in World War II list is back.
      await page.goto(`/editor/${WW2}`);
      await page.getByTestId("delete-list").click();
      await page.getByTestId("confirm-dialog-confirm").click();
      await expect(page).toHaveURL(/\/editor$/);
      await expect(page.getByTestId(`starter-${WW2}`)).toBeVisible();
      await page.goto(`/editors-choice/${WW2}`);
      await expect(visible(page.getByTestId("editorial-list"))).toContainText("Editor’s Choice · A chronological history");
    });

    expect(errors).toEqual([]);
    await context.close();
  });

  test("signed out, the editor's desk asks for an editor account", async ({ page }) => {
    await page.goto("/editor");
    await expect(visible(page.getByTestId("sign-in-prompt"))).toContainText("Editor’s desk");
  });
});

