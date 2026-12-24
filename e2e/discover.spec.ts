import { devices } from "@playwright/test";
import { buttonLook, expect, expectFits, openMoreFilters, patchPage, test, trackErrors, TRANSPARENT, visible } from "./helpers";

const card = (page: import("@playwright/test").Page, title: string) =>
  page.getByTestId("movie-grid").getByRole("link", { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(,|$)`) });

test.describe("discovery", () => {
  test("search is debounced, matches partial titles, tolerates typos and handles no results", async ({ page }) => {
    const errors = trackErrors(page);
    const searches: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/movies/search")) searches.push(new URL(r.url()).searchParams.get("q") ?? "");
    });
    await page.goto("/?view=grid");
    await expect(page.getByRole("heading", { name: "Now showing" })).toBeVisible();

    await page.getByTestId("search-input").pressSequentially("godfath", { delay: 60 });
    await expect(page.getByRole("heading", { name: "Results for “godfath”" })).toBeVisible();
    await expect(card(page, "The Godfather")).toBeVisible();
    await expect(card(page, "The Godfather Part II")).toBeVisible();
    // Typing 7 characters produced at most a couple of API calls, not one per keystroke.
    expect(searches.length).toBeLessThanOrEqual(2);
    await expect(page).toHaveURL(/q=godfath/);

    // Suggestions dropdown navigates straight to a movie.
    await page.getByTestId("search-input").click();
    await page.getByTestId("search-suggestions").getByRole("link", { name: /The Godfather Part II/ }).click();
    await expect(page.getByTestId("movie-title")).toHaveText("The Godfather Part II");
    await page.goBack();

    await page.getByTestId("search-input").fill("interstelar");
    await expect(page.getByText(/Few exact matches for “interstelar”/)).toBeVisible();
    await expect(card(page, "Interstellar")).toBeVisible();

    await page.getByTestId("search-input").fill("zzzzqqqq");
    await expect(page.getByTestId("discover-empty")).toBeVisible();

    await page.getByRole("button", { name: "Clear" }).click();
    await expect(page.getByRole("heading", { name: "Now showing" })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("a /?q= link opens the grid with the search bar at the top", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?q=inception");
    await expect(page.getByRole("heading", { name: "Results for “inception”" })).toBeVisible();
    await expect(page.getByTestId("movie-grid").getByTestId("movie-card-27205")).toBeVisible();
    const search = page.getByTestId("search-input");
    await expect(search).toHaveValue("inception");
    expect((await search.boundingBox())!.y, "the search field at the top").toBeLessThan(150);
    await expect(page.getByTestId("explore-card")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("filters combine, persist in the URL across reloads and can be reset", async ({ page }) => {
    await page.goto("/?view=grid");
    await page.getByTestId("open-filters").click();
    const sheet = page.getByTestId("filter-sheet");
    await sheet.getByTestId("genre-16").click();
    await openMoreFilters(sheet);
    await sheet.getByTestId("language-ja").click();
    await sheet.getByTestId("rating-8").click();
    await sheet.getByTestId("year-from").fill("2000");
    await sheet.getByTestId("year-to").fill("2010");
    await sheet.getByTestId("filters-apply").click();

    await expect(page).toHaveURL(/genres=16/);
    await expect(page).toHaveURL(/language=ja/);
    await expect(page).toHaveURL(/ratingMin=8/);
    await expect(page).toHaveURL(/yearFrom=2000/);
    await expect(card(page, "Spirited Away")).toBeVisible();
    await expect(card(page, "Howl's Moving Castle")).toBeVisible();
    await expect(card(page, "Your Name.")).toHaveCount(0); // 2016 is outside the year range
    await expect(page.getByTestId("open-filters")).toHaveText(/Filters \(4\)/);

    await page.reload();
    await expect(page.getByTestId("active-filters")).toContainText("Animation");
    await expect(page.getByTestId("active-filters")).toContainText("2000–2010");
    await expect(card(page, "Spirited Away")).toBeVisible();

    // Remove one criterion: widen the years, "Your Name." appears.
    await page.getByRole("button", { name: "Remove filter 2000–2010" }).click();
    await expect(card(page, "Your Name.")).toBeVisible();
    await expect(page).not.toHaveURL(/yearFrom/);

    // Filters also work together with a text query.
    await page.getByTestId("search-input").fill("spirited");
    await expect(card(page, "Spirited Away")).toBeVisible();
    await page.getByTestId("search-input").fill("");

    await page.getByTestId("filters-clear-all").click();
    await expect(page.getByRole("heading", { name: "Now showing" })).toBeVisible();
    await expect(page).not.toHaveURL(/genres=/);
  });

  test("several languages, decades or age ratings find films matching any of them", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?view=grid");
    await page.getByTestId("open-filters").click();
    const sheet = page.getByTestId("filter-sheet");
    // English, Japanese or Chinese (Mandarin) comedies.
    await sheet.getByTestId("genre-35").click();
    await openMoreFilters(sheet);
    await sheet.getByTestId("language-en").click();
    await sheet.getByTestId("language-ja").click();
    await sheet.getByTestId("language-zh").click();
    await sheet.getByTestId("filters-apply").click();
    await expect(page).toHaveURL(/language=en(,|%2C)ja(,|%2C)zh/);
    const active = page.getByTestId("active-filters");
    for (const name of ["Comedy", "English", "Japanese", "Mandarin"]) await expect(active).toContainText(name);
    await expect(card(page, "Forrest Gump")).toBeVisible();
    await expect(card(page, "Parasite")).toHaveCount(0); // a Korean comedy
    await expect(page.getByTestId("open-filters")).toHaveText(/Filters \(2\)/);

    // Each language is its own chip: without English, the Japanese and Mandarin comedies remain.
    await page.getByRole("button", { name: "Remove filter English" }).click();
    await expect(page).toHaveURL(/language=ja(,|%2C)zh/);
    await expect(card(page, "Tampopo")).toBeVisible();
    await expect(card(page, "Eat Drink Man Woman")).toBeVisible();
    await expect(card(page, "Forrest Gump")).toHaveCount(0);

    // "Chinese" finds Mandarin and Cantonese in the language search.
    await page.getByTestId("open-filters").click();
    await sheet.getByRole("button", { name: /Show all \d+ languages/ }).click();
    await sheet.getByLabel("Search languages").fill("chinese");
    await expect(sheet.getByTestId("language-zh")).toBeVisible();
    await expect(sheet.getByTestId("language-cn")).toBeVisible();
    await expect(sheet.getByTestId("language-ja")).toHaveCount(0);

    // Separate decades and several age ratings: the 1970s or the 1990s, rated G or R.
    await sheet.getByTestId("filters-reset").click();
    await sheet.getByTestId("decade-1970").click();
    await sheet.getByTestId("decade-1990").click();
    await sheet.getByTestId("cert-G").click();
    await sheet.getByTestId("cert-R").click();
    await sheet.getByTestId("filters-apply").click();
    await expect(page).toHaveURL(/decades=1970s(,|%2C)1990s/);
    await expect(page).toHaveURL(/certification=G(,|%2C)R/);
    await expect(card(page, "The Godfather")).toBeVisible(); // 1972, R
    await expect(card(page, "The Shawshank Redemption")).toBeVisible(); // 1994, R
    await expect(card(page, "Toy Story")).toBeVisible(); // 1995, G
    await expect(card(page, "Forrest Gump")).toHaveCount(0); // 1994, PG-13
    await expect(card(page, "Inception")).toHaveCount(0); // 2010
    for (const name of ["1970s", "1990s", "Rated G", "Rated R"]) await expect(active).toContainText(name);

    // Typing a range replaces the decade chips.
    await page.getByTestId("open-filters").click();
    await sheet.getByTestId("year-from").fill("1980");
    await sheet.getByTestId("filters-apply").click();
    await expect(page).not.toHaveURL(/decades=/);
    await expect(page).toHaveURL(/yearFrom=1980/);
    expect(errors).toEqual([]);
  });

  test("runtime and age rating filters also apply to text search", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/");
    // The search under the cards opens the grid with its field focused; a search lists its results there.
    await page.getByTestId("open-search").click();
    await page.getByTestId("search-input").fill("matrix");
    await expect(card(page, "The Matrix")).toBeVisible();

    // Both Matrix films run under 151 minutes.
    await page.getByTestId("open-filters").click();
    const sheet = page.getByTestId("filter-sheet");
    await openMoreFilters(sheet);
    await sheet.getByTestId("runtime-long").click();
    await sheet.getByTestId("filters-apply").click();
    await expect(page).toHaveURL(/runtime=long/);
    await expect(page.getByTestId("discover-empty")).toBeVisible();

    // Lengths add up: 90–150 minutes or over 150.
    await page.getByTestId("open-filters").click();
    await sheet.getByTestId("runtime-medium").click();
    await sheet.getByTestId("cert-R").click();
    await sheet.getByTestId("filters-apply").click();
    await expect(page).toHaveURL(/runtime=medium(,|%2C)long/);
    await expect(page).toHaveURL(/certification=R/);
    await expect(card(page, "The Matrix")).toBeVisible();
    await expect(card(page, "The Matrix Reloaded")).toBeVisible();

    // A broad query: results beyond the first page keep loading (by cursor), without duplicates.
    await page.getByTestId("open-filters").click();
    await sheet.getByTestId("cert-any").click();
    await sheet.getByTestId("runtime-medium").click(); // back to over 150 minutes only
    await sheet.getByTestId("filters-apply").click();
    await page.getByTestId("search-input").fill("the");
    await expect(card(page, "The Godfather")).toBeVisible();
    await expect(card(page, "The Matrix")).toHaveCount(0);
    const cards = page.getByTestId("movie-grid").getByTestId(/^movie-card-/);
    await page.getByTestId("movie-grid").hover();
    for (let i = 0; i < 20 && (await cards.count()) <= 30; i++) {
      await page.mouse.wheel(0, 1500);
      await page.waitForTimeout(300);
    }
    await expect.poll(() => cards.count()).toBeGreaterThan(30);
    const ids = await cards.evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    expect(new Set(ids).size).toBe(ids.length);
    expect(errors).toEqual([]);
  });

  test("infinite scroll loads further pages without duplicates", async ({ page }) => {
    await page.goto("/?view=grid");
    const cards = page.getByTestId("movie-grid").getByTestId(/^movie-card-/);
    await expect(cards.first()).toBeVisible();
    // Without scrolling, at most the next page is prefetched (when the end of
    // the first page is already near); nothing keeps loading on its own.
    await page.waitForTimeout(1500);
    const initial = await cards.count();
    expect(initial).toBeGreaterThanOrEqual(20);
    expect(initial).toBeLessThanOrEqual(40);
    // Scroll like a person does (wheel events), until two more pages loaded.
    await page.getByTestId("movie-grid").hover();
    for (let i = 0; i < 15 && (await cards.count()) <= initial + 20; i++) {
      await page.mouse.wheel(0, 1200);
      await page.waitForTimeout(300);
    }
    await expect.poll(() => cards.count()).toBeGreaterThan(initial + 20);
    const ids = await cards.evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("tall screens keep loading until the viewport is filled", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 2600 } });
    const page = patchPage(await context.newPage());
    await page.goto("/?view=grid");
    const cards = page.getByTestId("movie-grid").getByTestId(/^movie-card-/);
    await expect(cards.first()).toBeVisible();
    // No scrolling: the first page (3 rows) doesn't fill 2600px, so more load automatically.
    await expect.poll(() => cards.count()).toBeGreaterThan(20);
    await context.close();
  });

  test("API failures show a recoverable error state", async ({ page }) => {
    await page.route("**/api/movies/discover**", (route) =>
      route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "upstream_unavailable", message: "The movie database is having problems right now." } }) }),
    );
    await page.goto("/?view=grid");
    await expect(page.getByText("The movie database is having problems right now.")).toBeVisible();
    await page.unroute("**/api/movies/discover**");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("movie-grid").getByTestId(/^movie-card-/).first()).toBeVisible();
  });

  test("Filters opens on Sort, Streaming, Genres, Era and Who made it; More filters holds the rest, and opens by itself when one of them is set", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?view=grid");
    await page.getByTestId("open-filters").click();
    const sheet = page.getByTestId("filter-sheet");
    const heading = (name: string) => sheet.getByRole("heading", { name, exact: true });
    const FIRST = ["Sort", "Streaming", "Genres", "Era", "Who made it"];
    // Labels that keep their meaning: what a theme chip can be (a movement too), whose country, which language, whose ratings.
    const MORE = ["Themes & movements", "Studios", "Country of origin", "Original language", "Reception", "Runtime", "Age rating (US)"];
    for (const name of FIRST) await expect(heading(name)).toBeVisible();
    // In that order, top to bottom.
    const tops = await Promise.all(FIRST.map(async (name) => (await heading(name).boundingBox())!.y));
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    // Collapsed: the seven are not there; the toggle says so.
    const more = sheet.getByTestId("filters-more");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    for (const name of MORE) await expect(heading(name)).toHaveCount(0);
    expect((await more.boundingBox())!.y).toBeGreaterThan(tops[tops.length - 1]);

    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    for (const name of MORE) await expect(heading(name)).toBeVisible();
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect(heading("Runtime")).toHaveCount(0);

    // A filter that lives under More filters opens it by itself.
    await page.goto("/?view=grid&country=KR");
    await page.getByTestId("open-filters").click();
    await expect(sheet.getByTestId("filters-more")).toHaveAttribute("aria-expanded", "true");
    await expect(sheet.getByTestId("country-KR")).toBeVisible();
    for (const name of MORE) await expect(heading(name)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("the “Choose one or more” and “Choose any number” hints are gone", async ({ page }) => {
    await page.goto("/?view=grid");
    await page.getByTestId("open-filters").click();
    const sheet = page.getByTestId("filter-sheet");
    await openMoreFilters(sheet);
    await expect(sheet.getByTestId("runtime-any")).toBeVisible();
    await expect(sheet).not.toContainText("Choose one or more");
    await expect(sheet).not.toContainText("Choose any number");
  });

  test("the grid opens on films: at 390×844 a film is in the first viewport", async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 390, height: 844 } });
    const page = patchPage(await context.newPage());
    await page.goto("/?view=grid");
    await expect(page.getByTestId("movie-grid").locator('[data-testid^="movie-card-"]').first()).toBeInViewport();
    await context.close();
  });

  test("at 320 px the grid with Filters open fits the window", async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 320, height: 640 } });
    const page = patchPage(await context.newPage());
    await page.goto("/?view=grid");
    await expect(page.getByTestId("movie-grid").locator('[data-testid^="movie-card-"]').first()).toBeVisible();
    await expectFits(page);
    await page.getByTestId("open-filters").click();
    const sheet = page.getByTestId("filter-sheet");
    await expect(sheet).toBeVisible();
    await openMoreFilters(sheet);
    await expectFits(page);
    expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await context.close();
  });

  test("movie details show full metadata; unknown movies show not-found", async ({ page }) => {
    await page.goto("/movie/27205");
    await expect(page.getByTestId("movie-title")).toHaveText("Inception");
    await expect(page.getByText("2010 · PG-13 · 2h 28m · English".replace(/ · /g, "  ·  "))).toBeVisible();
    await expect(page.getByTestId("credit-director-525")).toHaveText("Christopher Nolan");
    await expect(page.getByRole("heading", { name: "Cast" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "More like this" })).toBeVisible();
    // Signed-out users are sent to sign in when trying to save.
    await page.getByTestId("save-movie").click();
    await expect(page).toHaveURL(/\/login\?redirect=/);

    await page.goto("/movie/999999");
    await expect(page.getByText("Movie not found")).toBeVisible();
    await page.goto("/movie/not-a-number");
    await expect(page.getByText("Movie not found")).toBeVisible();
  });
});

test("the search row looks the same over the cards as in the grid: Filters is Secondary, Main once a filter is on, and the filter chips match", async ({ page }) => {
  const errors = trackErrors(page);
  // The page is drawn before it reads its address (cards, no filters), so each look waits for the view and the filter count.
  const filtersLook = async (url: string) => {
    await page.goto(url);
    const params = new URL(url, "http://x").searchParams;
    await expect(visible(page.getByTestId(params.get("view") === "grid" ? "movie-grid" : "explore-card")).first()).toBeVisible();
    const filters = visible(page.getByTestId("open-filters")).first();
    await expect(filters).toHaveText(params.has("country") ? /Filters \(1\)/ : /^\W*Filters$/);
    return buttonLook(filters);
  };
  const chipLook = async () => buttonLook(visible(page.getByTestId("active-filters")).first().getByRole("button", { name: /^Remove filter / }).first());

  const edge = (box: import("@playwright/test").Locator) => box.evaluate((el) => ({ color: getComputedStyle(el).borderTopColor, height: el.getBoundingClientRect().height }));

  const overCards = await filtersLook("/");
  // The search stand-in over the cards has the grid field's edge and height.
  const standIn = await edge(visible(page.getByTestId("open-search")).first());
  const inGrid = await filtersLook("/?view=grid");
  const field = await edge(visible(page.getByTestId("search-input")).first().locator(".."));
  expect(inGrid).toMatchObject({ fill: TRANSPARENT, edge: "1px", height: 44 });
  expect(overCards).toEqual(inGrid);
  expect(standIn).toEqual(field);

  const onOverCards = await filtersLook("/?country=KR");
  const chipOverCards = await chipLook();
  const onInGrid = await filtersLook("/?view=grid&country=KR");
  const chipInGrid = await chipLook();
  expect(onInGrid.fill).not.toBe(TRANSPARENT);
  expect(onInGrid.height).toBe(48);
  expect(onOverCards).toEqual(onInGrid);
  expect(chipOverCards).toEqual(chipInGrid);
  expect(errors).toEqual([]);
});

test("over the cards on the smallest phone the search stand-in is its icon alone, not a cut-off 'S…', and with room it shows its words", async ({ page }) => {
  const errors = trackErrors(page);
  // The words it shows: text longer than one character (an icon is one, drawn by the icon font).
  const words = (standIn: import("@playwright/test").Locator) =>
    standIn.evaluate((el) => Array.from(el.querySelectorAll("*")).filter((n) => n.children.length === 0 && (n.textContent ?? "").trim().length > 1).map((n) => n.textContent!.trim()));
  await page.setViewportSize({ width: 320, height: 700 });
  for (const url of ["/", "/?country=KR"]) {
    await page.goto(url);
    await expect(visible(page.getByTestId("explore-card")).first()).toBeVisible();
    if (url.includes("country")) await expect(visible(page.getByTestId("open-filters")).first()).toHaveText(/Filters \(1\)/);
    const standIn = visible(page.getByTestId("open-search")).first();
    await expect.poll(() => words(standIn), url).toEqual([]);
    await expect(standIn).toHaveAccessibleName("Search movies");
  }
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto("/");
  await expect(visible(page.getByTestId("explore-card")).first()).toBeVisible();
  await expect.poll(() => words(visible(page.getByTestId("open-search")).first())).toEqual(["Search movies by title…"]);
  expect(errors).toEqual([]);
});
