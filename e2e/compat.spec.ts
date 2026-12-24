/**
 * eyelevel across browsers, devices and languages, in Chromium: older
 * browsers (newer built-ins taken away before the page loads), phones from the
 * narrowest to tablets and landscape, real touch, other languages and time
 * zones, and the page translation browsers offer. (Real Safari and Firefox
 * engines run the smoke and swipe tests in CI.)
 */
import type { Browser, BrowserContext, BrowserContextOptions, CDPSession, Locator, Page } from "@playwright/test";
import { expect, findOverflow, newPage, patchPage, phoneOptions, test, trackErrors, visible } from "./helpers";
import { escapeRegExp, joinAsGuest, newPhonePage, onScreen, startRound, swipeAll } from "./swipe-helpers";

/** Takes away built-ins that iPhones on iOS 15 and Firefox before 115 don't have. */
function olderBrowser() {
  const array = Array.prototype as unknown as Record<string, unknown>;
  for (const name of ["findLast", "findLastIndex", "toSpliced", "toSorted", "toReversed", "with"]) delete array[name];
  if (typeof Crypto !== "undefined") delete (Crypto.prototype as unknown as Record<string, unknown>).randomUUID;
}

test("works in browsers without the newest built-ins (iPhones on iOS 15, older Firefox)", async ({ browser }) => {
  test.setTimeout(150_000);
  const ana = await newPage(browser);
  await ana.page.addInitScript(olderBrowser);
  const anaErrors = trackErrors(ana.page);

  // Getting around: tabs, a film from the cards and from the grid, back.
  await ana.page.goto("/");
  expect(await ana.page.evaluate(() => typeof (Array.prototype as unknown as Record<string, unknown>).toSpliced)).toBe("function");
  await visible(ana.page.getByTestId("tab-together")).click();
  await expect(ana.page).toHaveURL(/\/together$/);
  await visible(ana.page.getByTestId("tab-discover")).click();
  await expect(ana.page).toHaveURL(/\/$/);
  // The top card's title (the cards stacked behind it have titles too).
  const top = visible(ana.page.getByTestId("explore-card")).getByTestId("explore-card-title");
  const first = await top.innerText();
  await visible(ana.page.getByTestId("explore-pass")).click();
  await expect(top).not.toHaveText(first);
  await visible(ana.page.getByTestId("explore-card")).click();
  await expect(ana.page).toHaveURL(/\/movie\/\d+/);
  await ana.page.goBack();
  await expect(ana.page).toHaveURL(/\/$/);
  await visible(ana.page.getByTestId("discover-view-grid")).click();
  await visible(ana.page.getByTestId(/^movie-card-\d+$/)).first().click();
  await expect(ana.page).toHaveURL(/\/movie\/\d+/);
  await ana.page.goBack();
  await expect(ana.page).toHaveURL(/\/\?view=grid$/);

  // A round, start to finish.
  const code = await startRound(ana.page, "Ana");
  const ben = await newPhonePage(browser);
  await ben.page.addInitScript(olderBrowser);
  const benErrors = trackErrors(ben.page);
  await joinAsGuest(ben.page, code, "Ben");
  await swipeAll(ana.page, [1, 2]);
  await swipeAll(ben.page, [2, 3]);
  await expect(onScreen(ana.page, "round-results-heading")).toHaveText("1 film you both want to watch");
  await expect(onScreen(ben.page, "round-results-heading")).toHaveText("1 film you both want to watch");

  expect(anaErrors).toEqual([]);
  expect(benErrors).toEqual([]);
  await ana.context.close();
  await ben.context.close();
});

/**
 * What a browser's page translation (Google Translate in Chrome) does to the
 * page: every bit of text is swapped for <font> elements holding the
 * translation, and anything that changes later is translated again.
 */
function translatePage() {
  const translate = () => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) =>
        node.nodeValue?.trim() && !node.parentElement?.closest("font, script, style, textarea, input") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
    });
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    for (const node of nodes) {
      const outer = document.createElement("font");
      const inner = document.createElement("font");
      outer.style.verticalAlign = inner.style.verticalAlign = "inherit";
      inner.textContent = `«${node.nodeValue}»`;
      outer.appendChild(inner);
      node.parentNode?.replaceChild(outer, node);
    }
  };
  translate();
  new MutationObserver(translate).observe(document.body, { childList: true, subtree: true, characterData: true });
}

/** A locator's text without the stand-in translation's « » marks. */
const untranslated = (locator: Locator) => expect.poll(async () => ((await locator.textContent()) ?? "").replace(/[«»]/g, ""), { timeout: 15_000 });

test("keeps working, and counting, while the browser translates the page", async ({ browser }) => {
  test.setTimeout(150_000);
  const ana = await newPage(browser);
  const anaErrors = trackErrors(ana.page);
  const code = await startRound(ana.page, "Ana");
  await ana.page.evaluate(translatePage);
  const ben = await newPhonePage(browser);
  await joinAsGuest(ben.page, code, "Ben");

  // Ana swipes on the translated page: the cards, the count and the results keep up.
  const progress = onScreen(ana.page, "swipe-progress");
  for (let i = 1; i <= 10; i++) {
    await untranslated(progress).toBe(`${i} of 10`);
    await onScreen(ana.page, [1, 2].includes(i) ? "swipe-like" : "swipe-pass").click();
  }
  await expect(onScreen(ana.page, "round-results")).toBeVisible();
  await untranslated(onScreen(ana.page, "round-results-status")).toBe("Still swiping: Ben (0/10)");
  await swipeAll(ben.page, [2, 3]);
  await untranslated(onScreen(ana.page, "round-results-heading")).toBe("1 film you both want to watch");
  await untranslated(onScreen(ana.page, "round-results-status")).toBe("Everyone's done.");
  await untranslated(onScreen(ana.page, "round-people")).toContain("Ben");
  // Taking out text the translation moved doesn't break the page.
  const moved = await ana.page.evaluate(() => {
    const parent = document.createElement("div");
    const text = document.createTextNode("Ben");
    parent.appendChild(text);
    const font = document.createElement("font");
    parent.replaceChild(font, text);
    font.appendChild(text);
    try {
      parent.removeChild(text);
      parent.insertBefore(document.createTextNode("Cy"), text);
      return parent.textContent;
    } catch (error) {
      return String(error);
    }
  });
  expect(moved).toBe("BenCy");

  expect(anaErrors).toEqual([]);
  await ana.context.close();
  await ben.context.close();
});

/** The element is wholly within the screen's width. */
async function expectWithinWidth(page: Page, locator: Locator) {
  const box = (await locator.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
}

/**
 * Screens from the narrowest phone to a big monitor. `deckCutOff`: the frozen
 * card-swiping deck runs past the sides there (see the test). `arrows`: the arrows
 * beside the card expected there (small and faint for a finger, a proper
 * button for a mouse, none where the card can't spare the room).
 */
const SCREENS: { name: string; arrows: "none" | "touch" | "mouse"; deckCutOff?: boolean; options: (browser: Browser) => BrowserContextOptions }[] = [
  {
    name: "a folding phone's cover screen (280 px)",
    arrows: "none",
    deckCutOff: true,
    options: () => ({ viewport: { width: 280, height: 653 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 }),
  },
  { name: "an iPhone SE (320 px)", arrows: "touch", options: (browser) => phoneOptions(browser, "iPhone SE") },
  { name: "a Galaxy S8 (360 px)", arrows: "touch", options: (browser) => phoneOptions(browser, "Galaxy S8") },
  { name: "a Pixel 7", arrows: "touch", options: (browser) => phoneOptions(browser, "Pixel 7") },
  { name: "an iPhone on its side", arrows: "touch", options: (browser) => phoneOptions(browser, "iPhone 13 landscape") },
  { name: "an iPad mini", arrows: "touch", options: (browser) => phoneOptions(browser, "iPad Mini") },
  { name: "an iPad Pro on its side", arrows: "touch", options: (browser) => phoneOptions(browser, "iPad Pro 11 landscape") },
  { name: "a 2560 px screen", arrows: "mouse", options: () => ({ viewport: { width: 2560, height: 1440 } }) },
];

/** The arrows beside the card: on the screen, beside the card rather than on it, and the size and strength expected. */
async function expectArrows(page: Page, card: Locator, kind: "touch" | "mouse") {
  const cardBox = (await card.boundingBox())!;
  for (const side of ["left", "right"] as const) {
    const arrow = onScreen(page, `swipe-arrow-${side}`);
    await expectWithinWidth(page, arrow);
    const box = (await arrow.boundingBox())!;
    if (side === "left") expect(box.x + box.width).toBeLessThanOrEqual(cardBox.x);
    else expect(box.x).toBeGreaterThanOrEqual(cardBox.x + cardBox.width);
    const opacity = Number(await arrow.evaluate((el) => getComputedStyle(el).opacity));
    if (kind === "touch") {
      expect(box.width).toBeLessThanOrEqual(28);
      expect(opacity).toBeLessThan(0.7);
    } else {
      expect(Math.round(box.width)).toBe(40);
      expect(opacity).toBe(1);
    }
  }
}

test.describe("every size of screen", () => {
  let host: { context: BrowserContext; page: Page };
  let code = "";
  test.beforeAll(async ({ browser }) => {
    host = await newPage(browser);
    code = await startRound(host.page, "Ana");
  });
  test.afterAll(async () => host?.context.close());

  for (const screen of SCREENS) {
    test(`Discover and a round fit ${screen.name}`, async ({ browser }) => {
      const context = await browser.newContext(screen.options(browser));
      const page = patchPage(await context.newPage());
      const errors = trackErrors(page);
      // At 280 px the card-swiping deck, with its buttons, is 304 px wide and cut off 12 px at each side (the undo
      // button's edge too), on Discover and in a round. It's frozen, the card swiping the owner excluded, so it's
      // left out on that screen and listed among the owner's remaining issues; the rest must fit.
      const deck = screen.deckCutOff ? '[data-testid="explore"], [data-testid="swipe-deck"]' : "";
      await page.goto("/");
      await expect(page.getByTestId("swipe-hero")).toBeVisible();
      expect(await page.evaluate(findOverflow, deck), "what runs past the side").toEqual([]);
      for (const id of ["swipe-hero", "swipe-hero-start", "swipe-hero-join"]) await expectWithinWidth(page, page.getByTestId(id));

      await page.goto(`/swipe/${code}`);
      await page.getByTestId("round-join-name").fill("Kim");
      await page.getByTestId("round-join-button").click();
      const card = onScreen(page, "swipe-card");
      await expect(card).toBeVisible();
      expect(await page.evaluate(findOverflow, deck), "what runs past the side").toEqual([]);
      await expectWithinWidth(page, card);
      if (screen.arrows === "none") await expect(page.getByTestId("swipe-arrow-right")).toHaveCount(0);
      else await expectArrows(page, card, screen.arrows);
      // The buttons are there to tap, scrolling if the screen is short.
      const like = onScreen(page, "swipe-like");
      await like.scrollIntoViewIfNeeded();
      await expect(like).toBeInViewport();
      await expectWithinWidth(page, like);
      await like.click();
      await expect(onScreen(page, "swipe-progress")).toHaveText("2 of 10");
      // And the arrow, tapped or clicked.
      if (screen.arrows === "touch") await onScreen(page, "swipe-arrow-right").tap();
      if (screen.arrows === "mouse") await onScreen(page, "swipe-arrow-right").click();
      if (screen.arrows !== "none") await expect(onScreen(page, "swipe-progress")).toHaveText("3 of 10");
      expect(errors).toEqual([]);
      await context.close();
    });
  }
});

test("a finger swipe on a phone's touch screen", async ({ browser }) => {
  test.skip(browser.browserType().name() !== "chromium", "touch input goes through Chromium's DevTools protocol");
  const host = await newPage(browser);
  const code = await startRound(host.page, "Ana");
  const { context, page } = await newPhonePage(browser, "Pixel 7");
  await joinAsGuest(page, code, "Kim");
  const cdp = await context.newCDPSession(page);
  const card = onScreen(page, "swipe-card");
  const middle = async (locator: Locator) => {
    const box = (await locator.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  /** A finger on the card, moved `dx` sideways (then `back`), and lifted. */
  const swipe = async (dx: number, back = 0) => {
    const { x, y } = await middle(card);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", at: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: at, y, id: 1 }] });
    await touch("touchStart", x);
    for (let i = 1; i <= 8; i++) await touch("touchMove", x + (dx * i) / 8);
    for (let i = 1; i <= 6 && back; i++) await touch("touchMove", x + dx + (back * i) / 6);
    await touch("touchEnd", x);
  };
  const progress = onScreen(page, "swipe-progress");
  await swipe(60, -55); // out and back to the middle: still deciding
  await page.waitForTimeout(400);
  await expect(progress).toHaveText("1 of 10");
  await swipe(-220); // left: not tonight
  await expect(progress).toHaveText("2 of 10");
  await swipe(220); // right: yes
  await expect(progress).toHaveText("3 of 10");
  await expect(host.page.getByTestId("round-people")).toContainText("2/10");

  // The small arrows beside the card. A swipe that ends on one is one swipe.
  const left = onScreen(page, "swipe-arrow-left");
  const right = onScreen(page, "swipe-arrow-right");
  await swipe((await middle(left)).x - (await middle(card)).x);
  await expect(progress).toHaveText("4 of 10");
  await page.waitForTimeout(400);
  await expect(progress).toHaveText("4 of 10");
  // A tap just beside an arrow misses it: it has no extra tap area.
  const rightBox = (await right.boundingBox())!;
  await page.touchscreen.tap(rightBox.x - 4, rightBox.y + rightBox.height / 2);
  await page.waitForTimeout(400);
  await expect(progress).toHaveText("4 of 10");
  // A tap on it, though, likes.
  await right.tap();
  await expect(progress).toHaveText("5 of 10");
  await expect(host.page.getByTestId("round-people")).toContainText("4/10");
  await context.close();
  await host.context.close();
});

/** What `read` gives once it's there and has stayed the same for 300 ms (a fling has stopped; the top bars take 220 ms to slide away or back). */
async function settled<T>(read: () => Promise<T | null>): Promise<T> {
  let last = "";
  await expect
    .poll(
      async () => {
        const value = await read();
        const now = JSON.stringify(value);
        const still = value !== null && now === last;
        last = now;
        return still;
      },
      { intervals: [300] },
    )
    .toBe(true);
  return JSON.parse(last) as T;
}

/** Where a locator is once it's there and has stopped moving. */
const settledBox = (locator: Locator) => settled(() => locator.boundingBox());

type Point = { x: number; y: number };

/** What a finger put down at `at` lands on: Discover's swipe card, a button, the lens row, the page (the cards' scroll view). */
function underFinger(page: Page, at: Point) {
  return page.evaluate(({ x, y }) => {
    const target = document.elementFromPoint(x, y);
    return {
      onCard: !!target?.closest('[data-testid="explore-card"]'),
      onButton: !!target?.closest('[role="button"]'),
      inLenses: !!target?.closest('[data-testid="lens-row"]'),
      inPage: !!target?.closest('[data-testid="discover-cards"]'),
    };
  }, at);
}

/** A finger (touch through Chromium's DevTools protocol) put down at `from`, moved `distance` px straight up, and lifted. */
async function dragUp(cdp: CDPSession, from: Point, distance: number) {
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x: from.x, y, id: 1 }] });
  await touch("touchStart", from.y);
  for (let i = 1; i <= 8; i++) await touch("touchMove", from.y - (distance * i) / 8);
  await touch("touchEnd");
}

/** How far Discover's cards are scrolled. */
const cardsScrolled = (page: Page) => onScreen(page, "discover-cards").evaluate((el) => el.scrollTop);

/**
 * Where you land, at the top of the page, a finger dragged up from the lens row (on a lens, off the
 * card) scrolls the page, and picks no lens. On a short phone the card fills the rest of the screen,
 * and a touch on the card never scrolls (the card keeps it for swiping): the lenses are then the
 * place to scroll from.
 */
async function expectDragUpFromTheLensesScrolls(page: Page, cdp: CDPSession) {
  expect(await cardsScrolled(page), "the page is at its top").toBe(0);
  const lens = await settledBox(onScreen(page, "lenses").locator('[data-testid^="lens-"]').first());
  const from = { x: lens.x + lens.width / 2, y: lens.y + lens.height / 2 };
  expect(await underFinger(page, from), "the finger must go down on the lens row, off the card").toMatchObject({ onCard: false, inLenses: true, inPage: true });
  const url = page.url();
  // Up toward the top of the screen, not past it.
  await dragUp(cdp, from, Math.min(150, from.y - 4));
  await expect.poll(() => cardsScrolled(page)).toBeGreaterThan(50);
  // A drag isn't a tap.
  await page.waitForTimeout(300);
  expect(page.url(), "no lens is picked").toBe(url);
}

/** Discover's cards back at the top (scrolled there by the browser) once a fling has stopped, with the top bars back. */
async function backToTheTop(page: Page) {
  await settled(() => cardsScrolled(page));
  await onScreen(page, "discover-cards").evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect.poll(() => cardsScrolled(page)).toBe(0);
  await settledBox(onScreen(page, "explore-pass"));
}

/**
 * From the top of the page, a finger dragged 200 px up from just under Discover's swipe buttons,
 * off the card, scrolls the page. Where the screen is short that spot starts below the fold, so the
 * browser first scrolls the page to it (not a touch), to the line under the buttons.
 */
async function expectDragUpFromBelowTheButtonsScrolls(page: Page, cdp: CDPSession) {
  // (The front page is short: a drag before this one may have taken it near its end.)
  await backToTheTop(page);
  await visible(page.getByTestId(/^explore-(signed-out|note)$/)).scrollIntoViewIfNeeded();
  const buttons = await settledBox(onScreen(page, "explore-pass"));
  const from = { x: page.viewportSize()!.width / 2, y: buttons.y + buttons.height + 6 };
  expect(await underFinger(page, from), "the finger must go down on the page under the buttons, off the card").toMatchObject({
    onCard: false,
    onButton: false,
    inPage: true,
  });
  const before = await cardsScrolled(page);
  await dragUp(cdp, from, 200);
  await expect.poll(() => cardsScrolled(page)).toBeGreaterThan(before + 50);
}

test("on a phone the card keeps the finger: a curved swipe swipes, a drag up the card doesn't scroll, and drags up from the lenses or from below the buttons scroll the page", async ({ browser }) => {
  test.skip(browser.browserType().name() !== "chromium", "touch input goes through Chromium's DevTools protocol");
  const { context, page } = await newPhonePage(browser, "Pixel 7");
  const errors = trackErrors(page);
  await page.goto("/");
  const card = onScreen(page, "explore-card");
  const title = card.getByTestId("explore-card-title");
  await expect(title).toBeVisible();
  const cdp = await context.newCDPSession(page);
  /** A finger put down on the first point, moved through the others, and lifted. */
  const finger = async (points: Point[]) => {
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: Point) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ ...at, id: 1 }] : [] });
    await touch("touchStart", points[0]);
    for (const at of points.slice(1)) await touch("touchMove", at);
    await touch("touchEnd");
  };
  const top = async () => (await card.boundingBox())!.y;
  const middle = async (locator: Locator) => {
    const box = (await locator.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  /** Straight up from `from`, 200 px. */
  const up = (from: Point) => Array.from({ length: 9 }, (_, i) => ({ x: from.x, y: from.y - i * 25 }));
  const startY = await top();

  // A thumb's swipe to the left curves: it moves up before it moves sideways. It's still a swipe.
  const first = await title.innerText();
  const { x, y } = await middle(card);
  const curve = [0, 14, 26, 36, 44, 50, 54].map((rise, i) => ({ x: x - [0, 2, 10, 40, 90, 150, 210].at(i)!, y: y - rise }));
  await finger(curve);
  await expect(title.filter({ hasText: new RegExp(`^${escapeRegExp(first)}$`) })).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(Math.abs((await top()) - startY)).toBeLessThan(2);

  // Straight up the card: the page doesn't scroll, and the card stays.
  const second = await title.innerText();
  await finger(up(await middle(card)));
  await page.waitForTimeout(600);
  expect(Math.abs((await top()) - startY)).toBeLessThan(2);
  await expect(title).toHaveText(second);

  // Off the card (which runs the screen's width: there is no beside it), the page scrolls as usual:
  // from the lenses above it, where you land, and from below the buttons.
  await expectDragUpFromTheLensesScrolls(page, cdp);
  await expectDragUpFromBelowTheButtonsScrolls(page, cdp);
  expect(errors).toEqual([]);
  await context.close();
});

/** The opacity of a computed CSS colour: "rgb(…)" is opaque, "rgba(…, a)" is `a`. */
function alpha(color: string) {
  const parts = /^rgba?\(([^)]*)\)$/.exec(color)?.[1].split(/[\s,/]+/).filter(Boolean);
  if (!parts || parts.length < 3) throw new Error(`Not a colour: ${color}`);
  return parts.length > 3 ? Number(parts[3]) : 1;
}

test("on a phone the poster runs edge to edge, the lenses sit right above it, and the title bar floats over the page, see-through", async ({ browser }) => {
  const { context, page } = await newPhonePage(browser, "Pixel 7");
  const errors = trackErrors(page);
  await page.goto("/");
  const card = onScreen(page, "explore-card");
  await expect(card.getByTestId("explore-card-title")).toBeVisible();
  const lenses = onScreen(page, "lens-row");
  await expect(lenses).toBeVisible();
  const banner = visible(page.getByRole("banner"));
  const width = page.viewportSize()!.width;

  // At the top of the page, once the lenses and the deck have measured their room. (Soft: a layout
  // that's off says everything that's off.)
  const cardBox = await settledBox(card);
  const lensBox = (await lenses.boundingBox())!;
  const bannerBox = (await banner.boundingBox())!;
  const searchBox = (await onScreen(page, "open-search").boundingBox())!;
  // The card runs the screen's width, side to side, with no arrows beside it.
  expect.soft(cardBox.x, "the card's left edge").toBeCloseTo(0, 0);
  expect.soft(cardBox.x + cardBox.width, "the card's right edge").toBeCloseTo(width, 0);
  await expect.soft(page.getByTestId("explore-arrow-left")).toHaveCount(0);
  await expect.soft(page.getByTestId("explore-arrow-right")).toHaveCount(0);
  // The lenses sit right above it.
  const gap = cardBox.y - (lensBox.y + lensBox.height);
  expect.soft(gap, "from the lenses to the card").toBeGreaterThanOrEqual(0);
  expect.soft(gap, "from the lenses to the card").toBeLessThanOrEqual(16);
  // The title bar floats over the page, on the theme's background let through, blurred...
  const bar = await banner.evaluate((el) => {
    const style = getComputedStyle(el);
    return { position: style.position, background: style.backgroundColor, backdrop: style.backdropFilter };
  });
  expect.soft(["absolute", "fixed"], "the title bar's position").toContain(bar.position);
  expect.soft(alpha(bar.background), "the title bar's opacity").toBeLessThan(1);
  expect.soft(alpha(bar.background), "the title bar's opacity").toBeGreaterThanOrEqual(0.7);
  expect.soft(bar.backdrop, "behind the title bar").toContain("blur");
  // ...and nothing starts under it.
  expect.soft(lensBox.y, "the lenses' top").toBeGreaterThanOrEqual(bannerBox.y + bannerBox.height - 1);
  // The search field sits under the deck's buttons, not under the title bar.
  const passBox = (await onScreen(page, "explore-pass").boundingBox())!;
  expect.soft(searchBox.y, "the search field's top").toBeGreaterThanOrEqual(passBox.y + passBox.height);

  // It still slides away while the page scrolls down, and comes back on the way up.
  const header = visible(page.getByTestId("theme-toggle"));
  await expect(header).toBeInViewport();
  await page.mouse.move(width / 2, (await lenses.boundingBox())!.y + 10);
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, 60);
    await page.waitForTimeout(100);
  }
  await expect(header).not.toBeInViewport();
  await page.mouse.wheel(0, -100);
  await expect(header).toBeInViewport();
  expect(errors).toEqual([]);
  await context.close();
});

test("on a Pixel 7 the like and pass buttons are fully on screen at rest, above the tab bar", async ({ browser }) => {
  const { context, page } = await newPhonePage(browser, "Pixel 7");
  const errors = trackErrors(page);
  await page.goto("/");
  await expect(onScreen(page, "explore-card").getByTestId("explore-card-title")).toBeVisible();
  const tabs = await settledBox(onScreen(page, "tab-discover"));
  for (const id of ["explore-pass", "explore-like"]) {
    const box = await settledBox(onScreen(page, id));
    expect.soft(box.y, `${id}'s top`).toBeGreaterThanOrEqual(0);
    expect.soft(box.y + box.height, `${id}'s bottom, above the tab bar at ${tabs.y}`).toBeLessThanOrEqual(tabs.y);
  }
  expect(errors).toEqual([]);
  await context.close();
});

test("on a phone, scrolled down to the search under the cards (the top bars slid away), Search movies opens the grid with its search field and the title bar in view", async ({ browser }) => {
  const { context, page } = await newPhonePage(browser, "Pixel 7");
  const errors = trackErrors(page);
  await page.goto("/");
  await expect(onScreen(page, "explore-card").getByTestId("explore-card-title")).toBeVisible();
  const header = visible(page.getByTestId("theme-toggle"));
  const search = onScreen(page, "open-search");
  const tabs = await settledBox(onScreen(page, "tab-discover"));
  // At rest the search sits under the deck, at the foot of the screen: down the page until it's clear of the tab bar,
  // which slides the title bar away.
  await page.mouse.move(page.viewportSize()!.width / 2, (await onScreen(page, "lens-row").boundingBox())!.y + 10);
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, 60);
    await page.waitForTimeout(100);
  }
  await expect(header).not.toBeInViewport();
  const box = await settledBox(search);
  expect(box.y + box.height, `the search's bottom, above the tab bar at ${tabs.y}`).toBeLessThanOrEqual(tabs.y);

  // Using it: the grid, with its search field at the top, focused, and the title bar back over it.
  await search.tap();
  await expect(visible(page.getByTestId("movie-grid"))).toBeVisible();
  const field = visible(page.getByTestId("search-input"));
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport({ ratio: 1 });
  await expect(header).toBeInViewport({ ratio: 1 });
  expect(errors).toEqual([]);
  await context.close();
});

test("on a short phone (an iPhone SE) the card keeps the screen's width and at least 1.25 times that height, and the page still scrolls by touch: from the lenses where you land, and from below the buttons", async ({ browser }) => {
  test.skip(browser.browserType().name() !== "chromium", "touch input goes through Chromium's DevTools protocol");
  const { context, page } = await newPhonePage(browser, "iPhone SE (3rd gen)");
  const errors = trackErrors(page);
  await page.goto("/");
  expect(page.viewportSize()).toEqual({ width: 375, height: 667 });
  const card = onScreen(page, "explore-card");
  await expect(card.getByTestId("explore-card-title")).toBeVisible();
  const box = await settledBox(card);
  expect.soft(box.width, "the card's width").toBeCloseTo(375, 0);
  expect.soft(box.height, "the card's height").toBeGreaterThanOrEqual(box.width * 1.25);
  // Where you land the card fills the screen under the lenses, and keeps its touches for swiping.
  const cdp = await context.newCDPSession(page);
  await expectDragUpFromTheLensesScrolls(page, cdp);
  await expectDragUpFromBelowTheButtonsScrolls(page, cdp);
  expect(errors).toEqual([]);
  await context.close();
});

test("a round between a computer in Japanese and a phone in Arabic, in other time zones, with names in their own scripts", async ({ browser }) => {
  test.setTimeout(150_000);
  const hostContext = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  const host = patchPage(await hostContext.newPage());
  const hostErrors = trackErrors(host);
  const code = await startRound(host, "さくら");

  const guestContext = await browser.newContext({ ...phoneOptions(browser, "Pixel 7"), locale: "ar-EG", timezoneId: "America/Los_Angeles" });
  const guest = patchPage(await guestContext.newPage());
  const guestErrors = trackErrors(guest);
  // The code typed on a Japanese keyboard: full-width letters and digits.
  const fullWidth = Array.from(code, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0xfee0)).join("");
  await guest.goto("/");
  await guest.getByTestId("swipe-hero-join").click();
  await guest.getByTestId("swipe-hero-code").fill(fullWidth);
  await guest.getByTestId("swipe-hero-go").click();
  await expect(guest).toHaveURL(new RegExp(`/swipe/${code}$`));
  await expect(guest.getByTestId("round-join-title")).toHaveText("さくら wants to pick a film with you");
  await guest.getByTestId("round-join-name").fill("😀 محمد");
  await guest.getByTestId("round-join-button").click();
  await expect(onScreen(guest, "swipe-card")).toBeVisible();

  // Avatars show whole first letters, emoji included.
  await expect(onScreen(host, "round-person-😀 محمد")).toContainText("😀");
  await expect(onScreen(guest, "round-person-me")).toContainText("😀");
  await expect(onScreen(guest, "round-person-さくら")).toContainText("さ");
  expect(await onScreen(guest, "round-people").textContent()).not.toContain("\uFFFD");

  await swipeAll(host, [1, 2]);
  await swipeAll(guest, [2, 3]);
  await expect(onScreen(host, "round-results-heading")).toHaveText("1 film you both want to watch");
  await expect(onScreen(guest, "round-results-heading")).toHaveText("1 film you both want to watch");
  expect(hostErrors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await hostContext.close();
  await guestContext.close();
});

test("on a phone a tap on the card opens the film, but not one right after a swipe", async ({ browser }) => {
  test.skip(browser.browserType().name() !== "chromium", "touch input goes through Chromium's DevTools protocol");
  const { context, page } = await newPhonePage(browser, "Pixel 7");
  const errors = trackErrors(page);
  await page.goto("/");
  const card = onScreen(page, "explore-card");
  const title = card.getByTestId("explore-card-title");
  await expect(title).toBeVisible();
  const cdp = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: Point) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ ...at, id: 1 }] : [] });
  const middle = async () => {
    const box = (await card.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };

  // A left swipe, then a tap just after it lifts: the card is still flying off, so the tap is nothing.
  // The tap aims at the screen's left edge, which the flying card covers the longest (it leaves to the
  // left), and the test checks that the touch really began on that card, so it can't pass by missing it.
  const first = await title.innerText();
  const { x, y } = await middle();
  await touch("touchStart", { x, y });
  for (const dx of [20, 60, 120, 200]) await touch("touchMove", { x: x - dx, y });
  await touch("touchEnd");
  const edge = { x: 3, y };
  await touch("touchStart", edge);
  const under = await page.evaluate(({ x: px, y: py }) => {
    const card = document.elementFromPoint(px, py)?.closest('[data-testid="explore-card"]');
    return card?.querySelector('[data-testid="explore-card-title"]')?.textContent ?? null;
  }, edge);
  expect(under, "the touch must begin on the card that is flying off").toBe(first);
  await touch("touchEnd");
  await expect(title.filter({ hasText: new RegExp(`^${escapeRegExp(first)}$`) })).toHaveCount(0);
  await page.waitForTimeout(600);
  await expect(page).toHaveURL(/\/$/);

  // A plain tap opens the film.
  const second = await title.innerText();
  const at = await middle();
  await touch("touchStart", at);
  await touch("touchEnd");
  await expect(page).toHaveURL(/\/movie\/\d+$/);
  await expect(onScreen(page, "movie-title")).toHaveText(second);
  expect(errors).toEqual([]);
  await context.close();
});

test("on a phone a tap that stops the page scrolling doesn't open the film, and once the page has stopped a tap does", async ({ browser }) => {
  test.skip(browser.browserType().name() !== "chromium", "touch input goes through Chromium's DevTools protocol");
  const { context, page } = await newPhonePage(browser, "Pixel 7");
  const errors = trackErrors(page);
  await page.goto("/");
  const card = onScreen(page, "explore-card");
  const title = card.getByTestId("explore-card-title");
  await expect(title).toBeVisible();
  const cdp = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: Point) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ ...at, id: 1 }] : [] });
  /** The middle of the card's part on screen (and above 600 px, well clear of the tab bar), checked to be on the card. */
  const onTheCard = async () => {
    const box = (await card.boundingBox())!;
    const top = Math.max(box.y, 0);
    const at = { x: box.x + box.width / 2, y: (top + Math.min(box.y + box.height, 600)) / 2 };
    expect(await underFinger(page, at), "the finger comes down on the card").toMatchObject({ onCard: true });
    return at;
  };
  const first = await title.innerText();

  // A quick flick up from the lenses: the page goes on moving after the finger lifts.
  const lens = await settledBox(onScreen(page, "lenses").locator('[data-testid^="lens-"]').first());
  const from = { x: lens.x + lens.width / 2, y: lens.y + lens.height / 2 };
  expect(await underFinger(page, from), "the flick starts on the lens row, off the card").toMatchObject({ onCard: false, inLenses: true });
  await touch("touchStart", from);
  for (let i = 1; i <= 4; i++) await touch("touchMove", { x: from.x, y: from.y - 25 * i });
  await touch("touchEnd");
  // While it's still moving, a finger on the card stops it: that's stopping the page, not a tap on the film.
  const moving = await cardsScrolled(page);
  await page.waitForTimeout(25);
  expect(await cardsScrolled(page), "the page is still moving when the finger comes down").not.toBe(moving);
  const stop = await onTheCard();
  await touch("touchStart", stop);
  await page.waitForTimeout(60);
  await touch("touchEnd");
  await page.waitForTimeout(600);
  await expect(page).toHaveURL(/\/$/);
  await expect(title).toHaveText(first);

  // Once the page has stopped, a plain tap opens the film.
  await settled(() => cardsScrolled(page));
  const tap = await onTheCard();
  await touch("touchStart", tap);
  await touch("touchEnd");
  await expect(page).toHaveURL(/\/movie\/\d+$/);
  await expect(onScreen(page, "movie-title")).toHaveText(first);
  expect(errors).toEqual([]);
  await context.close();
});

test("in a round a tap that wobbles a few pixels springs the card back to the middle (a round's card opens nothing)", async ({ browser }) => {
  const { context, page } = await newPage(browser);
  const errors = trackErrors(page);
  await startRound(page, "Ana");
  const card = onScreen(page, "swipe-card");
  const box = (await card.boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 6, at.y + 4, { steps: 3 });
  await page.mouse.up();
  // Under 10 px and quick: a tap, which does nothing here, and the card is let go back to the middle.
  await expect
    .poll(async () => {
      const now = (await card.boundingBox())!;
      return Math.max(Math.abs(now.x - box.x), Math.abs(now.y - box.y));
    })
    .toBeLessThan(0.5);
  await expect(page).toHaveURL(/\/swipe\/[A-Z0-9]{6}/);
  expect(errors).toEqual([]);
  await context.close();
});
