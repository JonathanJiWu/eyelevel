/**
 * Swipe together: a round of ten films that everyone swipes on their own
 * phone, by link, QR code or code, with matches for the films everyone liked.
 * Two or three browsers at once, against the emulators (guests use the Auth
 * emulator's anonymous sign-in).
 */
import type { Page } from "@playwright/test";
import { expect, expectFits, FIRESTORE_EMULATOR, newPage, newUserPage, PROJECT, test, trackErrors, visible } from "./helpers";
import { drag, escapeRegExp, joinAsGuest, newPhonePage, onScreen, readQrCode, startRound, swipeAll } from "./swipe-helpers";

/**
 * What a chat app reads to show a link to `path`: the page's <title>s and its
 * <meta> tags by name or property, from the HTML the server sends (chat apps
 * don't run the app), plus its Content-Security-Policy header.
 */
async function linkPreview(page: Page, path: string) {
  const response = await page.request.get(path);
  expect(response.status(), path).toBe(200);
  const csp = response.headers()["content-security-policy"];
  const tags = await page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const meta: Record<string, string[]> = {};
    for (const tag of Array.from(doc.querySelectorAll("meta[name], meta[property]"))) {
      const key = tag.getAttribute("property") ?? tag.getAttribute("name") ?? "";
      (meta[key] ??= []).push(tag.getAttribute("content") ?? "");
    }
    return { titles: Array.from(doc.querySelectorAll("title"), (title) => title.textContent), meta };
  }, await response.text());
  return { ...tags, csp };
}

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
  // No NFC in a computer's browser.
  await expect(share.getByTestId("nfc-write")).toHaveCount(0);

  // Ben points his phone's camera at the QR code. His phone has never been
  // here: no account, no app, just the browser the link opens in.
  const link = await readQrCode(browser, await share.getByTestId("round-qr").screenshot());
  expect(link).toBe(`${new URL(ana.page.url()).origin}/swipe/${code}`);
  const ben = await newPhonePage(browser);
  const benErrors = trackErrors(ben.page);
  await ben.page.goto(link!);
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
  // The heading is first: nothing sits over it ("It's a match").
  await expect(ana.page.getByTestId("round-results")).not.toContainText("It's a match");
  // Can't decide: it picks one of the two.
  await ana.page.getByTestId("round-pick").click();
  await expect(ana.page.getByTestId("round-picked")).toContainText(new RegExp(`${escapeRegExp(anaTitles[1])}|${escapeRegExp(anaTitles[2])}`));
  // The film's title is its heading, with no eyebrow over it.
  await expect(ana.page.getByTestId("round-picked")).not.toContainText(/tonight.s pick/i);

  expect(anaErrors).toEqual([]);
  expect(benErrors).toEqual([]);
  await ana.context.close();
  await ben.context.close();
});

/** What boxes the element: its own and its ancestors' edges and fills, up to `within`. */
async function boxesAround(page: Page, testID: string, within: string) {
  return page.getByTestId(testID).evaluate((el, stop) => {
    const out: string[] = [];
    for (let node: HTMLElement | null = el as HTMLElement; node && node.getAttribute("data-testid") !== stop; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.borderTopWidth !== "0px" || style.backgroundColor !== "rgba(0, 0, 0, 0)") out.push(`${node.getAttribute("data-testid") ?? node.tagName}: ${style.borderTopWidth} ${style.backgroundColor}`);
    }
    return out;
  }, within);
}

test("Swipe together's setup: title and one line, no eyebrow, five sources and More…, no boxes; Got a code? and Your rounds today are sections", async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page } = await newPage(browser);
  const errors = trackErrors(page);
  await startRound(page, "Ana");
  await page.goto("/swipe");
  const start = page.getByTestId("swipe-start");
  await expect(start.getByRole("heading", { name: "Swipe together", exact: true })).toBeVisible();
  // The title is the only "Swipe together": no eyebrow over it, and no second heading line.
  await expect(start.getByText("Swipe together", { exact: true })).toHaveCount(1);
  await expect(start.getByTestId("swipe-start-line")).toBeVisible();

  // Five sources, then More…; a chosen one past the fifth stays shown.
  const sources = page.getByTestId("swipe-sources").locator('[data-testid^="swipe-source-"]');
  await expect(sources).toHaveCount(5);
  const more = page.getByTestId("swipe-sources-more");
  await expect(more).toHaveText("More…");
  await more.click();
  await expect.poll(() => sources.count()).toBeGreaterThan(6);
  const later = sources.nth(7);
  const label = (await later.innerText()).trim();
  await later.click();
  await expect(later).toHaveAttribute("aria-checked", "true");
  await more.click();
  await expect(sources).toHaveCount(6);
  await expect(page.getByTestId("swipe-sources").getByRole("checkbox", { name: label, checked: true })).toBeVisible();

  // No boxes: the form, Got a code? and Your rounds today are sections.
  for (const id of ["swipe-new", "swipe-got-code", "swipe-recent"]) {
    await expect(page.getByTestId(id)).toBeVisible();
    expect(await boxesAround(page, id, "swipe-start"), `${id} is boxed`).toEqual([]);
  }
  await expect(start.getByRole("heading", { name: "Got a code?" })).toBeVisible();
  await expect(start.getByRole("heading", { name: "Your rounds today" })).toBeVisible();

  await page.setViewportSize({ width: 320, height: 700 });
  await expectFits(page);
  expect(errors).toEqual([]);
  await context.close();
});

test("joining a round: no eyebrow, one line under the title; the join view and the results fit a 320 px phone", async ({ browser }) => {
  test.setTimeout(180_000);
  const host = await newPage(browser);
  const code = await startRound(host.page, "Ana");
  const { context, page } = await newPage(browser);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`/swipe/${code}`);
  const join = page.getByTestId("round-join");
  await expect(page.getByTestId("round-join-title")).toHaveText("Ana wants to pick a film with you");
  await expect(join.getByText("Swipe together", { exact: true })).toHaveCount(0);
  await expect(join.getByTestId("round-join-line")).toContainText("Ten films from");
  await expectFits(page);
  await page.getByTestId("round-join-name").fill("Ben");
  await page.getByTestId("round-join-button").click();
  await expect(page.getByTestId("swipe-card")).toBeVisible();
  await swipeAll(page, [1]);
  // Results: the heading leads, with no "It's a match" or "Results" over it; changing the last answer is a Quiet button.
  const results = page.getByTestId("round-results");
  await expect(results.getByTestId("round-results-heading")).toBeVisible();
  await expect(results).not.toContainText(/It's a match|^Results$/m);
  await expect(page.getByTestId("round-undo")).toContainText("Change my last answer");
  await expectFits(page);
  await context.close();
  await host.context.close();
});

test("joining with the code from Discover, then swiping with a drag, the arrow keys and the arrows beside the card", async ({ browser }) => {
  test.setTimeout(120_000);
  const host = await newPage(browser);
  const code = await startRound(host.page, "Ana");
  // Back on Discover, the Swipe together card leads back to the round: its link is a 44 px target.
  await host.page.goto("/");
  const back = host.page.getByTestId("swipe-hero-rejoin");
  await expect(back).toContainText("Back to");
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await back.click();
  await expect(host.page).toHaveURL(new RegExp(`/swipe/${code}$`));
  await expect(host.page.getByTestId("swipe-card")).toBeVisible();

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
  // Dragged out and back to the middle, and let go with the finger still: still deciding.
  await drag(page, card, 60, -50, { stillMs: 200 });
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

  // The arrows beside the card, to click: → likes, ← passes. A button-sized
  // arrow for a mouse; a small one for a finger (when this runs on a phone).
  const right = page.getByTestId("swipe-arrow-right");
  const left = page.getByTestId("swipe-arrow-left");
  const mouse = await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches);
  expect(Math.round((await right.boundingBox())!.width)).toBe(mouse ? 40 : 26);
  const liked = await card.getByTestId("swipe-card-title").innerText();
  await right.click();
  await expect(progress).toHaveText("5 of 10");
  const passed = await card.getByTestId("swipe-card-title").innerText();
  await left.click();
  await expect(progress).toHaveText("6 of 10");
  await expect(host.page.getByTestId("round-people")).toContainText("5/10");

  // A wrong swipe can be taken back, with the undo button or Ctrl+Z: the card comes back on top.
  await page.getByTestId("swipe-undo").click();
  await expect(progress).toHaveText("5 of 10");
  await expect(card.getByTestId("swipe-card-title")).toHaveText(passed);
  await page.keyboard.press("Control+z");
  await expect(progress).toHaveText("4 of 10");
  await expect(card.getByTestId("swipe-card-title")).toHaveText(liked);
  await expect(host.page.getByTestId("round-people")).toContainText("3/10");
  // The same answers again.
  await right.click();
  await expect(progress).toHaveText("5 of 10");
  await left.click();
  await expect(progress).toHaveText("6 of 10");

  // What the arrow liked could still match (Ana hasn't swiped); what it passed can't.
  const rest = await swipeAll(page, [], 6);
  await expect(page.getByTestId("round-possible")).toContainText(liked);
  await expect(page.getByTestId("round-possible")).not.toContainText(passed);
  // Done, and the last answer was wrong: change it from the results.
  await page.getByTestId("round-undo").click();
  await expect(progress).toHaveText("10 of 10");
  await expect(card.getByTestId("swipe-card-title")).toHaveText(rest.at(-1)!);
  await page.getByTestId("swipe-like").click();
  await expect(page.getByTestId("round-possible")).toContainText(rest.at(-1)!);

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
  // The address follows just after the screen does (sooner in some browsers than others).
  const lastPart = () => new URL(ana.page.url()).pathname.split("/").pop()!;
  await expect.poll(lastPart).not.toBe(code);
  const next = lastPart();
  expect(next).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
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

test("someone who joins and leaves can be taken out by the host, so the rest still get their matches", async ({ browser }) => {
  test.setTimeout(150_000);
  const ana = await newPage(browser);
  const code = await startRound(ana.page, "Ana");
  const ben = await newPage(browser);
  await joinAsGuest(ben.page, code, "Ben");
  const cy = await newPage(browser);
  await joinAsGuest(cy.page, code, "Cy");
  await cy.context.close(); // Cy leaves without swiping.

  await swipeAll(ana.page, [1, 2]);
  await swipeAll(ben.page, [2, 3]);
  // Matches count once everyone has swiped, so Cy holds them up.
  await expect(onScreen(ana.page, "round-results-heading")).toHaveText("No match yet");
  await expect(onScreen(ana.page, "round-results-status")).toHaveText("Still swiping: Cy (0/10)");
  // Only the person who started the round can take someone out.
  await expect(ben.page.getByTestId("round-remove-Cy")).toHaveCount(0);
  await ana.page.getByTestId("round-remove-Cy").click();
  await expect(ana.page.getByTestId("confirm-dialog")).toContainText("Take Cy out of this round?");
  await ana.page.getByTestId("confirm-dialog-confirm").click();
  for (const page of [ana.page, ben.page]) {
    await expect(onScreen(page, "round-results-heading")).toHaveText("1 film you both want to watch");
    await expect(onScreen(page, "round-people")).not.toContainText("Cy");
  }
  await ana.context.close();
  await ben.context.close();
});

test("on a phone with NFC, the round's link goes onto a tag anyone can tap to join", async ({ browser }) => {
  // Chrome on Android has Web NFC. This stands in for it, and for the tag:
  // window.__tag() is a tag touching the phone, __tag("NetworkError") one
  // pulled away too soon.
  const host = await newPhonePage(browser);
  await host.page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__tagWrites = [];
    w.NDEFReader = class {
      write(message: unknown, options?: { signal?: AbortSignal }) {
        (w.__tagWrites as unknown[]).push(message);
        return new Promise<void>((resolve, reject) => {
          w.__tag = (error?: string) => (error ? reject(Object.assign(new Error(error), { name: error })) : resolve());
          options?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        });
      }
    };
  });
  const errors = trackErrors(host.page);
  const page = host.page;
  const code = await startRound(page, "Ana");
  const tag = (error?: string) => page.evaluate((e) => (window as unknown as { __tag: (e?: string) => void }).__tag(e), error);

  // Just started on a phone, so the invite is open.
  await page.getByTestId("nfc-write").click();
  const status = page.getByTestId("nfc-write-status");
  await expect(status).toContainText("Hold an NFC tag to the back of your phone");
  await tag();
  await expect(status).toContainText("Done. Anyone can tap their phone on the tag to join this round.");
  const origin = new URL(page.url()).origin;
  expect(await page.evaluate(() => (window as unknown as { __tagWrites: unknown[] }).__tagWrites)).toEqual([
    { records: [{ recordType: "url", data: `${origin}/swipe/${code}` }] },
  ]);

  // A tag pulled away too soon says so, and another try can be cancelled.
  await page.getByTestId("nfc-write").click();
  await tag("NetworkError");
  await expect(status).toContainText("The tag moved away before it was written");
  await page.getByTestId("nfc-write").click();
  await expect(status).toContainText("Hold an NFC tag");
  await page.getByTestId("nfc-write-cancel").click();
  await expect(page.getByTestId("nfc-write-status")).toHaveCount(0);
  await expect(page.getByTestId("nfc-write")).toBeVisible();

  expect(errors).toEqual([]);
  await host.context.close();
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

test("a round's link says what it is in a chat app: its own title, description and Open Graph tags", async ({ page }) => {
  const title = "Pick a film together on eyelevel";
  const description = "Swipe through the same ten films on your phone, and see the ones you all want to watch. No account or app needed.";
  // Every round has the same page, built with the site, so any code shows it.
  for (const path of ["/swipe/K7P4QX", "/swipe"]) {
    const preview = await linkPreview(page, path);
    // One of each: the site's own title and description make way.
    expect(preview.titles, path).toEqual([title]);
    expect(preview.meta, path).toMatchObject({
      description: [description],
      "og:title": [title],
      "og:description": [description],
      "og:type": ["website"],
      "og:site_name": ["eyelevel"],
      "twitter:card": ["summary"],
    });
    expect(preview.csp, path).toContain("script-src 'self'");
  }
  // Other pages keep the site's.
  const discover = await linkPreview(page, "/");
  expect(discover.titles).toEqual(["eyelevel"]);
  expect(discover.meta.description).toEqual([expect.stringContaining("Find the film you and your friends all want to watch")]);
});

test("the browser tab names the page on screen as the app moves between pages", async ({ page }) => {
  const title = "Pick a film together on eyelevel";
  // Opened from a round's link...
  await page.goto("/swipe/ZZZZZZ");
  await expect(page).toHaveTitle(title);
  // ...then on to Discover with the logo...
  await visible(page.getByTestId("header-home")).click();
  await expect(visible(page.getByTestId("swipe-hero-start"))).toBeVisible();
  await expect(page).toHaveTitle("eyelevel");
  // ...in again from there, and Back.
  await visible(page.getByTestId("swipe-hero-start")).click();
  await expect(page).toHaveURL(/\/swipe$/);
  await expect(page).toHaveTitle(title);
  await page.goBack();
  await expect(visible(page.getByTestId("swipe-hero-start"))).toBeVisible();
  await expect(page).toHaveTitle("eyelevel");
});
