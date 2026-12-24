/**
 * expectFits, the "nothing runs past the side" check the screens' tests use
 * (and, through findOverflow, the audit's): what it sees and what it leaves
 * alone. Screens scroll inside react-native-web's vertical ScrollViews, which
 * are overflow-x hidden, under a body that's overflow hidden: what's too wide
 * there is cut off, not scrolled, so the page's own width says nothing about it.
 */
import type { Page } from "@playwright/test";
import { expect, expectFits, test } from "./helpers";

test.use({ viewport: { width: 320, height: 640 } });

/** The privacy page, a screen that fits, scrolling in its ScrollView (privacy-screen). */
async function privacy(page: Page) {
  await page.goto("/privacy");
  const screen = page.getByTestId("privacy-screen");
  await expect(screen).toBeVisible();
  await expectFits(page);
  return screen;
}

const pageOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test("expectFits fails on what a screen's scroller cuts off at its side, though the page is no wider", async ({ page }) => {
  const screen = await privacy(page);
  // 23 px past the right edge of a 320 px window, inside the screen's scroller.
  await screen.evaluate((el) => {
    const probe = document.createElement("div");
    probe.setAttribute("data-testid", "probe");
    probe.style.cssText = "width: 343px; height: 20px; flex-shrink: 0";
    el.appendChild(probe);
  });
  expect(await pageOverflow(page), "the page itself doesn't scroll sideways").toBeLessThanOrEqual(1);
  await expect(expectFits(page)).rejects.toThrow(/#probe/);
});

test("expectFits fails on what's pushed wholly past the right edge of a bar the window's width", async ({ page }) => {
  await privacy(page);
  // A bar as wide as the window that cuts off what's in it, and a button pushed wholly past its edge: none of it straddles the edge.
  await page.evaluate(() => {
    const bar = document.createElement("div");
    bar.style.cssText = "position: fixed; left: 0; top: 0; width: 100%; height: 44px; overflow: hidden; display: flex; z-index: 10";
    bar.innerHTML = '<div style="width: 100%; flex-shrink: 0"></div><button data-testid="probe-pushed" style="width: 60px; flex-shrink: 0">Pushed off</button>';
    document.body.appendChild(bar);
  });
  expect(await pageOverflow(page), "the page itself doesn't scroll sideways").toBeLessThanOrEqual(1);
  await expect(expectFits(page)).rejects.toThrow(/#probe-pushed/);
});

test("expectFits fails on what's pushed past the left edge: a row that packs its buttons to the right, too wide for the window", async ({ page }) => {
  await privacy(page);
  // As a sheet's footer did: end-aligned, no wrap, so the overflow goes off the left, where the page can't scroll.
  await page.evaluate(() => {
    const bar = document.createElement("div");
    bar.style.cssText = "position: fixed; left: 0; bottom: 0; width: 100%; height: 60px; overflow: hidden; display: flex; justify-content: flex-end; z-index: 10";
    bar.innerHTML = '<button data-testid="probe-left" style="width: 120px; flex-shrink: 0">Delete</button><div style="width: 260px; flex-shrink: 0"></div>';
    document.body.appendChild(bar);
  });
  expect(await pageOverflow(page), "the page itself doesn't scroll sideways").toBeLessThanOrEqual(1);
  await expect(expectFits(page)).rejects.toThrow(/#probe-left.*past the left edge/);
});

test("expectFits fails on a scroller wider inside than it shows when nothing in it runs past: a word too long for its line", async ({ page }) => {
  const screen = await privacy(page);
  // Only the scroller check can see this: the word is text, not an element, and the scroller itself fits the window.
  await screen.evaluate((el) => {
    const scroller = document.createElement("div");
    scroller.setAttribute("data-testid", "probe-scroller");
    scroller.style.cssText = "width: 200px; height: 60px; overflow-x: hidden; overflow-y: auto; font-size: 16px";
    scroller.textContent = "Supercalifragilisticexpialidociousandthensomemoreletters";
    el.firstElementChild!.prepend(scroller);
  });
  await expect(expectFits(page)).rejects.toThrow(/#probe-scroller.*wider inside than it shows/);
});

test("expectFits leaves alone what a box of its own cuts off inside the window, and a sideways scroller", async ({ page }) => {
  const screen = await privacy(page);
  await screen.evaluate((el) => {
    const content = el.firstElementChild!;
    // A fan of posters (or text cut with an ellipsis): cut off by its own box, which ends inside the window.
    const fan = document.createElement("div");
    fan.style.cssText = "width: 200px; height: 40px; overflow: hidden";
    fan.innerHTML = '<div style="width: 400px; height: 40px"></div>';
    // A row that scrolls sideways: what's past the edge scrolls into view.
    const row = document.createElement("div");
    row.style.cssText = "width: 100%; overflow-x: auto; display: flex";
    row.innerHTML = '<div style="width: 600px; height: 40px; flex-shrink: 0"></div>';
    content.prepend(fan, row);
  });
  await expectFits(page);
});
