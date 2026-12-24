import {
  buttonLook,
  DANGER_FILLS,
  expect,
  expectFits,
  expectQuietDanger,
  findOverflow,
  makeEditor,
  newPage,
  newUserPage,
  patchPage,
  test,
  toast,
  trackErrors,
  visible,
  wheel,
} from "./helpers";

const WW2 = "world-war-ii-in-cinema";
const COLD_WAR = "cold-war-cinema";
const DUNKIRK = 374720;
const WIND_RISES = 149870;
const THIRD_MAN = 1092; // in the mock TMDB catalogue
const BICYCLE_THIEVES = 5156;
const BUILT_IN_COUNT = 11; // Editor's Choice lists that come with the app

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

      // New list is the one Main; each built-in list's Create draft is Secondary and View the shelf is Quiet.
      const look = (id: string) =>
        page.getByTestId(id).evaluate((el) => {
          const style = getComputedStyle(el);
          return { fill: style.backgroundColor, edge: style.borderTopWidth, height: el.getBoundingClientRect().height };
        });
      const main = await look("new-list");
      expect(main.fill).not.toBe("rgba(0, 0, 0, 0)");
      const fills = await page.getByTestId("editor-desk").getByRole("button").evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
      expect(fills.filter((fill) => fill === main.fill)).toHaveLength(1);
      for (const slug of [WW2, "coming-of-age-canon", "so-bad-its-good"]) {
        const secondary = await look(`use-starter-${slug}`);
        expect(secondary.fill).toBe("rgba(0, 0, 0, 0)");
        expect(secondary.edge).toBe("1px");
        expect(secondary.height).toBeGreaterThanOrEqual(44);
      }
      const quiet = await page.getByRole("button", { name: "View the shelf" }).evaluate((el) => {
        const style = getComputedStyle(el);
        return { fill: style.backgroundColor, edge: style.borderTopWidth };
      });
      expect(quiet).toEqual({ fill: "rgba(0, 0, 0, 0)", edge: "0px" });
      await expect(page.getByRole("heading", { name: "Editor’s Choice", level: 1 })).toBeVisible();
      // Nothing, in mono or otherwise, sits above the title.
      expect(await page.getByRole("heading", { name: "Editor’s Choice", level: 1 }).evaluate((el) => el.previousElementSibling === null)).toBe(true);
      await expect(page.getByText("Editor’s desk", { exact: true })).toHaveCount(0);
      await page.setViewportSize({ width: 320, height: 700 });
      await expectFits(page);
      await page.setViewportSize({ width: 1280, height: 720 });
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

      await guest.getByTestId("editors-choice-all").click();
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
        expect(await small.evaluate(findOverflow, ""), `overflow on ${path}`).toEqual([]);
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
      await expect(small.getByTestId("editors-choice-all")).toBeVisible();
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
      // The way into the delete is Quiet in the danger tone; Main danger is only inside the confirmation.
      await expectQuietDanger(page.getByTestId("delete-list"));
      await page.getByTestId("delete-list").click();
      expect(DANGER_FILLS).toContain((await buttonLook(page.getByTestId("confirm-dialog-confirm"))).fill);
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

  test("an editor programmes the top of Discover: featured lists, lenses, heading and the shelf", async ({ browser }) => {
    test.setTimeout(240_000);
    const { context, page } = await newUserPage(browser, "programmer");
    const errors = trackErrors(page);
    const { context: guestContext, page: guest } = await newPage(browser);
    const guestErrors = trackErrors(guest);
    const lensIds = (p: import("@playwright/test").Page) =>
      p
        .getByTestId("lenses")
        .locator('[data-testid^="lens-"]')
        .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-testid")!.replace(/^lens-/, "")));

    let builtInLenses: string[] = [];
    await test.step("without a programme, Discover shows the built-in heading, lenses and lists", async () => {
      await guest.goto("/?view=grid");
      await expect(guest.getByTestId("discover-title")).toHaveText("Now showing");
      // No built-in eyebrow: an editor's own still shows (below).
      await expect(guest.getByTestId("discover-eyebrow")).toHaveCount(0);
      await expect(guest.getByTestId("lens-hidden-gems")).toBeVisible();
      builtInLenses = await lensIds(guest);
      expect(builtInLenses.slice(0, 3)).toEqual(["hidden-gems", "the-canon", "internet-hated-it"]);
      expect(builtInLenses).toContain("slow-burn");
      // The strip is on the cards view, the front page.
      await guest.goto("/");
      await expect(guest.getByTestId("editors-choice-picks").locator('[data-testid^="editors-choice-pick-"]').first()).toHaveAttribute(
        "data-testid",
        `editors-choice-pick-${WW2}`,
      );
    });

    await test.step("the editor starts the programme from the desk", async () => {
      await page.goto("/editor");
      await expect(page.getByTestId("not-an-editor")).toBeVisible();
      const uid = ((await page.getByTestId("editor-uid").textContent()) ?? "").trim();
      await makeEditor(uid);
      const card = page.getByTestId("programme-card");
      await expect(card.getByTestId("programme-summary")).toContainText("the built-in programme");
      await card.getByTestId("programme-start").click();
      await expect(page).toHaveURL(/\/editor\/programme$/);
      await expect(page.getByTestId("programme-status")).toHaveText("Draft");
      // It starts as a copy of what Discover shows now.
      await expect(page.getByTestId("programme-title")).toHaveValue("Now showing");
      await expect(page.getByTestId("programme-lenses").locator('[data-testid^="programme-lens-"]')).toHaveCount(builtInLenses.length);
      await expect(page.getByTestId(`programme-fill-${WW2}`)).toBeVisible();
    });

    await test.step("feature a list, leave a built-in list off the shelf", async () => {
      await page.getByTestId("feature-lists").click();
      const sheet = page.getByTestId("feature-list-sheet");
      await sheet.getByTestId("feature-so-bad-its-good").click();
      await expect(sheet.getByTestId("feature-so-bad-its-good")).toContainText("Featured · 1");
      await sheet.getByTestId("feature-list-done").click();
      await expect(page.getByTestId("programme-pick-so-bad-its-good")).toContainText("Featured · 1");
      await expect(page.getByTestId(`programme-fill-${WW2}`)).toBeVisible();
      await page.getByTestId("shelf-nineties-kids").click();
    });

    await test.step("reorder, remove and add lenses; an unfinished lens holds back publishing", async () => {
      await page.getByTestId("lens-up-the-canon").click();
      await expect(page.getByTestId("programme-lens-the-canon")).toContainText("No. 01");
      await page.getByTestId("lens-remove-slow-burn").click();
      await expect(toast(page)).toContainText("Removed “Slow burn”");
      await expect(page.getByTestId("programme-lens-slow-burn")).toHaveCount(0);
      await expect(page.getByTestId("lens-restore-slow-burn")).toBeVisible();

      await page.getByTestId("add-lens").click();
      const create = page.getByTestId("new-lens-sheet");
      await create.getByTestId("new-lens-title").fill("Cold War thrillers");
      await create.getByTestId("new-lens-blurb").fill("Spies in from the cold");
      await create.getByTestId("new-lens-submit").click();
      // Straight on to its filters.
      const filters = page.getByTestId("filter-sheet");
      await expect(filters).toBeVisible();
      await page.getByTestId("filters-apply").click();
      const lens = page.getByTestId("programme-lens-cold-war-thrillers");
      await expect(lens.getByTestId("lens-problem-cold-war-thrillers")).toHaveText("Choose at least one filter.");
      // An open lens's Done is Secondary: Publish stays the programme's only Main.
      const toggle = lens.getByTestId("lens-edit-cold-war-thrillers");
      if (!/Done/.test((await toggle.textContent()) ?? "")) await toggle.click();
      await expect(toggle).toContainText("Done");
      const fill = (id: string) => page.getByTestId(id).evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(await fill("lens-edit-cold-war-thrillers")).toBe("rgba(0, 0, 0, 0)");
      const publishFill = await fill("publish-programme");
      expect(publishFill).not.toBe("rgba(0, 0, 0, 0)");
      const fills = await page.getByRole("button").evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
      expect(fills.filter((f) => f === publishFill)).toHaveLength(1);
      await page.getByTestId("publish-programme").click();
      await expect(toast(page)).toContainText(/Lens No\. \d+: Choose at least one filter\./);
      await expect(page.getByTestId("programme-status")).toHaveText("Draft");

      await lens.getByTestId("lens-filters-cold-war-thrillers").click();
      await filters.getByTestId("genre-53").click();
      await filters.getByTestId("decade-1980").click();
      await filters.getByTestId("filters-apply").click();
      await expect(lens.getByTestId("lens-problem-cold-war-thrillers")).toHaveCount(0);
      await expect(lens.getByTestId("active-filters")).toContainText("Thriller");
      // How many films it finds, and the first of them.
      await expect(lens.getByTestId("lens-preview-count")).toHaveText(/^(About )?[\d,]+ films?, starting with:$/);
      await expect(lens.getByTestId("lens-preview")).toContainText("Aliens");
    });

    await test.step("write the heading, preview and publish", async () => {
      await page.getByTestId("programme-eyebrow").fill("This week");
      await page.getByTestId("programme-title").fill("Cold War nights");
      await page.getByTestId("programme-note").fill("Spies, walls and bombs, all week.");
      await expect(page.getByTestId("save-state")).toHaveText(/^Saved /);

      const editor = page.getByTestId("programme-editor");
      await editor.getByTestId("programme-mode").getByRole("tab", { name: "Preview" }).click();
      const preview = page.getByTestId("programme-preview");
      await expect(preview.getByTestId("discover-title")).toHaveText("Cold War nights");
      await expect(preview.getByTestId("editors-choice-pick-so-bad-its-good")).toBeVisible();
      await expect(preview.getByTestId("lens-cold-war-thrillers")).toBeVisible();
      await page.screenshot({ path: "test-results/programme-preview.png" });
      await editor.getByTestId("programme-mode").getByRole("tab", { name: "Edit" }).click();

      await page.getByTestId("publish-programme").click();
      await expect(page.getByTestId("confirm-dialog")).toContainText("Publish the programme?");
      await page.getByTestId("confirm-dialog-confirm").click();
      await expect(toast(page)).toContainText("Programme published");
      await expect(page.getByTestId("programme-status")).toHaveText("Published");
      await page.screenshot({ path: "test-results/programme-editor.png", fullPage: true });
    });

    await test.step("everyone sees the programme on Discover and the shelf", async () => {
      await guest.goto("/?view=grid");
      await expect(guest.getByTestId("discover-title")).toHaveText("Cold War nights");
      await expect(guest.getByTestId("discover-eyebrow")).toHaveText("This week");
      await expect(guest.getByTestId("discover-note")).toHaveText("Spies, walls and bombs, all week.");
      await expect(guest.getByTestId("lens-cold-war-thrillers")).toBeVisible();
      const ids = await lensIds(guest);
      expect(ids[0]).toBe("the-canon");
      expect(ids[1]).toBe("hidden-gems");
      expect(ids).not.toContain("slow-burn");
      expect(ids[ids.length - 1]).toBe("cold-war-thrillers");
      // The strip is on the cards view, the front page.
      await guest.goto("/");
      const picks = guest.getByTestId("editors-choice-picks").locator('[data-testid^="editors-choice-pick-"]');
      await expect(picks.first()).toHaveAttribute("data-testid", "editors-choice-pick-so-bad-its-good");
      await expect(guest.getByTestId("editors-choice-all")).toContainText(`All ${BUILT_IN_COUNT - 1} lists`);
      await guest.screenshot({ path: "test-results/programme-discover.png" });

      // The new lens is one tap away.
      await guest.goto("/?view=grid");
      await guest.getByTestId("lens-cold-war-thrillers").click();
      await expect(guest).toHaveURL(/genres=53/);
      await expect(guest).toHaveURL(/decades=1980s/);
      await expect(guest.getByTestId("discover-title")).toHaveText("Cold War thrillers");
      await expect(guest.getByTestId("discover-note")).toHaveText("Spies in from the cold");

      // The hidden built-in list is off the shelf, and its page is gone.
      await guest.goto("/editors-choice");
      const shelf = guest.getByTestId("editors-choice-shelf");
      await expect(shelf.locator('[data-testid^="editorial-card-"]')).toHaveCount(BUILT_IN_COUNT - 1);
      await expect(shelf.getByTestId("editorial-card-nineties-kids")).toHaveCount(0);
      await guest.goto("/editors-choice/nineties-kids");
      await expect(visible(guest.getByTestId("editorial-not-found"))).toBeVisible();
    });

    await test.step("changes wait in the draft and can be discarded", async () => {
      await page.getByTestId("programme-title").fill("Cold War weekend");
      await expect(page.getByTestId("programme-status")).toHaveText("Unpublished changes");
      await page.getByTestId("discard-programme").click();
      await page.getByTestId("confirm-dialog-confirm").click();
      await expect(page.getByTestId("programme-title")).toHaveValue("Cold War nights");
      await expect(page.getByTestId("programme-status")).toHaveText("Published");
      // The discard is an edit like any other: autosaved once typing pauses. A full page load before that
      // would read the server's draft, still holding "Cold War weekend" (the desk would say "Unpublished changes").
      await expect(page.getByTestId("save-state")).toHaveText(/^Saved /);
      await page.goto("/editor");
      await expect(page.getByTestId("programme-card-status")).toHaveText("Published");
      await expect(page.getByTestId("programme-summary")).toContainText("“Cold War nights”");
      await expect(page.getByTestId("starter-hidden-nineties-kids")).toBeVisible();
    });

    await test.step("unpublish, then delete: Discover is back to its built-in programme", async () => {
      await page.getByTestId("programme-edit").click();
      await page.getByTestId("unpublish-programme").click();
      await page.getByTestId("confirm-dialog-confirm").click();
      await expect(page.getByTestId("programme-status")).toHaveText("Draft");
      await guest.goto("/?view=grid");
      await expect(guest.getByTestId("discover-title")).toHaveText("Now showing");
      await expect(guest.getByTestId("lens-slow-burn")).toBeVisible();
      expect(await lensIds(guest)).toEqual(builtInLenses);
      // The strip is on the cards view, the front page.
      await guest.goto("/");
      await expect(guest.getByTestId("editors-choice-all")).toContainText(`All ${BUILT_IN_COUNT} lists`);

      await expectQuietDanger(page.getByTestId("delete-programme"));
      await page.getByTestId("delete-programme").click();
      expect(DANGER_FILLS).toContain((await buttonLook(page.getByTestId("confirm-dialog-confirm"))).fill);
      await page.getByTestId("confirm-dialog-confirm").click();
      await expect(page).toHaveURL(/\/editor$/);
      await expect(page.getByTestId("programme-start")).toBeVisible();
    });

    expect(errors).toEqual([]);
    expect(guestErrors).toEqual([]);
    await guestContext.close();
    await context.close();
  });

  test("signed out, the editor's desk asks for an editor account", async ({ page }) => {
    await page.goto("/editor");
    await expect(visible(page.getByTestId("sign-in-prompt"))).toContainText("Editor’s desk");
  });
});

