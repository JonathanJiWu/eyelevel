import { DEVELOPER_LINKS, TIP_URL } from "../src/lib/links";
import { expect, patchPage, phoneOptions, test, trackCspViolations, trackErrors, visible } from "./helpers";

/**
 * eyelevel's published support address, as the app stores were given it:
 * written out here rather than read from SUPPORT_EMAIL (src/lib/links.ts), so
 * that emptying or mistyping it there fails these tests.
 */
const SUPPORT_ADDRESS = "jonathanwubrave@gmail.com";

test("home page opens on popular films to swipe, with the grid a tap away, without console errors", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/");
  await expect(visible(page.getByTestId("explore-card")).getByTestId("explore-card-title")).not.toBeEmpty();
  await expect(visible(page.getByTestId("explore-like"))).toBeEnabled();
  await expect(visible(page.getByTestId("header-sign-in"))).toBeVisible();
  await page.screenshot({ path: "test-results/smoke-home.png" });
  await page.getByTestId("discover-view-grid").click();
  await expect(page.getByRole("heading", { name: "Now showing" })).toBeVisible();
  await expect(page.getByTestId("movie-grid").getByTestId(/^movie-card-/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("About, at the bottom of Sign in and Create account, says who made eyelevel and why, with links to the developer's website, LinkedIn and GitHub that open in a new tab", async ({ page }) => {
  const errors = trackErrors(page);
  for (const path of ["/register", "/login"]) {
    await page.goto(path);
    const about = visible(page.getByTestId("about-card"));
    await expect(about.getByRole("heading", { name: "About", exact: true }), path).toBeVisible();
    await expect(about).toContainText("I built eyelevel mostly for my wife.");
    const links: Record<string, string> = {
      "about-website": DEVELOPER_LINKS.website,
      "about-linkedin": DEVELOPER_LINKS.linkedin,
      "about-github": DEVELOPER_LINKS.github,
    };
    // "Buy me a coffee" shows once there's a Ko-fi page to send people to.
    if (TIP_URL) links["about-coffee"] = TIP_URL;
    else await expect(about.getByTestId("about-coffee")).toHaveCount(0);
    for (const [testId, url] of Object.entries(links)) {
      const link = about.getByTestId(testId);
      await expect(link, `${testId} on ${path}`).toHaveAttribute("href", url);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", /noopener/);
    }
    // Contact: eyelevel's support address, shown in full (an email, not a page).
    const contact = about.getByTestId("about-contact");
    await expect(contact).toHaveText(SUPPORT_ADDRESS);
    await expect(contact).toHaveAttribute("href", "mailto:jonathanwubrave@gmail.com");
  }
  // And the community rules, which app reviewers look for in the app.
  const rules = visible(page.getByTestId("about-card")).getByRole("link", { name: "Community rules" });
  await expect(rules).toHaveAttribute("href", "/rules");
  await rules.click();
  await expect(page).toHaveURL(/\/rules$/);
  await expect(page.getByRole("heading", { name: "Community rules", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the privacy page says who sees reports, what they copy and how long they're kept, what a block stores, and how to get in touch", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/privacy");
  const reports = page.getByTestId("privacy-reports");
  await expect(reports).toContainText("Only eyelevel’s editors see reports");
  await expect(reports).toContainText("a copy of the comment or review");
  await expect(reports).toContainText("deleted 90 days after an editor has handled them");
  await expect(reports).toContainText("until you unblock them or delete your account");
  // And that it keeps which version of the community rules you agreed to.
  const privacy = page.getByTestId("privacy-screen");
  await expect(privacy).toContainText("which version of the Community rules you agreed to");
  // Sign-up no longer asks "Let friends find me": the Friends tab does, the first time.
  await expect(privacy.getByTestId("privacy-find-friends")).toContainText("on the Friends tab, the first time you open it, or in your profile’s privacy settings");
  // People nearby is under the Friends tab's Add friends (there's no "Add friends in person" any more).
  await expect(privacy.getByTestId("privacy-find-friends")).toContainText("(Friends → Add friends → People nearby)");
  await expect(privacy.getByTestId("privacy-find-friends")).not.toContainText("Add friends in person");
  await expect(privacy.getByRole("link", { name: "Community rules" })).toHaveAttribute("href", "/rules");
  // How to get in touch: eyelevel's support address.
  await expect(page.getByTestId("privacy-contact").getByRole("link", { name: SUPPORT_ADDRESS })).toHaveAttribute("href", "mailto:jonathanwubrave@gmail.com");
  expect(errors).toEqual([]);
});

test("the privacy page has a Trailers section: YouTube's privacy-enhanced player, what YouTube receives and what finding a trailer sends", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Trailers", exact: true })).toBeVisible();
  const trailers = page.getByTestId("privacy-trailers");
  await expect(trailers).toContainText("YouTube");
  await expect(trailers).toContainText("privacy-enhanced");
  await expect(trailers).toContainText("IP address");
  await expect(trailers).toContainText("only the film’s title and year");
  expect(errors).toEqual([]);
});

test("the privacy page has a Sending a list section: the link, what each side sees, the 90 days and what deleting an account removes", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Sending a list", exact: true })).toBeVisible();
  const send = page.getByTestId("privacy-send");
  await expect(send).toContainText("link");
  await expect(send).toContainText("about 90 days");
  await expect(send).toContainText("about 30 days");
  await expect(send).toContainText("generic eyelevel card");
  await expect(send).toContainText("so they can’t rejoin it");
  // The sender reads the films skipped too, and a removal note can outlast the link by 30 + 90 days.
  await expect(send).toContainText("which films they kept and skipped");
  await expect(send).toContainText("up to about four months after it closes");
  await expect(page.getByTestId("privacy-delete")).toContainText("lists you sent");
  // Delete account is reached from the profile page, opened from the picture at the top right.
  await expect(page.getByTestId("privacy-delete")).toContainText("your profile (the picture at the top right)");
  await expect(page.getByText("Updated December 24, 2026")).toBeVisible();
  expect(errors).toEqual([]);
});

test("About credits TMDB as its terms ask: its logo, linking to TMDB in a new tab, and its notice", async ({ page }) => {
  const errors = trackErrors(page);
  for (const path of ["/register", "/login"]) {
    await page.goto(path);
    const about = visible(page.getByTestId("about-card"));
    await expect(about.getByRole("heading", { name: "About", exact: true }), path).toBeVisible();
    const credits = about.getByTestId("credits-card");
    await expect(credits).toContainText("Film details and posters come from TMDB, and where-to-watch information from JustWatch through TMDB.");
    await expect(credits).toContainText("This website uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.");
    const logo = credits.getByRole("link", { name: "TMDB" });
    await expect(logo).toBeVisible();
    await expect(logo).toHaveAttribute("href", "https://www.themoviedb.org");
    await expect(logo).toHaveAttribute("target", "_blank");
    await expect(logo).toHaveAttribute("rel", /noopener/);
    // The link is a 44 × 44 target at least, round the logo, which keeps its drawn size (14 high) and its own proportions (about 7.7 : 1).
    const target = (await logo.boundingBox())!;
    expect(target.width, path).toBeGreaterThanOrEqual(44);
    expect(target.height, path).toBeGreaterThanOrEqual(44);
    const drawn = (await logo.locator("img").boundingBox())!;
    expect(drawn.height, path).toBe(14);
    expect(drawn.width / drawn.height, path).toBeGreaterThan(7.3);
    await credits.screenshot({ path: `test-results/about-credits${path.replace("/", "-")}.png` });
  }
  expect(errors).toEqual([]);
});

test("pages are served with a Content-Security-Policy that the app never violates", async ({ page, request }) => {
  const violations = await trackCspViolations(page);

  const response = await page.goto("/");
  const policy = response?.headers()["content-security-policy"] ?? "";
  expect(policy).toContain("default-src 'self'");
  expect(policy).toMatch(/script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/);
  expect(policy).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/);
  expect(policy).toContain("object-src 'none'");
  expect(policy).toContain("frame-ancestors 'self'");

  // Exercise the app: images, API calls, Firebase (emulators), routing, a lazily loaded route.
  await expect(visible(page.getByTestId("explore-card"))).toBeVisible();
  await page.getByTestId("discover-view-grid").click();
  await expect(page.getByTestId("movie-grid").getByTestId(/^movie-card-/).first()).toBeVisible();
  await page.goto("/movie/27205");
  await expect(page.getByTestId("movie-title")).toHaveText("Inception");
  await page.goto("/login");
  await expect(page.getByTestId("login-submit")).toBeVisible();
  expect(violations).toEqual([]);

  // Unknown pages and API responses carry policies too.
  const missing = await request.get("/definitely-not-a-page");
  expect(missing.status()).toBe(404);
  expect(missing.headers()["content-security-policy"]).toContain("default-src 'self'");
  const api = await request.get("/api/health");
  expect(api.headers()["content-security-policy"]).toBe("default-src 'none'; frame-ancestors 'none'");
});

// On phones (and in Safari) Firebase Auth prepares popup sign-in as soon as it
// starts, loading Google's API script and a hidden frame from the auth domain.
// The policy has to allow both while a popup sign-in provider is on, as in this
// build. With none on, the app doesn't load them (tests/unit/firebaseAuth.test.ts).
for (const device of ["iPhone 13", "Pixel 7"]) {
  test(`pages load on a phone (${device}) without CSP violations`, async ({ browser }) => {
    const context = await browser.newContext(phoneOptions(browser, device));
    const page = patchPage(await context.newPage());
    const errors = trackErrors(page);
    const violations = await trackCspViolations(page);

    await page.goto("/");
    // The header's sign-in button appears once Firebase Auth has initialized.
    await expect(visible(page.getByTestId("header-sign-in"))).toBeVisible();
    await page.goto("/login");
    await expect(page.getByTestId("login-submit")).toBeVisible();

    expect(violations).toEqual([]);
    expect(errors.filter((e) => /Content Security Policy/i.test(e))).toEqual([]);
    await context.close();
  });
}
