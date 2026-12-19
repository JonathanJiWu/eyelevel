import { expect, register, signedOutHeader, test, toast, trackErrors, uniqueUser, visible, wheel } from "./helpers";

const INCEPTION = 27205;
const HOME = /:\d+\/$/;
const GRID = /:\d+\/\?view=grid$/;

/** The page is Discover with exactly these filters in its address. */
const discoverWith = (params: Record<string, string>) => (url: URL) =>
  url.pathname === "/" && Object.entries(params).every(([key, value]) => url.searchParams.get(key) === value);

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
  await visible(page.getByTestId("explore-details")).click();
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
  }

  await visible(page.getByTestId("profile-stat-lists")).click();
  await expect(page).toHaveURL(/\/lists$/);
  await expect(visible(page.getByTestId("list-card-Watchlist"))).toBeVisible();
  await page.goto("/profile");
  await visible(page.getByTestId("profile-stat-friends")).click();
  await expect(page).toHaveURL(/\/friends$/);

  // Tapping the current tab again scrolls back to the top.
  await page.goto("/profile");
  const screen = visible(page.getByTestId("profile-screen"));
  // Scroll down, again if the page was still loading and too short to scroll.
  await expect
    .poll(async () => {
      await wheel(page, screen, 1500);
      return screen.evaluate((el) => el.scrollTop);
    })
    .toBeGreaterThan(200);
  await visible(page.getByTestId("tab-profile")).click();
  await expect.poll(() => screen.evaluate((el) => el.scrollTop)).toBe(0);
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
  await expect(facts).toHaveText("2010  ·  PG-13  ·  2h 28m  ·  English");
  // The length isn't a link; the others are.
  await expect(facts.getByRole("link")).toHaveCount(3);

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
  // Its row holds its place while it loads, so the films stay put once it has
  // answered (within a second or two).
  await expect(page.getByTestId("editors-choice-picks")).toBeVisible();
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
  await expect(page.getByTestId("editors-choice-picks")).toBeVisible();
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

  // "Saved in" names the lists, each a link to it.
  await page.goto(`/movie/${INCEPTION}`);
  await visible(page.getByTestId("save-movie")).click();
  await expect(toast(page)).toContainText("Watchlist");
  const savedIn = visible(page.getByTestId("saved-in"));
  await expect(savedIn).toHaveText("Saved in: Watchlist");
  await savedIn.getByRole("link", { name: "Watchlist" }).click();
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
  await page.goto("/profile");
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
