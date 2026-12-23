import { expect, openMoreFilters, test, trackErrors } from "./helpers";

const grid = (page: import("@playwright/test").Page) => page.getByTestId("movie-grid");
const card = (page: import("@playwright/test").Page, title: string) =>
  grid(page).getByRole("link", { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(,|$)`) });

test.describe("cinephile filters", () => {
  test("lenses apply curated filters in one tap, and toggle off", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?view=grid");
    await page.getByTestId("lens-neo-noir").click();
    await expect(page.getByRole("heading", { name: "Neo-noir" })).toBeVisible();
    await expect(page).toHaveURL(/keywords=207268/);
    await expect(card(page, "Blade Runner")).toBeVisible();
    await expect(card(page, "Memento")).toBeVisible();
    await expect(card(page, "Toy Story")).toHaveCount(0);
    await page.getByTestId("lens-neo-noir").click();
    await expect(page.getByRole("heading", { name: "Now showing" })).toBeVisible();
    await expect(page).not.toHaveURL(/keywords=/);
    expect(errors).toEqual([]);
  });

  test("filmography by role, excluded genres, labels that survive a reload", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?view=grid");
    await page.getByTestId("open-filters").click();
    const sheet = page.getByTestId("filter-sheet");
    await sheet.getByTestId("people-search").fill("nolan");
    await sheet.getByTestId("people-search-result-525").click();
    // A director is added in the director role.
    await expect(sheet.getByTestId("person-525-role-director")).toHaveAttribute("aria-checked", "true");
    // Tap twice: exclude science fiction.
    await sheet.getByTestId("genre-878").click();
    await sheet.getByTestId("genre-878").click();
    await expect(sheet.getByTestId("genre-878")).toHaveAttribute("aria-checked", "mixed");
    await sheet.getByTestId("filters-apply").click();

    await expect(page).toHaveURL(/people=525-director/);
    await expect(page).toHaveURL(/exclude=878/);
    const chips = page.getByTestId("active-filters");
    await expect(chips).toContainText("Directed by Christopher Nolan");
    await expect(chips).toContainText("Not Science Fiction");
    await expect(card(page, "The Dark Knight")).toBeVisible();
    await expect(card(page, "Memento")).toBeVisible();
    await expect(card(page, "Oppenheimer")).toBeVisible();
    await expect(card(page, "Inception")).toHaveCount(0);
    await expect(page.getByTestId("end-of-results")).toBeVisible();

    // Names come back from the server after a reload (only ids are in the URL).
    await page.reload();
    await expect(page.getByTestId("active-filters")).toContainText("Directed by Christopher Nolan");
    expect(errors).toEqual([]);
  });

  test("movie credits, themes and studios link to filmographies and filters", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/movie/27205");
    await expect(page.getByTestId("credit-director-525")).toHaveText("Christopher Nolan");
    await page.getByTestId("credit-cinematography-11114").click();
    await expect(page.getByRole("heading", { name: "Shot by Wally Pfister" })).toBeVisible();
    for (const title of ["Inception", "The Dark Knight", "The Prestige", "Memento"]) await expect(card(page, title)).toBeVisible();
    await expect(card(page, "Interstellar")).toHaveCount(0);

    await page.goto("/movie/27205");
    await page.getByTestId("movie-studio-174").click();
    await expect(page.getByRole("heading", { name: "Warner Bros. Pictures" })).toBeVisible();
    await expect(card(page, "The Matrix")).toBeVisible();

    await page.goto("/movie/78");
    await page.getByTestId("movie-theme-207268").click();
    await expect(page.getByRole("heading", { name: "Neo-noir" })).toBeVisible();
    await expect(card(page, "Pulp Fiction")).toBeVisible();

    await page.goto("/movie/27205");
    await page.getByTestId("cast-6193").click();
    await expect(page.getByRole("heading", { name: "Starring Leonardo DiCaprio" })).toBeVisible();
    await expect(card(page, "Inception")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("country of origin, themes and studios from the filter sheet", async ({ page }) => {
    await page.goto("/?view=grid");
    await page.getByTestId("open-filters").click();
    const sheet = page.getByTestId("filter-sheet");
    await openMoreFilters(sheet);
    await sheet.getByTestId("country-KR").click();
    await sheet.getByTestId("filters-apply").click();
    await expect(page.getByRole("heading", { name: "Made in South Korea" })).toBeVisible();
    await expect(card(page, "Parasite")).toBeVisible();
    await expect(card(page, "Oldboy")).toBeVisible();

    // A second country adds its films (TMDB takes one country per query; the server merges them).
    await page.getByTestId("open-filters").click();
    await sheet.getByTestId("country-JP").click();
    await sheet.getByTestId("filters-apply").click();
    await expect(page).toHaveURL(/country=JP(,|%2C)KR/);
    await expect(page.getByRole("heading", { name: "Made in Japan or South Korea" })).toBeVisible();
    await expect(card(page, "Parasite")).toBeVisible();
    await expect(card(page, "Spirited Away")).toBeVisible();
    await expect(card(page, "Amélie")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Remove filter Made in Japan" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove filter Made in South Korea" })).toBeVisible();

    await page.getByTestId("open-filters").click();
    await sheet.getByTestId("country-any").click();
    await sheet.getByTestId("studio-search").fill("ghibli");
    await sheet.getByTestId("studio-search-result-10342").click();
    await sheet.getByTestId("filters-apply").click();
    await expect(page.getByRole("heading", { name: "Studio Ghibli" })).toBeVisible();
    await expect(card(page, "Spirited Away")).toBeVisible();
    await expect(card(page, "Howl's Moving Castle")).toBeVisible();
  });
});
