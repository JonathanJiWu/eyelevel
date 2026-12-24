import { test as base, devices, expect, type Browser, type Locator, type Page } from "@playwright/test";
import { uniqueUser, type TestUser } from "./testUsers";

export { expect };

/**
 * Make page.goto / page.reload wait until React has hydrated the statically
 * rendered HTML (the app sets <html data-hydrated="true"> on mount), so tests
 * never interact with server-rendered markup that is about to be replaced.
 */
export function patchPage(page: Page): Page {
  printErrors(page);
  const waitForApp = () => page.waitForSelector('html[data-hydrated="true"]', { state: "attached", timeout: 30_000 });
  // A full page load drops Firestore writes that are still in flight (the app
  // keeps no offline cache). Wait for pending writes first, like a person
  // would naturally do by not reloading mid-save.
  const settle = () =>
    page
      .evaluate(() =>
        Promise.race([
          (window as unknown as { __eyelevel?: { waitForPendingWrites(): Promise<void> } }).__eyelevel?.waitForPendingWrites(),
          new Promise((resolve) => setTimeout(resolve, 10_000)),
        ]),
      )
      .catch(() => undefined);
  const goto = page.goto.bind(page);
  const reload = page.reload.bind(page);
  page.goto = (async (...args: Parameters<Page["goto"]>) => {
    await settle();
    const response = await goto(...args);
    await waitForApp();
    return response;
  }) as Page["goto"];
  page.reload = (async (...args: Parameters<Page["reload"]>) => {
    await settle();
    const response = await reload(...args);
    await waitForApp();
    return response;
  }) as Page["reload"];
  return page;
}

export const test = base.extend({
  page: async ({ page }, use) => {
    await use(patchPage(page));
  },
});

/**
 * A phone's context options for this browser. Firefox can emulate a phone's
 * size and touch, but not its mobile viewport handling (isMobile).
 */
export function phoneOptions(browser: Browser, device: string) {
  const { defaultBrowserType: _browserType, ...phone } = devices[device];
  return browser.browserType().name() === "firefox" ? { ...phone, isMobile: false } : phone;
}

export async function newPage(browser: Browser) {
  const context = await browser.newContext();
  return { context, page: patchPage(await context.newPage()) };
}

/**
 * Navigators keep previously visited screens mounted (hidden), so header
 * controls can exist several times in the DOM; target the visible one.
 */
export const visible = (locator: Locator) => locator.filter({ visible: true });

/** Scrolls `scroller` (the element under the mouse) by `dy` pixels, like a mouse wheel or a swipe. */
export async function wheel(page: Page, scroller: Locator, dy: number) {
  await scroller.hover();
  await page.mouse.wheel(0, dy);
}

/** Opens a Filters sheet's "More filters" (Themes & movements, Studios, Country of origin, Original language, Reception, Runtime, Age rating (US)) when it's collapsed. */
export async function openMoreFilters(sheet: Locator) {
  const more = sheet.getByTestId("filters-more");
  if ((await more.getAttribute("aria-expanded")) !== "true") await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
}

/**
 * What runs past the side of the screen as it's shown, each named: what
 * expectFits and the audit's layout check fail on. Runs in the page
 * (page.evaluate(findOverflow, leaveOut)).
 *
 * The page mustn't be wider than the window. But screens scroll inside
 * react-native-web's vertical ScrollViews, which are overflow-x hidden, under
 * a body that's overflow hidden: what's too wide there is cut off, not
 * scrolled, and the page's own width doesn't show it. So also:
 * - no element may run past the window's right or left edge, or past either
 *   side of a box that scrolls up and down (where it's cut off), whether it
 *   straddles that edge or is wholly past it (pushed off the end of a row, or
 *   off the start of one packed to the right). Only the outermost of a run is
 *   named;
 * - no box that scrolls up and down may be wider inside than it shows (a
 *   word too long for its line), when nothing in it was named already.
 *
 * Not counted: what's in a box that scrolls sideways (it scrolls into view),
 * what a box of its own cuts off inside what shows, on purpose (a fan of
 * posters, text cut with an ellipsis), and what isn't shown. Nor is what
 * matches the selector `leaveOut`, or is in what does ("" leaves out nothing);
 * nor, then, a box that scrolls up and down which something left out runs past.
 */
export function findOverflow(leaveOut: string): string[] {
  const problems: string[] = [];
  const width = innerWidth;
  const round = (n: number) => Math.round(n);
  const describe = (el: Element) => {
    const box = el.getBoundingClientRect();
    const own = el.getAttribute("data-testid");
    const within = el.parentElement?.closest("[data-testid]")?.getAttribute("data-testid");
    const role = el.getAttribute("role");
    const name = (el.getAttribute("aria-label") ?? (el as HTMLElement).innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 48);
    const at = `${round(box.width)}×${round(box.height)} at ${round(box.left + scrollX)},${round(box.top + scrollY)}`;
    return `${el.tagName.toLowerCase()}${role ? `[role=${role}]` : ""}${own ? ` #${own}` : ""}${within ? ` in #${within}` : ""}${name ? ` "${name}"` : ""} ${at}`;
  };
  const shown = (el: Element) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const leftOut = (el: Element) => leaveOut !== "" && el.closest(leaveOut) !== null;
  type Kind = "visible" | "sideways" | "upAndDown" | "clips";
  const kindOf = (style: CSSStyleDeclaration): Kind => {
    if (style.overflowX === "visible") return "visible";
    if (style.overflowX === "auto" || style.overflowX === "scroll") return "sideways";
    return style.overflowY === "auto" || style.overflowY === "scroll" ? "upAndDown" : "clips";
  };
  /** Where a box stops showing what's in it, on each side: inside its border (and scroll bar). */
  const innerLeft = (el: Element) => el.getBoundingClientRect().left + el.clientLeft;
  const innerRight = (el: Element) => innerLeft(el) + el.clientWidth;

  const pageWidth = document.documentElement.scrollWidth;
  if (pageWidth > width + 1) problems.push(`overflow: the page is ${pageWidth} px wide in a ${width} px window`);

  // Each element's edges, worked out from its parent's (in document order, parents come first): on each side, the
  // window's edge, or the side of the nearest box that scrolls up and down, if that's further in. None on a side
  // where a box of its own cuts it off inside what shows; none at all when it scrolls sideways into view.
  type Side = { at: number; by: Element | null } | null;
  type Edges = { left: Side; right: Side } | null;
  const edges = new Map<Element, Edges>();
  const kinds = new Map<Element, Kind>();
  const all = Array.from(document.body.querySelectorAll("*"));
  for (const el of all) {
    const style = getComputedStyle(el);
    kinds.set(el, kindOf(style));
    const parent = el.parentElement;
    // Fixed: only the window cuts it off. (So does the body, here.)
    if (style.position === "fixed" || !parent || parent === document.body) {
      edges.set(el, { left: { at: 0, by: null }, right: { at: width, by: null } });
      continue;
    }
    const outer = edges.get(parent);
    const kind = kinds.get(parent);
    if (!outer || kind === "sideways") {
      edges.set(el, null);
      continue;
    }
    let { left, right } = outer;
    if (kind === "upAndDown") {
      const [start, end] = [innerLeft(parent), innerRight(parent)];
      if (left && start > left.at) left = { at: start, by: parent };
      if (right && end < right.at) right = { at: end, by: parent };
    } else if (kind === "clips") {
      const box = parent.getBoundingClientRect();
      if (left && box.left > left.at + 1) left = null;
      if (right && box.right < right.at - 1) right = null;
    }
    edges.set(el, left || right ? { left, right } : null);
  }

  const past = { right: new Map<Element, Element | null>(), left: new Map<Element, Element | null>() };
  const excused: Element[] = [];
  for (const el of all) {
    const edge = edges.get(el);
    if (!edge) continue;
    const box = el.getBoundingClientRect();
    const overRight = !!edge.right && box.right > edge.right.at + 1;
    const overLeft = !!edge.left && box.left < edge.left.at - 1;
    if (!box.width || !box.height || (!overRight && !overLeft) || !shown(el)) continue;
    if (leftOut(el)) excused.push(el);
    else {
      if (overRight) past.right.set(el, edge.right!.by);
      if (overLeft) past.left.set(el, edge.left!.by);
    }
  }
  for (const side of ["right", "left"] as const) {
    for (const [el, by] of past[side]) {
      if (el.parentElement && past[side].has(el.parentElement)) continue;
      const box = el.getBoundingClientRect();
      const over = round(side === "right" ? box.right - (by ? innerRight(by) : width) : (by ? innerLeft(by) : 0) - box.left);
      problems.push(`overflow: ${describe(el)} runs ${over} px past ${by ? `the ${side} side of ${describe(by)}, which scrolls up and down` : `the ${side} edge`}`);
    }
  }

  // Boxes that scroll up and down, wider inside than they show, with nothing in them named: text too long, say.
  for (const [scroller, kind] of kinds) {
    if (kind !== "upAndDown" || !shown(scroller)) continue;
    const box = scroller.getBoundingClientRect();
    const extra = scroller.scrollWidth - scroller.clientWidth;
    if (extra <= 1 || box.right <= 0 || box.left >= width || leftOut(scroller) || [...past.right.keys(), ...past.left.keys(), ...excused].some((el) => scroller.contains(el))) continue;
    // The innermost box whose own content runs past it, to start looking.
    const inner = Array.from(scroller.querySelectorAll("*")).filter((el) => kinds.get(el) === "visible" && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && shown(el)).pop();
    problems.push(`overflow: ${describe(scroller)} is ${extra} px wider inside than it shows${inner ? `, from ${describe(inner)}` : ""}`);
  }
  return problems;
}

/** The page fits the window at its current size: nothing scrolls sideways, and nothing is cut off at the side (findOverflow). */
export async function expectFits(page: Page) {
  expect(await page.evaluate(findOverflow, ""), "what runs past the side").toEqual([]);
}

/** No fill: Secondary and Quiet buttons. */
export const TRANSPARENT = "rgba(0, 0, 0, 0)";
/** The danger tone's words (danger), dark and light. */
export const DANGER_INKS = ["rgb(213, 96, 74)", "rgb(179, 38, 30)"];
/** The Main danger button's fill (dangerStrong), dark and light: only inside a confirmation. */
export const DANGER_FILLS = ["rgb(180, 68, 47)", "rgb(179, 38, 30)"];

/** How a button is drawn: its fill (Main is filled), its edge (Secondary has one), the colour of its words, and its height. */
export async function buttonLook(button: Locator) {
  return button.evaluate((el) => {
    const style = getComputedStyle(el);
    // Its words: the last piece of text in it (an icon, drawn as a character of the icon font, comes first).
    const words = Array.from(el.querySelectorAll("*")).filter((node) => node.children.length === 0 && node.textContent?.trim());
    const last = words[words.length - 1];
    return { fill: style.backgroundColor, edge: style.borderTopWidth, ink: last ? getComputedStyle(last).color : "", height: el.getBoundingClientRect().height };
  });
}

/** Quiet in the danger tone: red words, no fill and no edge, 44 high. The way into a delete. */
export async function expectQuietDanger(button: Locator) {
  const look = await buttonLook(button);
  expect(look, "no fill, no edge").toMatchObject({ fill: TRANSPARENT, edge: "0px" });
  expect(DANGER_INKS, "red words").toContain(look.ink);
  expect(look.height).toBeGreaterThanOrEqual(44);
}

/** The buttons sit on one line, centred on each other (a 44 px Secondary in the middle of a 48 px Main). */
export async function expectOneCentreLine(...buttons: Locator[]) {
  const centres = await Promise.all(buttons.map(async (button) => {
    const box = (await button.boundingBox())!;
    return box.y + box.height / 2;
  }));
  for (const centre of centres) expect(Math.abs(centre - centres[0]), `centres ${centres.join(", ")}`).toBeLessThan(0.75);
}

export const AUTH_EMULATOR = process.env.E2E_AUTH_EMULATOR ?? "http://127.0.0.1:9199";
export const TMDB = process.env.E2E_TMDB ?? "http://127.0.0.1:4010";
export const PROJECT = process.env.E2E_PROJECT ?? "demo-eyelevel";
export { PASSWORD, uniqueUser, type TestUser } from "./testUsers";

/** Expected console noise: failed image loads for intentionally missing posters, aborted fetches, going offline on purpose. */
const CONSOLE_NOISE = /Failed to load resource|net::ERR_ABORTED|ERR_INTERNET_DISCONNECTED/;
// WebKit's wording for Firestore's long-polling channel requests (another origin) being cut off between pages.
const FIRESTORE_CHANNEL_ABORT = /\/google\.firestore\.v1\.Firestore\/(Listen|Write)\/channel.*due to access control checks/;

/**
 * Whether an error is expected noise (not a real problem). Console errors may be
 * either list; an uncaught page error only the Firestore channel abort, so a real
 * exception that happens to mention a failed load still counts.
 */
export function isKnownNoise(text: string, source: "console" | "page" = "console") {
  return FIRESTORE_CHANNEL_ABORT.test(text) || (source === "console" && CONSOLE_NOISE.test(text));
}

/**
 * Prints the page's errors as they happen (uncaught ones, console errors and a
 * crashed tab), with the test and the page's address: a test that times out,
 * on a blank page say, still shows what went wrong. (trackErrors reports only
 * when a test ends.)
 */
function printErrors(page: Page) {
  let title = "";
  try {
    title = base.info().titlePath.slice(1).join(" › ");
  } catch {
    // Not inside a test.
  }
  const print = (kind: string, text: string) => console.error(`[${kind}] ${title} · ${page.url()}\n  ${text}`);
  page.on("pageerror", (e) => {
    if (!isKnownNoise(e.message, "page")) print("page error", e.stack ?? e.message);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error" && !isKnownNoise(msg.text())) print("console error", msg.text());
  });
  page.on("crash", () => print("page crashed", "the browser tab crashed"));
}

/** Collect console errors / page errors so tests can assert a clean console. */
export function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => {
    if (!isKnownNoise(e.message, "page")) errors.push(`pageerror: ${e.message}`);
  });
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (isKnownNoise(text)) return;
    errors.push(text);
  });
  return errors;
}

/** Collect Content-Security-Policy violations ("<directive> <blocked URI>") reported by the page, across navigations. */
export async function trackCspViolations(page: Page) {
  const violations: string[] = [];
  await page.exposeFunction("__reportCspViolation", (v: string) => violations.push(v));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __reportCspViolation: (v: string) => void }).__reportCspViolation(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  return violations;
}

export async function register(page: Page, user: TestUser, { redirect }: { redirect?: string } = {}) {
  await page.goto(redirect ? `/register?redirect=${encodeURIComponent(redirect)}` : "/register");
  await page.getByTestId("register-name").fill(user.displayName);
  const username = page.getByTestId("register-username");
  await username.fill(user.username);
  await page.getByTestId("register-email").fill(user.email);
  await page.getByTestId("register-password").fill(user.password);
  await expect(page.getByText(`@${user.username} is available`)).toBeVisible();
  await page.getByTestId("register-submit").click();
  await expect(page).not.toHaveURL(/\/register/);
  await confirmOnPanel(page, user.email);
  await waitForSetup(user.username);
  await expect(visible(page.getByTestId("header-profile"))).toBeVisible();
}

/**
 * Waits until the account is set up after its address is confirmed: its
 * username is claimed (in the same write as its profile), and its agreement to
 * the community rules is recorded (in a write right after, which a page load
 * straight away could drop: the account would then be asked to agree before
 * its first post). The header shows the avatar as soon as someone signs in,
 * before then.
 */
export async function waitForSetup(username: string) {
  const claim = `${FIRESTORE_EMULATOR}/v1/projects/${PROJECT}/databases/(default)/documents/usernames/${username.toLowerCase()}`;
  let uid = "";
  await expect
    .poll(
      async () => {
        const res = await fetch(claim, { headers: { Authorization: "Bearer owner" } });
        if (res.ok) uid = ((await res.json()) as { fields: { uid: { stringValue: string } } }).fields.uid.stringValue;
        return res.ok;
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  await expect.poll(() => rulesAccepted(uid), { timeout: 15_000 }).toBe(1);
}

/** The version of the community rules an account agreed to (users/{uid}.rulesAccepted), read as an admin; null if none. */
export async function rulesAccepted(uid: string): Promise<number | null> {
  const res = await fetch(`${FIRESTORE_EMULATOR}/v1/projects/${PROJECT}/databases/(default)/documents/users/${uid}`, { headers: { Authorization: "Bearer owner" } });
  if (!res.ok) return null;
  const value = ((await res.json()) as { fields?: { rulesAccepted?: { integerValue?: string } } }).fields?.rulesAccepted?.integerValue;
  return value === undefined ? null : Number(value);
}

/** Applies the latest confirmation link sent to `email`, as opening it would. */
export async function confirmEmail(email: string) {
  let code: string | undefined;
  await expect.poll(async () => (code = (await oobCodes(email)).filter((c) => c.requestType === "VERIFY_EMAIL").pop()?.oobCode)).toBeTruthy();
  const res = await fetch(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-api-key`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ oobCode: code }),
  });
  expect(res.ok, await res.clone().text()).toBe(true);
}

/**
 * On the "Confirm your email" panel: opens the link (sending it first if the
 * panel offers to) and comes back to the app.
 */
export async function confirmOnPanel(page: Page, email: string) {
  const panel = page.getByTestId("confirm-email");
  await expect(panel).toBeVisible();
  const send = page.getByTestId("confirm-email-send");
  if (await send.isVisible()) await send.click();
  await confirmEmail(email);
  // The panel also notices by itself, so the button may already be gone.
  await page
    .getByTestId("confirm-email-check")
    .click({ timeout: 3000 })
    .catch(() => undefined);
  await expect(panel).toHaveCount(0);
}

export async function signIn(page: Page, user: TestUser) {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(user.email);
  await page.getByTestId("login-password").fill(user.password);
  await page.getByTestId("login-submit").click();
  await expect(visible(page.getByTestId("header-profile"))).toBeVisible();
}

export async function signOut(page: Page) {
  await page.goto("/profile");
  await page.getByTestId("sign-out").click();
  await expect(signedOutHeader(page)).toBeVisible();
}

/**
 * The header's "Sign in" button once signed out. Signing out (or deleting the
 * account) leaves the profile for Discover, and both tabs stay mounted with
 * their headers, so take the first.
 */
export const signedOutHeader = (page: Page) => visible(page.getByTestId("header-sign-in")).first();

export async function newUserPage(browser: Browser, prefix: string) {
  const { context, page } = await newPage(browser);
  const user = uniqueUser(prefix);
  await register(page, user);
  return { context, page, user };
}

export function toast(page: Page) {
  return page.getByTestId("toast").last();
}

/** A film page's own rating: one slider, named by the label over it, whose aria-valuenow is the stars (0 when not rated). */
export const filmRating = (page: Page) => visible(page.getByRole("slider", { name: "Your rating" }));

/** Add a movie (by TMDB id) to one or more lists from its detail page. */
export async function addToLists(page: Page, movieId: number, listNames: string[]) {
  await page.goto(`/movie/${movieId}`);
  await page.getByTestId("choose-lists").click();
  const picker = page.getByTestId("list-picker");
  await expect(picker).toBeVisible();
  for (const name of listNames) {
    const option = picker.getByTestId(`list-option-${name}`);
    if ((await option.getAttribute("aria-checked")) !== "true") await option.click();
  }
  await picker.getByTestId("list-picker-save").click();
  await expect(picker).toBeHidden();
}

/** Creates a list from the lists page and lands on it. */
export async function createList(page: Page, name: string, visibility: "friends" | "private") {
  await page.goto("/lists");
  await page.getByTestId("create-list").click();
  await page.getByTestId("list-name-input").fill(name);
  await page.getByTestId(`visibility-${visibility}`).click();
  await page.getByTestId("list-editor-submit").click();
  await expect(page.getByTestId("list-title")).toHaveText(name);
}

/** On a list's page: opens Edit and presses its Delete list, which asks the question (the caller answers it). */
export async function askToDeleteList(page: Page) {
  await page.getByTestId("edit-list").click();
  await page.getByTestId("list-editor").getByTestId("delete-list").click();
}

/**
 * Goes to your profile and opens one of its settings: Privacy and Account expand in place; Streaming services and
 * Movie preferences open a sheet.
 */
export async function openProfileSection(page: Page, section: "privacy" | "account" | "streaming" | "preferences") {
  await page.goto("/profile");
  const row = visible(page.getByTestId(`settings-${section}`));
  await row.click();
  if (section === "privacy" || section === "account") await expect(row).toHaveAttribute("aria-expanded", "true");
  else await expect(page.getByTestId(section === "streaming" ? "services-sheet" : "preferences-sheet")).toBeVisible();
}

/** On someone's profile: opens the More menu, whose items are Report and Block (or Unblock). */
export async function openUserMenu(page: Page) {
  await visible(page.getByTestId("user-more")).click();
  await expect(page.getByRole("dialog", { name: "More" })).toBeVisible();
}

/** Closes the More menu with Escape (heard once the sheet has finished fading in, so pressed until it closes). */
export async function closeUserMenu(page: Page) {
  const menu = page.getByRole("dialog", { name: "More" });
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden({ timeout: 1000 });
  }).toPass();
}

export type Provider = "google" | "github" | "facebook";

/**
 * Runs `open` (by default: clicks "Continue with <provider>") and returns the
 * Auth emulator's sign-in window, which stands in for Google, GitHub and Facebook.
 */
export async function providerWindow(page: Page, provider: Provider, open = () => page.getByTestId(`${provider}-sign-in`).click()) {
  const [popup] = await Promise.all([page.waitForEvent("popup"), open()]);
  await popup.waitForLoadState("domcontentloaded");
  return popup;
}

/**
 * Makes the emulator's GitHub and Facebook sign-in windows behave like the real ones.
 *
 * In production Firebase doesn't treat GitHub or Facebook as proof that someone owns
 * an email address, so when that address already has an account it refuses the
 * sign-in and asks for the usual one first. The emulator's window marks every
 * address as verified, which makes it quietly sign in to the existing account
 * instead. It also returns only an ID token, while the real sites return an access
 * token, which is what the app keeps to connect the provider later (and uses to
 * read who someone follows on GitHub).
 *
 * `numericIds`: give new accounts ids like GitHub's (a number) instead of the
 * emulator's 40 random digits, so GitHub's API can be stood in for.
 */
export async function useRealProviderRules(page: Page, { numericIds = false } = {}) {
  await page.context().route(`${AUTH_EMULATOR}/emulator/auth/handler?**`, async (route) => {
    const provider = new URL(route.request().url()).searchParams.get("providerId");
    const response = await route.fetch();
    let body = await response.text();
    if (provider === "github.com" || provider === "facebook.com") {
      const unverified = body.replace("email_verified: true,", "email_verified: false,");
      const withAccessToken = unverified.replace(
        "url += '&id_token=' + urlEncodedIdToken;",
        "url += '&id_token=' + urlEncodedIdToken + '&access_token=' + urlEncodedIdToken;",
      );
      // Fail loudly if a newer emulator changes the code this relies on.
      expect(unverified, "emulator sign-in window changed").not.toBe(body);
      expect(withAccessToken, "emulator sign-in window changed").not.toBe(unverified);
      body = withAccessToken;
      if (numericIds) {
        const numeric = body.replace(
          "function randomProviderRawId() {",
          "function randomProviderRawId() { return String(100000000 + Math.floor(Math.random() * 900000000));",
        );
        expect(numeric, "emulator sign-in window changed").not.toBe(body);
        body = numeric;
      }
    }
    await route.fulfill({ response, body });
  });
}

/** In the emulator's sign-in window, creates a new provider account. */
export async function addProviderAccount(popup: Page, email: string, name: string) {
  await popup.locator("#add-account-button").click();
  await popup.locator("#email-input").fill(email);
  await popup.locator("#display-name-input").fill(name);
  await popup.locator("#sign-in").click();
}

export const FIRESTORE_EMULATOR = process.env.E2E_FIRESTORE_EMULATOR ?? "http://127.0.0.1:8180";

/** The Auth emulator's record of an account (as an admin), e.g. for a provider's id for it. */
export async function lookupAccount(email: string) {
  const res = await fetch(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:lookup`, {
    method: "POST",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ email: [email] }),
  });
  expect(res.ok, await res.clone().text()).toBe(true);
  const body = (await res.json()) as { users?: { localId: string; providerUserInfo?: { providerId: string; rawId: string }[] }[] };
  const account = body.users?.[0];
  if (!account) throw new Error(`No account for ${email}`);
  return account;
}

/** Every "find friends" lookup entry (findBy/{key} -> { uid }), read as an admin. */
export async function findByEntries(): Promise<{ key: string; uid: string }[]> {
  const res = await fetch(`${FIRESTORE_EMULATOR}/v1/projects/${PROJECT}/databases/(default)/documents/findBy?pageSize=1000`, {
    headers: { Authorization: "Bearer owner" },
  });
  expect(res.ok, await res.clone().text()).toBe(true);
  const body = (await res.json()) as { documents?: { name: string; fields?: { uid?: { stringValue?: string } } }[] };
  return (body.documents ?? []).map((d) => ({ key: decodeURIComponent(d.name.split("/").pop() ?? ""), uid: d.fields?.uid?.stringValue ?? "" }));
}

/** Latest out-of-band (password reset / verification) codes from the Auth emulator. */
export async function oobCodes(email: string) {
  const res = await fetch(`${AUTH_EMULATOR}/emulator/v1/projects/${PROJECT}/oobCodes`);
  const body = (await res.json()) as { oobCodes: { email: string; requestType: string; oobCode: string }[] };
  return body.oobCodes.filter((c) => c.email === email);
}

/** What the site owner does in the Firebase console: add the account to `editors`. */
export async function makeEditor(uid: string) {
  const res = await fetch(`${FIRESTORE_EMULATOR}/v1/projects/${PROJECT}/databases/(default)/documents/editors/${uid}`, {
    method: "PATCH",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { name: { stringValue: "E2E editor" } } }),
  });
  expect(res.ok, await res.text()).toBe(true);
}
