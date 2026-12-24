import type { Page } from "@playwright/test";
import { addToLists, expect, newPage, openProfileSection, patchPage, register, signIn, test, trackErrors, uniqueUser, visible } from "./helpers";

const INCEPTION = 27205;
const MOOD_FOR_LOVE = 843;
const DDLJ = 19404; // nothing to stream in the US (mock data)
const CRITERION = 258;
const MUBI = 11;
const NETFLIX = 8;

const grid = (page: Page) => page.getByTestId("movie-grid");
const card = (page: Page, title: string) => grid(page).getByRole("link", { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(,|$)`) });

/** On Discover's grid: Filters, then Choose my services. Returns the services picker, in its sheet over Filters. */
async function chooseServices(page: Page) {
  await page.getByTestId("open-filters").click();
  await page.getByTestId("filter-sheet").getByTestId("choose-services").click();
  const sheet = page.getByTestId("services-sheet");
  await expect(sheet).toBeVisible();
  return sheet.getByTestId("streaming-settings");
}

test.describe("where to watch", () => {
  test("movie pages show streaming, rental and purchase offers, credited to JustWatch", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto(`/movie/${INCEPTION}`);
    const section = page.getByTestId("where-to-watch");
    await expect(section.getByTestId("watch-region")).toHaveText("United States of America");
    await expect(section.getByTestId(`watch-stream-${NETFLIX}`)).toContainText("Netflix");
    await expect(section.getByTestId("watch-stream")).toContainText("Max");
    await expect(section.getByTestId("watch-rent")).toContainText("Apple TV");
    await expect(section.getByTestId("watch-buy")).toContainText("Google Play Movies");
    await expect(section.getByTestId("justwatch-credit")).toHaveText("Where-to-watch data from JustWatch");
    await expect(section.getByTestId("watch-all-options")).toBeVisible();
    await expect(section.getByTestId("watch-on-mine")).toHaveCount(0);

    await page.goto(`/movie/${DDLJ}`);
    await expect(page.getByTestId("watch-none")).toContainText("isn't streaming, rentable or for sale in United States of America right now");
    expect(errors).toEqual([]);
  });

  test("signed out: services saved on the device drive movie pages, Discover and the filter sheet", async ({ page }) => {
    const errors = trackErrors(page);
    // Chosen in Discover's Filters.
    await page.goto("/?view=grid");
    const settings = await chooseServices(page);
    await expect(settings).toContainText("Saved on this device");
    await settings.getByTestId("service-search").fill("criterion");
    await settings.getByTestId(`service-${CRITERION}`).click();
    await expect(settings.getByTestId(`my-service-${CRITERION}`)).toBeVisible();
    // Kept on this device across reloads.
    await page.reload();
    await expect((await chooseServices(page)).getByTestId(`my-service-${CRITERION}`)).toBeVisible();

    await page.goto(`/movie/${MOOD_FOR_LOVE}`);
    await expect(page.getByTestId("watch-on-mine")).toHaveText("On your services: Criterion Channel");
    await expect(page.getByTestId(`watch-stream-${CRITERION}`)).toHaveAttribute("aria-label", "Criterion Channel, one of your services");
    await page.goto(`/movie/${INCEPTION}`);
    await expect(page.getByTestId("watch-not-mine")).toBeVisible();

    // One tap in Discover: only films streaming on my services.
    await page.goto("/?view=grid");
    await page.getByTestId("toggle-my-services").click();
    await expect(page).toHaveURL(new RegExp(`providers=${CRITERION}`));
    await expect(page).toHaveURL(/watchRegion=US/);
    await expect(page.getByRole("heading", { name: "On my services" })).toBeVisible();
    await expect(page.getByTestId("toggle-my-services")).toHaveAttribute("aria-checked", "true");
    // Text search keeps the filter: each candidate's offers are checked.
    await page.getByTestId("search-input").fill("the third man");
    await expect(card(page, "The Third Man")).toBeVisible();
    await page.getByTestId("search-input").fill("inception");
    await expect(page.getByTestId("discover-empty")).toBeVisible();
    await page.getByTestId("search-input").fill("");
    await page.getByTestId("toggle-my-services").click();
    await expect(page).not.toHaveURL(/providers=/);

    // Any services from the filter sheet; the chip names them.
    await page.getByTestId("open-filters").click();
    const sheet = page.getByTestId("filter-sheet");
    await sheet.getByTestId(`provider-${MUBI}`).click();
    await sheet.getByTestId("filters-apply").click();
    await expect(page).toHaveURL(new RegExp(`providers=${MUBI}`));
    await expect(page.getByTestId("active-filters")).toContainText("On MUBI");
    await page.getByTestId("search-input").fill("mood for love");
    await expect(card(page, "In the Mood for Love")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("signed in: services follow the account, by country, and badge the watchlist", async ({ browser }) => {
    test.setTimeout(180_000);
    const user = uniqueUser("streams");
    const { context, page } = await newPage(browser);
    const errors = trackErrors(page);
    // Chosen before signing up, in Discover's Filters: carried over to the new account.
    await page.goto("/?view=grid");
    const before = await chooseServices(page);
    await before.getByTestId(`service-${CRITERION}`).click();
    await expect(before.getByTestId(`my-service-${CRITERION}`)).toBeVisible();
    await register(page, user);
    await openProfileSection(page, "streaming");
    const settings = page.getByTestId("streaming-settings");
    await expect(settings.getByTestId(`my-service-${CRITERION}`)).toBeVisible();
    await expect(settings).not.toContainText("Saved on this device");

    // Badges and the "On my services" filter on a watchlist.
    await addToLists(page, MOOD_FOR_LOVE, ["Watchlist"]);
    await addToLists(page, INCEPTION, ["Watchlist"]);
    await page.goto("/lists");
    await page.getByTestId("list-card-Watchlist").click();
    await expect(page.getByTestId(`list-streaming-${MOOD_FOR_LOVE}`)).toHaveText("▶ On Criterion Channel");
    await expect(page.getByTestId(`list-streaming-${INCEPTION}`)).toHaveText("Streaming on Netflix +1");
    // A footnote: muted sans, not amber mono (mono is for metadata).
    for (const id of [MOOD_FOR_LOVE, INCEPTION]) {
      const look = await page.getByTestId(`list-streaming-${id}`).evaluate((el) => [getComputedStyle(el).fontFamily, getComputedStyle(el).color]);
      expect(look[0]).toMatch(/^InstrumentSans_400Regular/);
      // textMuted, dark or light.
      expect(["rgb(156, 146, 133)", "rgb(108, 99, 86)"]).toContain(look[1]);
    }
    await expect(page.getByTestId("list-only-mine")).toContainText("On my services (1)");
    // All / To watch / Watched, Sort and On my services share one row.
    const centre = async (id: string) => {
      const box = (await page.getByTestId(id).boundingBox())!;
      return box.y + box.height / 2;
    };
    expect(Math.abs((await centre("list-only-mine")) - (await centre("list-sort")))).toBeLessThan(4);
    await page.getByTestId("list-only-mine").click();
    await expect(page.getByTestId(`list-item-${MOOD_FOR_LOVE}`)).toBeVisible();
    await expect(page.getByTestId(`list-item-${INCEPTION}`)).toHaveCount(0);

    // Another country, another catalogue.
    await openProfileSection(page, "streaming");
    await settings.getByTestId("change-region").click();
    const regions = page.getByTestId("region-sheet");
    await regions.getByTestId("region-search").fill("united k");
    await regions.getByTestId("region-GB").click();
    await expect(settings.getByTestId("streaming-region")).toHaveText("United Kingdom");
    await expect(settings).toContainText("1 service you picked isn't offered in United Kingdom.");
    await settings.getByTestId(`service-${MUBI}`).click();
    await expect(settings.getByTestId(`my-service-${MUBI}`)).toBeVisible();
    await page.goto(`/movie/${MOOD_FOR_LOVE}`);
    await expect(page.getByTestId("watch-region")).toHaveText("United Kingdom");
    await expect(page.getByTestId("watch-on-mine")).toHaveText("On your services: MUBI");
    expect(errors).toEqual([]);
    await context.close();

    // Another device: the settings come with the account.
    const other = await newPage(browser);
    await signIn(other.page, user);
    await openProfileSection(other.page, "streaming");
    const elsewhere = other.page.getByTestId("streaming-settings");
    await expect(elsewhere.getByTestId("streaming-region")).toHaveText("United Kingdom");
    await expect(elsewhere.getByTestId(`my-service-${MUBI}`)).toBeVisible();
    await expect(visible(other.page.getByTestId("header-profile"))).toBeVisible();
    await other.context.close();
  });

  test("Add my services on a film page: signed out, Discover's Filters at Streaming; signed in, the profile", async ({ browser }) => {
    test.setTimeout(120_000);
    // The smallest phone, where Filters is far taller than the screen.
    const context = await browser.newContext({ viewport: { width: 320, height: 568 } });
    const page = patchPage(await context.newPage());
    const errors = trackErrors(page);
    await page.goto(`/movie/${INCEPTION}`);
    await page.getByTestId("edit-services").click();
    await expect(page).toHaveURL(/:\d+\/$/);
    const filters = page.getByTestId("filter-sheet");
    await expect(filters).toBeVisible();
    // Scrolled to Streaming: Sort, above it, is out of sight.
    await expect(filters.getByTestId("choose-services")).toBeInViewport({ ratio: 1 });
    await expect(filters.getByTestId("sort-relevance")).not.toBeInViewport();

    await register(page, uniqueUser("addservices"));
    await page.goto(`/movie/${INCEPTION}`);
    await page.getByTestId("edit-services").click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(visible(page.getByTestId("settings-streaming"))).toBeVisible();
    expect(errors).toEqual([]);
    await context.close();
  });
});
