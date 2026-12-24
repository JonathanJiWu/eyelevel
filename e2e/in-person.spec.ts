/**
 * Friends → Add friends, in person: My QR code opens your profile on a
 * friend's phone, and People nearby shows two people looking near each other
 * to each other (not to someone a few kilometres away), to add each other.
 */
import type { Browser, Page } from "@playwright/test";
import { expect, expectOneCentreLine, patchPage, register, test, toast, trackErrors, uniqueUser, visible, type TestUser } from "./helpers";
import { readQrCode } from "./swipe-helpers";

/** Someone signed up, in their own browser, standing at `where` (location allowed) or with location refused. */
async function person(browser: Browser, prefix: string, where: { latitude: number; longitude: number } | null) {
  const context = await browser.newContext(where ? { geolocation: where, permissions: ["geolocation"] } : {});
  const page = patchPage(await context.newPage());
  const user = uniqueUser(prefix);
  await register(page, user);
  return { context, page, user };
}

async function openInPerson(page: Page) {
  await page.goto("/friends?view=people");
  await expect(visible(page.getByTestId("in-person"))).toBeVisible();
}

const nearbyRow = (page: Page, user: TestUser) => visible(page.getByTestId("nearby-people")).getByTestId(`user-row-${user.username}`);

test("your QR code opens your profile on a friend's phone, to add you", async ({ browser }) => {
  test.setTimeout(120_000);
  const ana = await person(browser, "qrana", null);
  const errors = trackErrors(ana.page);
  await openInPerson(ana.page);
  await visible(ana.page.getByTestId("my-code")).click();
  const panel = visible(ana.page.getByTestId("my-code-panel"));
  await expect(panel.getByTestId("my-code-username")).toHaveText(`@${ana.user.username}`);
  const link = await panel.getByTestId("my-code-link").innerText();
  expect(link).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/invite\/[A-Za-z0-9]+$/);
  // What a phone's camera reads from the code is the same link.
  expect(await readQrCode(browser, await panel.getByTestId("my-qr").screenshot())).toBe(link);

  const ben = await person(browser, "qrben", null);
  await ben.page.goto(new URL(link).pathname);
  await expect(ben.page).toHaveURL(/\/user\/[A-Za-z0-9]+$/);
  await visible(ben.page.getByRole("button", { name: "Add friend" })).click();
  await expect(toast(ben.page)).toContainText(`Friend request sent to ${ana.user.displayName}`);
  expect(errors).toEqual([]);
  await Promise.all([ana.context.close(), ben.context.close()]);
});

test("People nearby: two people looking near each other see each other and add each other; someone a few kilometres away doesn't see them", async ({ browser }) => {
  test.setTimeout(180_000);
  // Across a street from each other in Boston; and in Cambridge, 3 km away.
  const ana = await person(browser, "nearana", { latitude: 42.33985, longitude: -71.08925 });
  const ben = await person(browser, "nearben", { latitude: 42.33992, longitude: -71.0889 });
  const cara = await person(browser, "nearcara", { latitude: 42.3736, longitude: -71.1097 });
  const errors = trackErrors(ana.page);

  for (const { page } of [ana, ben, cara]) {
    await openInPerson(page);
    await visible(page.getByTestId("nearby-open")).click();
    await expect(visible(page.getByTestId("nearby"))).toContainText("never exactly where");
    await visible(page.getByTestId("nearby-start")).click();
    await expect(visible(page.getByTestId("nearby-looking"))).toBeVisible();
  }

  await expect(nearbyRow(ana.page, ben.user)).toContainText(ben.user.displayName);
  await expect(nearbyRow(ben.page, ana.user)).toContainText(ana.user.displayName);
  await expect(nearbyRow(ana.page, ben.user)).toContainText("right here");
  await expect(visible(cara.page.getByTestId("nearby-empty"))).toBeVisible();
  await expect(visible(cara.page.getByTestId("nearby-people"))).toHaveCount(0);

  // Ana adds Ben; Ben accepts, right there.
  await nearbyRow(ana.page, ben.user).getByRole("button", { name: "Add friend" }).click();
  await expect(toast(ana.page)).toContainText(`Friend request sent to ${ben.user.displayName}`);
  await nearbyRow(ben.page, ana.user).getByRole("button", { name: "Accept" }).click();
  await expect(toast(ben.page)).toContainText(`You and ${ana.user.displayName} are now friends`);

  // When Ana stops looking, Ben stops seeing her.
  await visible(ana.page.getByTestId("nearby-stop")).click();
  await expect(visible(ana.page.getByTestId("nearby-start"))).toBeVisible();
  await expect(nearbyRow(ben.page, ana.user)).toHaveCount(0);
  await expect(visible(ben.page.getByTestId("nearby-empty"))).toBeVisible();
  expect(errors).toEqual([]);
  await Promise.all([ana.context.close(), ben.context.close(), cara.context.close()]);
});

test("People nearby with location refused says how to allow it", async ({ browser }) => {
  test.setTimeout(120_000);
  const dan = await person(browser, "neardan", null);
  await openInPerson(dan.page);
  await visible(dan.page.getByTestId("nearby-open")).click();
  // It opens in the Add friends card, not as a box of its own inside it.
  const panel = visible(dan.page.getByTestId("nearby"));
  expect(await panel.evaluate((el) => [getComputedStyle(el).borderTopWidth, getComputedStyle(el).backgroundColor])).toEqual(["0px", "rgba(0, 0, 0, 0)"]);
  await expect(visible(dan.page.getByTestId("find-friends")).getByTestId("nearby")).toBeVisible();
  // Look for people nearby (Main, 48) and Close (Quiet, 44) sit on one centre line.
  await expectOneCentreLine(visible(dan.page.getByTestId("nearby-start")), panel.getByRole("button", { name: "Close", exact: true }));
  await visible(dan.page.getByTestId("nearby-start")).click();
  await expect(visible(dan.page.getByTestId("nearby-error"))).toContainText("People nearby needs your location");
  await expect(visible(dan.page.getByTestId("nearby-retry"))).toBeVisible();
  await dan.context.close();
});
