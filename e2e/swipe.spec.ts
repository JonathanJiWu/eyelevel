/**
 * Swipe together: a round of ten films that everyone swipes on their own
 * phone, by link, QR code or code, with matches for the films everyone liked.
 * Two or three browsers at once, against the emulators (guests use the Auth
 * emulator's anonymous sign-in).
 */
import { devices, type Browser, type Locator, type Page } from "@playwright/test";
import { expect, FIRESTORE_EMULATOR, newPage, newUserPage, patchPage, PROJECT, test, trackErrors, visible } from "./helpers";

/** The round on screen (rounds you moved on from stay mounted, hidden, behind it). */
const onScreen = (page: Page, testId: string) => visible(page.getByTestId(testId));

/** A phone-sized browser, as someone joining from a link or a QR code would use. */
async function newPhonePage(browser: Browser) {
  const context = await browser.newContext({ ...devices["iPhone 13"] });
  return { context, page: patchPage(await context.newPage()) };
}

/** Starts a round from Discover as a guest called `name`; returns its code. */
async function startRound(page: Page, name: string) {
  await page.goto("/");
  await page.getByTestId("swipe-hero-start").click();
  await expect(page).toHaveURL(/\/swipe$/);
  await page.getByTestId("swipe-name").fill(name);
  await page.getByTestId("swipe-start-round").click();
  await expect(page.getByTestId("swipe-card")).toBeVisible();
  const code = new URL(page.url()).pathname.split("/").pop()!;
  expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
  return code;
}

/** Opens a round's link and joins as a guest called `name`. */
async function joinAsGuest(page: Page, code: string, name: string) {
  await page.goto(`/swipe/${code}`);
  await page.getByTestId("round-join-name").fill(name);
  await page.getByTestId("round-join-button").click();
  await expect(page.getByTestId("swipe-card")).toBeVisible();
}

/**
 * Swipes the rest of the round (from card `from`) with the buttons: likes the
 * cards at the positions (1 to 10) in `likes`, passes the others. Returns the
 * titles in the order shown.
 */
async function swipeAll(page: Page, likes: number[], from = 1) {
  const titles: string[] = [];
  const progress = onScreen(page, "swipe-progress");
  for (let i = from; i <= 10; i++) {
    await expect(progress).toHaveText(`${i} of 10`);
    titles.push(await onScreen(page, "swipe-card").getByTestId("swipe-card-title").innerText());
    await onScreen(page, likes.includes(i) ? "swipe-like" : "swipe-pass").click();
  }
  await expect(onScreen(page, "round-results")).toBeVisible();
  return titles;
}

/** Drags the top card sideways by `dx` (then by `back`, if given) and lets go. */
async function drag(page: Page, card: Locator, dx: number, back = 0) {
  const box = (await card.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + 4, { steps: 8 });
  if (back) await page.mouse.move(x + dx + back, y + 4, { steps: 6 });
  await page.mouse.up();
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test("two people, one round: the same ten films on their own phones, and the films both liked are matches", async ({ browser }) => {
  test.setTimeout(180_000);
  const ana = await newPage(browser);
  const anaErrors = trackErrors(ana.page);
  const code = await startRound(ana.page, "Ana");
  // Getting everyone in: the QR code, the code to read out, the link.
  const share = ana.page.getByTestId("share-round");
  await expect(share.getByTestId("round-qr")).toBeVisible();
  await expect(share.getByTestId("round-code")).toHaveText(`${code.slice(0, 3)} ${code.slice(3)}`);
  await expect(share.getByTestId("copy-round-link")).toBeVisible();

  const ben = await newPhonePage(browser);
  const benErrors = trackErrors(ben.page);
  await ben.page.goto(`/swipe/${code}`);
  await expect(ben.page.getByTestId("round-join-title")).toHaveText("Ana wants to pick a film with you");
  await ben.page.getByTestId("round-join-name").fill("Ben");
  await ben.page.getByTestId("round-join-button").click();
  await expect(ben.page.getByTestId("swipe-card")).toBeVisible();
  await expect(ana.page.getByTestId("round-people")).toContainText("Ben");

  const anaTitles = await swipeAll(ana.page, [1, 2, 3]);
  // Ana's done and Ben isn't: what Ana liked could still match.
  await expect(ana.page.getByTestId("round-results-heading")).toHaveText("No match yet");
  await expect(ana.page.getByTestId("round-results-status")).toHaveText("Still swiping: Ben (0/10)");
  await expect(ana.page.getByTestId("round-possible")).toContainText(anaTitles[0]);

  const benTitles = await swipeAll(ben.page, [2, 3, 4]);
  expect(benTitles).toEqual(anaTitles);
  for (const page of [ana.page, ben.page]) {
    await expect(page.getByTestId("round-results-heading")).toHaveText("2 films you both want to watch");
    const matches = page.getByTestId("round-matches");
    await expect(matches.locator('[data-testid^="round-film-"]')).toHaveCount(2);
    await expect(matches).toContainText(anaTitles[1]);
    await expect(matches).toContainText(anaTitles[2]);
  }
  await expect(ana.page.getByTestId("round-results-status")).toHaveText("Everyone's done.");
  // Can't decide: it picks one of the two.
  await ana.page.getByTestId("round-pick").click();
  await expect(ana.page.getByTestId("round-picked")).toContainText(new RegExp(`${escapeRegExp(anaTitles[1])}|${escapeRegExp(anaTitles[2])}`));

  expect(anaErrors).toEqual([]);
  expect(benErrors).toEqual([]);
  await ana.context.close();
  await ben.context.close();
});

test("joining with the code from Discover, then swiping with a drag and the arrow keys", async ({ browser }) => {
  test.setTimeout(120_000);
  const host = await newPage(browser);
  const code = await startRound(host.page, "Ana");

  const { context, page } = await newPage(browser);
  const errors = trackErrors(page);
  await page.goto("/");
  await page.getByTestId("swipe-hero-join").click();
  // Letters that look like others never appear in codes, so say so before going anywhere.
  await page.getByTestId("swipe-hero-code").fill("K0P 4QX");
  await page.getByTestId("swipe-hero-go").click();
  await expect(page.getByTestId("swipe-hero-hint")).toHaveText("Codes have no 0, O, 1, I or L.");
  // Typed as it was read out: lower case, with a space.
  await page.getByTestId("swipe-hero-code").fill(`${code.slice(0, 3)} ${code.slice(3)}`.toLowerCase());
  await page.getByTestId("swipe-hero-go").click();
  await expect(page).toHaveURL(new RegExp(`/swipe/${code}$`));
  await page.getByTestId("round-join-name").fill("Cy");
  await page.getByTestId("round-join-button").click();

  const card = page.getByTestId("swipe-card");
  const progress = page.getByTestId("swipe-progress");
  await expect(progress).toHaveText("1 of 10");
  // Dragged out and back to the middle: still deciding.
  await drag(page, card, 60, -50);
  await page.waitForTimeout(400);
  await expect(progress).toHaveText("1 of 10");
  // Dragged well to the right: yes.
  await drag(page, card, 220);
  await expect(progress).toHaveText("2 of 10");
  // The arrow keys: ← passes, → likes.
  await page.keyboard.press("ArrowLeft");
  await expect(progress).toHaveText("3 of 10");
  await page.keyboard.press("ArrowRight");
  await expect(progress).toHaveText("4 of 10");
  // Everyone sees how far along everyone is.
  await expect(host.page.getByTestId("round-people")).toContainText("3/10");

  expect(errors).toEqual([]);
  await context.close();
  await host.context.close();
});

test("members join as themselves, and can save a match to their watchlist", async ({ browser }) => {
  test.setTimeout(150_000);
  const host = await newPage(browser);
  const code = await startRound(host.page, "Ana");
  const dan = await newUserPage(browser, "dan");
  await dan.page.goto(`/swipe/${code}`);
  // No name to give: in as soon as they open it.
  await expect(dan.page.getByTestId("swipe-card")).toBeVisible();
  await expect(host.page.getByTestId("round-people")).toContainText(dan.user.displayName);

  await swipeAll(dan.page, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  await swipeAll(host.page, [1]);
  await expect(dan.page.getByTestId("round-results-heading")).toHaveText("1 film you both want to watch");
  const tile = dan.page.getByTestId("round-matches").locator('[data-testid^="round-film-"]');
  const id = (await tile.getAttribute("data-testid"))!.replace("round-film-", "");
  // Guests have no lists to save to; members do.
  await expect(host.page.getByTestId(`round-save-${id}`)).toHaveCount(0);
  await dan.page.getByTestId(`round-save-${id}`).click();
  await expect(dan.page.getByTestId(`round-save-${id}`)).toContainText("Saved");
  await expect(dan.page.getByTestId(`round-save-${id}`)).toHaveAttribute("aria-label", /is in your lists$/);

  await dan.context.close();
  await host.context.close();
});

test("ten more: the next ten films, none from before, and everyone follows", async ({ browser }) => {
  test.setTimeout(180_000);
  const ana = await newPage(browser);
  const code = await startRound(ana.page, "Ana");
  const ben = await newPage(browser);
  await joinAsGuest(ben.page, code, "Ben");
  const before = await swipeAll(ana.page, []);
  await swipeAll(ben.page, []);
  await expect(ana.page.getByTestId("round-results-heading")).toHaveText("No film everyone liked this time");

  await ana.page.getByTestId("round-ten-more").click();
  await expect(onScreen(ana.page, "round-screen")).toContainText("Round 2");
  const next = new URL(ana.page.url()).pathname.split("/").pop()!;
  expect(next).not.toBe(code);
  // Ana's already in it (no name to give again)...
  await expect(onScreen(ana.page, "swipe-card")).toBeVisible();
  // ...and Ben, still on the first round, is told and follows.
  await ben.page.getByTestId("round-next-link").click();
  await expect(ben.page).toHaveURL(new RegExp(`/swipe/${next}`));
  await expect(onScreen(ben.page, "swipe-card")).toBeVisible();
  await expect(onScreen(ana.page, "round-people")).toContainText("Ben");
  // The arrow keys go to this round (the one left behind stays mounted, hidden).
  const first = await onScreen(ana.page, "swipe-card").getByTestId("swipe-card-title").innerText();
  await ana.page.keyboard.press("ArrowLeft");
  await expect(onScreen(ana.page, "swipe-progress")).toHaveText("2 of 10");
  await expect(onScreen(ana.page, "round-people")).toContainText("1/10");

  const after = [first, ...(await swipeAll(ana.page, [], 2))];
  expect(after).toHaveLength(10);
  expect(after.filter((title) => before.includes(title))).toEqual([]);

  await ana.context.close();
  await ben.context.close();
});

test("a code with no round leads to starting one, and a round from yesterday says it's over", async ({ browser }) => {
  const { context, page } = await newPage(browser);
  await page.goto("/swipe/ZZZZZZ");
  await expect(page.getByTestId("round-missing")).toBeVisible();
  await page.getByTestId("round-missing").getByRole("button", { name: "Start a round" }).click();
  await expect(page).toHaveURL(/\/swipe$/);
  await expect(page.getByTestId("swipe-start")).toBeVisible();

  const code = await startRound(page, "Ana");
  // A day on (rounds end after a day; then they're deleted).
  const doc = `${FIRESTORE_EMULATOR}/v1/projects/${PROJECT}/databases/(default)/documents/swipes/${code}?updateMask.fieldPaths=expiresAt`;
  const response = await fetch(doc, {
    method: "PATCH",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { expiresAt: { timestampValue: new Date(Date.now() - 60_000).toISOString() } } }),
  });
  expect(response.ok).toBe(true);
  // With the round open, it ends there and then.
  await expect(page.getByTestId("round-expired")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("round-expired")).toBeVisible();
  await context.close();
});
