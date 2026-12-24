import type { Page } from "@playwright/test";
import {
  createList,
  expect,
  expectFits,
  lookupAccount,
  makeEditor,
  openProfileSection,
  patchPage,
  register,
  signedOutHeader,
  test,
  toast,
  trackErrors,
  uniqueUser,
  visible,
  wheel,
} from "./helpers";

const INCEPTION = 27205;
const HOME = /:\d+\/$/;
const GRID = /:\d+\/\?view=grid$/;

/** The page is Discover with exactly these filters in its address. */
const discoverWith = (params: Record<string, string>) => (url: URL) =>
  url.pathname === "/" && Object.entries(params).every(([key, value]) => url.searchParams.get(key) === value);

/** The bottom tab bar's list of tabs. */
const tabBar = (page: Page) => page.getByRole("tablist").filter({ has: page.getByTestId("tab-discover") });

/** The page header's back button (a link on the web), on the page on screen. */
const headerBack = (page: Page) => visible(page.getByRole("button", { name: /back$/i }).or(page.getByRole("link", { name: /back$/i })));

test("four tabs, evenly spaced; the title bar and tab bar keep their 64 px", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = patchPage(await context.newPage());
  await page.goto("/lists");
  const tablist = tabBar(page);
  const tabs = tablist.getByRole("tab");
  await expect(tabs).toHaveCount(4);
  // (A tab without a label of its own is named with its icon's glyph too.)
  for (const name of ["Discover", "Watch together", "My Lists", "Friends"]) await expect(tablist.getByRole("tab", { name })).toHaveCount(1);
  await expect(page.getByTestId("tab-profile")).toHaveCount(0);
  const widths = await tabs.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
  // The tab bar is the tablist's bar (the tablist sits inside its 4 px paddings). Discover's card sizes itself from it.
  expect((await tablist.locator("..").boundingBox())!.height).toBe(64);
  const banner = (await visible(page.getByRole("banner")).boundingBox())!.height;
  expect(banner).toBeGreaterThanOrEqual(64);
  expect(banner).toBeLessThanOrEqual(65);

  // The smallest phone: every label whole, Together short.
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.getByTestId("tab-together")).toContainText("Together");
  await expect(page.getByTestId("tab-together")).not.toContainText("Watch together");
  for (const id of ["tab-discover", "tab-together", "tab-lists", "tab-friends"]) {
    const label = page.getByTestId(id).locator("[dir=auto]").filter({ hasText: /\w/ });
    await expect(label).toHaveCount(1);
    expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth), `${id}'s label is cut`).toBe(true);
  }
  await expectFits(page);

  // From 600 px it's written out.
  await page.setViewportSize({ width: 600, height: 860 });
  await expect(page.getByTestId("tab-together")).toContainText("Watch together");
  await context.close();
});

test("the logo opens Discover from any page and starts it over", async ({ page }) => {
  const errors = trackErrors(page);
  // Discover with filters: the logo clears them.
  await page.goto("/?genres=35&sort=rating");
  await expect(visible(page.getByTestId("active-filters"))).toContainText("Comedy");
  const logo = visible(page.getByTestId("header-home"));
  await expect(logo).toHaveAttribute("href", "/");
  await logo.click();
  await expect(page).toHaveURL(HOME);
  await expect(visible(page.getByTestId("active-filters"))).toHaveCount(0);

  // From another tab.
  await page.goto("/friends");
  await visible(page.getByTestId("header-home")).click();
  await expect(page).toHaveURL(HOME);
  await expect(visible(page.getByTestId("explore-card"))).toBeVisible();

  // From a movie opened from Discover's cards, and from its grid.
  await visible(page.getByTestId("explore-card")).click();
  await expect(page).toHaveURL(/\/movie\/\d+$/);
  await expect(visible(page.getByTestId("movie-title"))).toBeVisible();
  await visible(page.getByTestId("header-home")).click();
  await expect(page).toHaveURL(HOME);
  await expect(visible(page.getByTestId("explore-card"))).toBeVisible();
  await visible(page.getByTestId("discover-view-grid")).click();
  await visible(page.getByTestId(/^movie-card-\d+$/)).first().getByRole("link").click();
  await expect(page).toHaveURL(/\/movie\/\d+$/);
  await visible(page.getByTestId("header-home")).click();
  await expect(page).toHaveURL(HOME);
  await expect(visible(page.getByTestId("explore-card"))).toBeVisible();
  expect(errors).toEqual([]);
});

test("a page opened from a link shows the logo, and Back returns to it", async ({ page }) => {
  await page.goto(`/movie/${INCEPTION}`);
  await expect(visible(page.getByTestId("movie-title"))).toHaveText("Inception");
  await visible(page.getByTestId("header-home")).click();
  await expect(page).toHaveURL(HOME);
  await expect(visible(page.getByTestId("explore-card"))).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/movie/${INCEPTION}$`));
  await expect(visible(page.getByTestId("movie-title"))).toHaveText("Inception");
});

test("the avatar opens your profile from every page; profile stats open their tabs", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  const user = uniqueUser("nav");
  await register(page, user);
  for (const path of ["/", "/together", "/editors-choice", "/lists", "/friends", `/movie/${INCEPTION}`, "/privacy"]) {
    await page.goto(path);
    const avatar = visible(page.getByTestId("header-profile"));
    await expect(avatar).toHaveAttribute("href", "/profile");
    await avatar.click();
    await expect(page, `avatar on ${path}`).toHaveURL(/\/profile$/);
    await expect(visible(page.getByTestId("profile-name"))).toHaveText(user.displayName);
    // A page over the one you were on, with its way back in the header, and no tab bar.
    await expect(headerBack(page), `back on the profile from ${path}`).toBeVisible();
    await expect(tabBar(page)).toBeHidden();
  }

  await visible(page.getByTestId("profile-stat-lists")).click();
  await expect(page).toHaveURL(/\/lists$/);
  await expect(visible(page.getByTestId("list-card-Watchlist"))).toBeVisible();
  await page.goto("/profile");
  await visible(page.getByTestId("profile-stat-friends")).click();
  await expect(page).toHaveURL(/\/friends$/);
  expect(errors).toEqual([]);
});

test("Back from your profile returns to the tab you came from, as you left it", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await register(page, uniqueUser("navback"));

  // My Lists, then the profile, then the header's back button.
  await page.goto("/lists");
  await expect(visible(page.getByTestId("list-card-Watchlist"))).toBeVisible();
  await visible(page.getByTestId("header-profile")).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(visible(page.getByTestId("profile-name"))).toBeVisible();
  await headerBack(page).click();
  await expect(page).toHaveURL(/\/lists$/);
  await expect(page.getByTestId("tab-lists")).toHaveAttribute("aria-selected", "true");
  await expect(visible(page.getByTestId("list-card-Watchlist"))).toBeVisible();

  // Friends on its people view, then the profile, then the browser's Back.
  await page.goto("/friends?view=people");
  await expect(visible(page.getByTestId("friends-list"))).toBeVisible();
  await visible(page.getByTestId("header-profile")).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(visible(page.getByTestId("profile-name"))).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/friends\?view=people$/);
  await expect(page.getByTestId("tab-friends")).toHaveAttribute("aria-selected", "true");
  await expect(visible(page.getByTestId("friends-list"))).toBeVisible();

  // On the profile, the avatar goes nowhere new: one Back leaves the profile.
  await visible(page.getByTestId("header-profile")).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(visible(page.getByTestId("profile-name"))).toBeVisible();
  await visible(page.getByTestId("header-profile")).click();
  await expect(page).toHaveURL(/\/profile$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/friends\?view=people$/);
  await expect(visible(page.getByTestId("friends-list"))).toBeVisible();
  expect(errors).toEqual([]);
});

test("old ways in: /profile from a link, your own /user page, and /profile signed out", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  const user = uniqueUser("navlink");

  // Signed out: the sign-in prompt, then About; no streaming services (they're in Discover's Filters).
  await page.goto("/profile");
  await expect(visible(page.getByTestId("sign-in-prompt"))).toBeVisible();
  await expect(visible(page.getByTestId("about-card"))).toBeVisible();
  await expect(page.getByTestId("streaming-settings")).toHaveCount(0);

  // Straight from a link, signed in: no page to go back to, the wordmark leads on, and Back returns.
  await register(page, user);
  await page.goto("/profile");
  await expect(visible(page.getByTestId("profile-name"))).toHaveText(user.displayName);
  await expect(visible(page.getByTestId("header-home"))).toBeVisible();
  await expect(headerBack(page)).toHaveCount(0);
  await visible(page.getByTestId("profile-stat-lists")).click();
  await expect(page).toHaveURL(/\/lists$/);
  await expect(visible(page.getByTestId("list-card-Watchlist"))).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(visible(page.getByTestId("profile-name"))).toHaveText(user.displayName);

  // Your own /user page is your profile.
  const { localId } = await lookupAccount(user.email);
  await page.goto(`/user/${localId}`);
  await expect(page).toHaveURL(/\/profile$/);
  await expect(visible(page.getByTestId("profile-name"))).toHaveText(user.displayName);
  expect(errors).toEqual([]);
});

/** The profile's scrolling content: how far the page runs, in pixels. */
const profileHeight = (page: Page) => visible(page.getByTestId("profile-screen")).evaluate((el) => el.scrollHeight);

test("the profile is a header with Edit profile, then one Settings card, Recent activity, About and Sign out", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const page = patchPage(await context.newPage());
  const errors = trackErrors(page);
  const user = uniqueUser("profshape");
  await register(page, user);
  await page.goto("/profile");
  await expect(visible(page.getByTestId("profile-name"))).toHaveText(user.displayName);
  await expect(visible(page.getByTestId("activity"))).not.toContainText("Loading…");

  // Diary, Privacy, Streaming services, Movie preferences, Appearance and Account are the rows of one card.
  const settings = visible(page.getByTestId("settings-card"));
  await expect(settings).toBeVisible();
  for (const id of ["open-diary", "settings-privacy", "settings-streaming", "settings-preferences", "theme-mode", "settings-account"]) {
    await expect(settings.getByTestId(id), id).toBeVisible();
  }
  await expect(settings.getByTestId("diary-card-counts")).toBeVisible();
  // Edit profile is the one Main button; Sign out is a Secondary one, last.
  await expect(visible(page.getByTestId("edit-profile"))).toBeVisible();
  await expect(page.getByTestId("settings-card")).toHaveCount(1);

  // Top to bottom: header, Settings, Recent activity, About, Sign out.
  const top = async (id: string) => (await visible(page.getByTestId(id)).boundingBox())!.y;
  const order = [await top("edit-profile"), await top("settings-card"), await top("activity"), await top("about-card"), await top("sign-out")];
  expect(order).toEqual([...order].sort((a, b) => a - b));

  // The ratings chart, the recent logs, Import and the email are not on the page itself.
  for (const id of ["rating-spread", "open-import", "diary-card", "profile-email", "toggle-discoverable", "change-password", "streaming-settings", "fav-genre-35"]) {
    await expect(page.getByTestId(id), id).toHaveCount(0);
  }
  // Appearance is inline; About's own Appearance is left out of the profile's.
  await expect(page.getByTestId("theme-mode")).toHaveCount(1);
  expect(await profileHeight(page)).toBeLessThan(915 * 2);

  // Privacy and Account open in place: the page itself grows, no sheet opens.
  await page.getByTestId("settings-privacy").click();
  await expect(page.getByTestId("settings-privacy")).toHaveAttribute("aria-expanded", "true");
  await expect(visible(page.getByTestId("toggle-discoverable"))).toBeVisible();
  await page.getByTestId("settings-account").click();
  await expect(page.getByTestId("settings-account")).toHaveAttribute("aria-expanded", "true");
  await expect(visible(page.getByTestId("profile-email"))).toContainText(`${user.email} · only you can see your email`);
  await expect(visible(page.getByTestId("privacy-link"))).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByTestId("settings-privacy").click();
  await expect(page.getByTestId("toggle-discoverable")).toHaveCount(0);

  // The other two rows open a sheet.
  await page.getByTestId("settings-preferences").click();
  const preferences = page.getByTestId("preferences-sheet");
  await expect(preferences.getByTestId("fav-genre-35")).toBeVisible();
  await expect(preferences.getByTestId("save-preferences")).toBeVisible();
  // Escape is heard once the sheet has finished fading in.
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(preferences).toBeHidden({ timeout: 1000 });
  }).toPass();
  await page.getByTestId("settings-streaming").click();
  await expect(page.getByTestId("services-sheet").getByTestId("streaming-settings")).toBeVisible();
  expect(errors).toEqual([]);
  await context.close();
});

test("the profile fits 320 px and 1280 px, with its sections open", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 320, height: 568 } });
  const page = patchPage(await context.newPage());
  const errors = trackErrors(page);
  await register(page, uniqueUser("proffit"));
  await page.goto("/profile");
  await expect(visible(page.getByTestId("profile-name"))).toBeVisible();
  await expectFits(page);
  await page.getByTestId("settings-privacy").click();
  await page.getByTestId("settings-account").click();
  await expect(visible(page.getByTestId("delete-account"))).toBeVisible();
  await expectFits(page);
  // Every control in the page is a 44 px target: the stats, the rows, the buttons.
  for (const id of ["profile-stat-lists", "profile-stat-friends", "settings-privacy", "settings-account", "edit-profile", "delete-account", "sign-out"]) {
    const box = (await visible(page.getByTestId(id)).boundingBox())!;
    expect(box.height, `${id} is ${box.height} high`).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize({ width: 1280, height: 860 });
  await expectFits(page);
  expect(errors).toEqual([]);
  await context.close();
});

test("Recent activity shows 5 and Show all", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await register(page, uniqueUser("profact"));
  for (const name of ["One", "Two", "Three", "Four", "Five", "Six", "Seven"]) await createList(page, name, "private");
  await page.goto("/profile");
  const activity = visible(page.getByTestId("activity"));
  const items = activity.getByTestId("activity-item");
  await expect(items).toHaveCount(5);
  await expect(activity).toContainText("Created the list Seven");
  await expect(activity).not.toContainText("Created the list One");
  await visible(page.getByTestId("activity-show-all")).click();
  await expect(items).toHaveCount(7);
  await expect(activity).toContainText("Created the list One");
  await expect(page.getByTestId("activity-show-all")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("avatar colours have names; an editor sees one Editor group with two rows", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  const user = uniqueUser("profcol");
  await register(page, user);
  await page.goto("/profile");
  // Not an editor yet: no Editor group.
  await expect(visible(page.getByTestId("profile-name"))).toBeVisible();
  await expect(page.getByTestId("editor-desk-card")).toHaveCount(0);

  await visible(page.getByTestId("edit-profile")).click();
  const sheet = page.getByTestId("edit-profile-sheet");
  const names = ["Indigo", "Blue", "Teal", "Green", "Orange", "Purple", "Pink", "Brown", "Navy", "Cyan"];
  await expect(sheet.getByRole("radio")).toHaveCount(names.length);
  for (const name of names) {
    const swatch = sheet.getByRole("radio", { name, exact: true });
    await expect(swatch).toBeVisible();
    const box = (await swatch.boundingBox())!;
    expect(Math.min(box.width, box.height), `${name} is a 44 px target`).toBeGreaterThanOrEqual(44);
  }
  await sheet.getByRole("radio", { name: "Indigo" }).click();
  await expect(sheet.getByRole("radio", { name: "Indigo" })).toHaveAttribute("aria-checked", "true");
  await sheet.getByRole("radio", { name: "Teal" }).click();
  await expect(sheet.getByRole("radio", { name: "Teal" })).toHaveAttribute("aria-checked", "true");
  await expect(sheet.getByRole("radio", { name: "Indigo" })).toHaveAttribute("aria-checked", "false");
  await expect(sheet.locator('[role=radio][aria-checked=true]')).toHaveCount(1);
  await expect(sheet.getByTestId("avatar-color-00897B")).toBeVisible();

  // By keyboard they're one radio group, "Avatar color", with one stop in the tab order (the chosen colour). The arrow
  // keys, all four, move the choice and the focus with it, round at the ends; Home and End go to the first and the last.
  const colours = sheet.getByRole("radiogroup", { name: "Avatar color" });
  await expect(colours.getByRole("radio")).toHaveCount(names.length);
  const radio = (name: string) => colours.getByRole("radio", { name, exact: true });
  const tabStops = colours.locator('[role=radio][tabindex="0"]');
  await expect(tabStops).toHaveCount(1);
  await expect(tabStops).toHaveAccessibleName("Teal");
  const step = async (key: string, name: string) => {
    await page.keyboard.press(key);
    await expect(radio(name), `${key} → ${name}`).toBeFocused();
    await expect(radio(name)).toHaveAttribute("aria-checked", "true");
  };
  await radio("Teal").focus();
  await step("ArrowRight", "Green");
  await step("ArrowDown", "Orange");
  await step("ArrowLeft", "Green");
  await step("ArrowUp", "Teal");
  await step("End", "Cyan");
  await step("ArrowRight", "Indigo");
  await step("ArrowLeft", "Cyan");
  await step("Home", "Indigo");
  await expect(sheet.locator('[role=radio][aria-checked=true]')).toHaveCount(1);
  await expect(tabStops).toHaveCount(1);
  await expect(tabStops).toHaveAccessibleName("Indigo");
  await step("ArrowDown", "Blue");
  await step("ArrowDown", "Teal");
  await sheet.getByTestId("save-profile").click();
  await expect(toast(page)).toContainText("Profile updated");

  // An editor: one group, the desk and the reports.
  await makeEditor((await lookupAccount(user.email)).localId);
  await page.reload();
  const group = visible(page.getByTestId("editor-desk-card"));
  await expect(group).toBeVisible();
  await expect(group.getByTestId("open-editor-desk-profile")).toBeVisible();
  await expect(group.getByTestId("reports-card").getByTestId("reports-link")).toContainText(/Reports · \d+\+? open/);
  await expect(group.getByTestId("reports-link")).toHaveAttribute("href", "/reports");
  await expect(page.getByTestId("editor-desk-card")).toHaveCount(1);
  await group.getByTestId("open-editor-desk-profile").click();
  await expect(page).toHaveURL(/\/editor$/);
  expect(errors).toEqual([]);
});

test("tapping the current tab scrolls back to the top on My Lists and Friends", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 520 } });
  const page = patchPage(await context.newPage());
  const errors = trackErrors(page);
  await register(page, uniqueUser("navtop"));
  // Enough lists for My Lists to scroll well past 200 px here: they're two to a row.
  for (const name of ["Comedies", "Noir", "Sundays", "Westerns", "Musicals", "Silent films"]) await createList(page, name, "private");

  for (const [path, tab, screenId] of [
    ["/lists", "tab-lists", "lists-screen"],
    ["/friends?view=people", "tab-friends", "friends-screen"],
  ] as const) {
    await page.goto(path);
    const screen = visible(page.getByTestId(screenId));
    // Scroll down, again if the page was still loading and too short to scroll.
    await expect
      .poll(async () => {
        await wheel(page, screen, 1500);
        return screen.evaluate((el) => el.scrollTop);
      }, { message: `${path} scrolls` })
      .toBeGreaterThan(200);
    await page.getByTestId(tab).click();
    await expect.poll(() => screen.evaluate((el) => el.scrollTop), { message: `${tab} scrolls ${path} to the top` }).toBe(0);
  }
  expect(errors).toEqual([]);
  await context.close();
});

test("signed out, privacy and the community rules are two taps from any tab", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/");
  await signedOutHeader(page).click();
  await expect(page).toHaveURL(/\/login/);
  const about = visible(page.getByTestId("about-card"));
  await about.getByTestId("about-privacy").click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { name: "Privacy", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/login/);
  await visible(page.getByTestId("about-card")).getByTestId("about-rules").click();
  await expect(page).toHaveURL(/\/rules$/);
  await expect(page.getByRole("heading", { name: "Community rules", exact: true })).toBeVisible();
  // The rules say where blocked people are now.
  await expect(page.getByTestId("rules-reporting")).toContainText("on their profile, or in your profile → Privacy → Blocked people.");

  // Create account has the same way in.
  await page.goto("/register");
  const onRegister = visible(page.getByTestId("about-card"));
  await expect(onRegister.getByTestId("about-privacy")).toHaveAttribute("href", "/privacy");
  await expect(onRegister.getByTestId("about-rules")).toHaveAttribute("href", "/rules");

  // And the appearance: Dark, then Light, as the top bar's switch says.
  await page.goto("/login");
  const appearance = visible(page.getByTestId("about-card")).getByTestId("theme-mode");
  const toggle = visible(page.getByTestId("theme-toggle"));
  await appearance.getByRole("tab", { name: "Dark", exact: true }).click();
  await expect(toggle).toHaveAttribute("aria-label", "Switch to light mode");
  await appearance.getByRole("tab", { name: "Light", exact: true }).click();
  await expect(toggle).toHaveAttribute("aria-label", "Switch to dark mode");
  expect(errors).toEqual([]);
});

test("during a search, tapping Discover again scrolls back to the top (otherwise it switches cards and grid)", async ({ page }) => {
  await page.goto("/?q=the");
  const grid = visible(page.getByTestId("movie-grid"));
  await expect(visible(page.getByTestId(/^movie-card-\d+$/)).first()).toBeVisible();
  await wheel(page, grid, 2000);
  await expect.poll(() => grid.evaluate((el) => el.scrollTop)).toBeGreaterThan(300);
  await visible(page.getByTestId("tab-discover")).click();
  await expect.poll(() => grid.evaluate((el) => el.scrollTop)).toBe(0);
  await expect(page).toHaveURL(/\/\?q=the$/);
});

test("a movie's year, age rating, language, country and genres open Discover filtered to match", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await page.goto(`/movie/${INCEPTION}`);
  const facts = page.getByTestId("movie-facts");
  await expect(facts).toHaveText("2010  ·  PG-13  ·  2h 28m  ·  English  ·  United Kingdom");
  // The length isn't a link; the others are, the country among them.
  await expect(facts.getByRole("link")).toHaveCount(4);

  const cases: { testId: string; params: Record<string, string>; shows: { chip?: string; heading?: string } }[] = [
    { testId: "movie-fact-year", params: { yearFrom: "2010", yearTo: "2010" }, shows: { chip: "2010" } },
    { testId: "movie-fact-rating", params: { certification: "PG-13" }, shows: { chip: "Rated PG-13" } },
    { testId: "movie-fact-language", params: { language: "en" }, shows: { chip: "English" } },
    { testId: "movie-country-GB", params: { country: "GB" }, shows: { heading: "Made in United Kingdom" } },
    { testId: "movie-genre-878", params: { genres: "878" }, shows: { chip: "Science Fiction" } },
  ];
  for (const { testId, params, shows } of cases) {
    const link = visible(page.getByTestId(testId));
    await expect(link).toHaveAttribute("href", `/?${new URLSearchParams({ ...params, view: "grid" })}`);
    await link.click();
    await expect(page, testId).toHaveURL(discoverWith(params));
    if (shows.chip) await expect(visible(page.getByTestId("active-filters"))).toContainText(shows.chip);
    if (shows.heading) await expect(visible(page.getByRole("heading", { name: shows.heading }))).toBeVisible();
    // The movie was opened from a link: Back returns to it.
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/movie/${INCEPTION}$`));
    await expect(visible(page.getByTestId("movie-title"))).toHaveText("Inception");
  }

  // Credits, studios and cast are real links too.
  await expect(visible(page.getByTestId("credit-director-525"))).toHaveAttribute("href", "/?people=525-director&view=grid");
  await expect(visible(page.getByTestId("movie-studio-174"))).toHaveAttribute("href", "/?companies=174&view=grid");
  await expect(visible(page.getByTestId("cast-6193"))).toHaveAttribute("href", "/?people=6193-cast&view=grid");
  expect(errors).toEqual([]);
});

test("Discover doesn't jump while Editor's Choice loads, so clicks land where they're aimed", async ({ page }) => {
  await page.goto("/?view=grid");
  const first = visible(page.getByTestId(/^movie-card-\d+$/)).first();
  await expect(first).toBeVisible();
  const { y } = (await first.boundingBox())!;
  // The grid has no Editor's Choice row any more: the films stay put once the
  // lenses and the count have come in (within a second or two).
  await expect(page.getByTestId("result-count")).toBeVisible();
  await expect(page.getByTestId("lens-row")).toBeVisible();
  await page.waitForTimeout(2_500);
  expect((await first.boundingBox())!.y).toBe(y);
});

test("the films appear once, in their final columns, so no card is swapped out from under a click", async ({ page }) => {
  // From the first paint, note the first card's width and every card taken out of the page.
  await page.addInitScript(() => {
    const cards = { removed: 0, firstWidth: 0 };
    (window as unknown as { __cards: typeof cards }).__cards = cards;
    const isCard = (node: Node) =>
      node instanceof HTMLElement && (node.matches('[data-testid^="movie-card-"]') || node.querySelector('[data-testid^="movie-card-"]') !== null);
    new MutationObserver((mutations) => {
      const first = document.querySelector('[data-testid^="movie-card-"]');
      if (first && !cards.firstWidth) cards.firstWidth = first.getBoundingClientRect().width;
      for (const mutation of mutations) cards.removed += Array.from(mutation.removedNodes).filter(isCard).length;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/?view=grid");
  const first = visible(page.getByTestId(/^movie-card-\d+$/)).first();
  await expect(first).toBeVisible();
  await page.waitForTimeout(1_500);
  const cards = await page.evaluate(() => (window as unknown as { __cards: { removed: number; firstWidth: number } }).__cards);
  expect(cards.removed).toBe(0);
  expect(cards.firstWidth).toBe((await first.boundingBox())!.width);
});

test("cards are real links: Ctrl/⌘-click opens a new tab, a plain click opens in place", async ({ page, context, browser }) => {
  // Whether a Ctrl-click opened a tab is read from the browser's own list of
  // tabs. On CI, Playwright now and then never reported a tab that the browser
  // had opened (its list showed the tab, twice in a row), so the test doesn't
  // depend on Playwright for that.
  const cdp = await browser.newBrowserCDPSession();
  const tabs = new Map<string, { url: string; browserContextId?: string }>();
  const note = ({ targetInfo }: { targetInfo: { targetId: string; type: string; url: string; browserContextId?: string } }) => {
    if (targetInfo.type === "page") tabs.set(targetInfo.targetId, { url: targetInfo.url, browserContextId: targetInfo.browserContextId });
  };
  cdp.on("Target.targetCreated", note);
  cdp.on("Target.targetInfoChanged", note);
  cdp.on("Target.targetDestroyed", ({ targetId }) => tabs.delete(targetId));
  await cdp.send("Target.setDiscoverTargets", { discover: true });
  // Note what each click lands on, so a click that opens nothing says why.
  await page.addInitScript(() => {
    const clicks: string[] = [];
    (window as unknown as { __clicks: string[] }).__clicks = clicks;
    let pressed: Element | null = null;
    window.addEventListener("pointerdown", (e) => (pressed = e.target as Element), true);
    window.addEventListener(
      "click",
      (e) => {
        const target = e.target as Element;
        const href = target.closest("a")?.getAttribute("href") ?? "none";
        // Once every handler has run: was the browser's own action (the new tab) cancelled?
        setTimeout(() =>
          clicks.push(
            `<${target.tagName.toLowerCase()}> in link ${href}, modifier ${e.ctrlKey || e.metaKey}, pressed element still on the page ${pressed?.isConnected}, default prevented ${e.defaultPrevented}`,
          ),
        );
      },
      true,
    );
  });
  await page.goto("/?view=grid");
  // Click once the films and the lists above them have loaded, as a person would.
  await expect(visible(page.getByTestId("result-count"))).toBeVisible();
  await expect(page.getByTestId("lens-row")).toBeVisible();
  const card = visible(page.getByTestId(/^movie-card-\d+$/)).first();
  const id = (await card.getAttribute("data-testid"))!.replace("movie-card-", "");
  const link = card.getByRole("link");
  await expect(link).toHaveAttribute("href", `/movie/${id}`);
  const pageSession = await context.newCDPSession(page);
  const self = (await pageSession.send("Target.getTargetInfo")).targetInfo;
  await pageSession.detach();
  // A tab other than this one, in this test's browser context, at the film's page.
  const filmTab = () =>
    [...tabs].find(([targetId, tab]) => targetId !== self.targetId && tab.browserContextId === self.browserContextId && tab.url.endsWith(`/movie/${id}`));

  const reported = context.waitForEvent("page", { timeout: 5_000 }).catch(() => null);
  await link.click({ modifiers: ["ControlOrMeta"] });
  const deadline = Date.now() + 15_000;
  while (!filmTab() && Date.now() < deadline) await page.waitForTimeout(100);
  const opened = filmTab();
  const clicks = await page.evaluate(() => (window as unknown as { __clicks: string[] }).__clicks);
  const otherTabs = [...tabs]
    .filter(([targetId]) => targetId !== self.targetId)
    .map(([, tab]) => `${tab.url || "(blank)"}${tab.browserContextId === self.browserContextId ? "" : " in another browser context"}`);
  expect(opened, `No tab opened at /movie/${id}. Clicks: ${clicks.join("; ") || "none reached the page"}. Other tabs: ${otherTabs.join(", ") || "none"}.`).toBeTruthy();
  await expect(page).toHaveURL(GRID);
  const tab = await reported;
  if (tab) {
    await tab.close();
  } else {
    console.warn(`Playwright didn't report the tab the browser opened at /movie/${id}; closing it through the browser.`);
    await cdp.send("Target.closeTarget", { targetId: opened![0] });
  }

  await link.click();
  await expect(page).toHaveURL(new RegExp(`/movie/${id}$`));
  await cdp.detach();
});

test("lists, activity and preferences link where they say", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  const user = uniqueUser("navlinks");
  await register(page, user);

  // The save button names the list; the picker's Open goes to it.
  await page.goto(`/movie/${INCEPTION}`);
  await visible(page.getByTestId("save-movie")).click();
  await expect(toast(page)).toContainText("Watchlist");
  await expect(visible(page.getByTestId("save-movie"))).toContainText("In Watchlist");
  await visible(page.getByTestId("save-movie")).click();
  const picker = page.getByTestId("list-picker");
  await expect(picker.getByTestId("list-option-Watchlist")).toHaveAttribute("aria-checked", "true");
  await picker.locator('[data-testid^="saved-in-"]').click();
  await expect(picker).toBeHidden();
  await expect(page).toHaveURL(/\/list\/[^/]+$/);
  await expect(visible(page.getByTestId(`list-item-${INCEPTION}`))).toBeVisible();

  // The activity log links the movie and the list.
  await page.goto("/profile");
  const activity = visible(page.getByTestId("activity"));
  await expect(activity).toContainText("Added Inception to Watchlist");
  await activity.getByRole("link", { name: "Watchlist" }).first().click();
  await expect(page).toHaveURL(/\/list\/[^/]+$/);
  await page.goto("/profile");
  await visible(page.getByTestId("activity")).getByRole("link", { name: "Inception" }).first().click();
  await expect(page).toHaveURL(new RegExp(`/movie/${INCEPTION}$`));

  // "Browse my genres" opens Discover with them.
  await openProfileSection(page, "preferences");
  await visible(page.getByTestId("fav-genre-35")).click();
  await visible(page.getByTestId("save-preferences")).click();
  await expect(toast(page)).toContainText("Preferences saved");
  await visible(page.getByTestId("browse-my-genres")).click();
  await expect(page).toHaveURL(discoverWith({ genres: "35" }));
  await expect(visible(page.getByTestId("active-filters"))).toContainText("Comedy");

  // Signing out from the profile lands on Discover.
  await page.goto("/profile");
  await visible(page.getByTestId("sign-out")).click();
  await expect(page).toHaveURL(HOME);
  await expect(signedOutHeader(page)).toBeVisible();
  expect(errors).toEqual([]);
});
