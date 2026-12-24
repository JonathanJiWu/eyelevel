import type { Browser, Page } from "@playwright/test";
import {
  addToLists,
  askToDeleteList,
  createList,
  expect,
  expectFits,
  FIRESTORE_EMULATOR,
  lookupAccount,
  newPage,
  newUserPage,
  openUserMenu,
  PROJECT,
  register,
  signIn,
  test,
  toast,
  trackErrors,
  uniqueUser,
} from "./helpers";
import { escapeRegExp } from "./swipe-helpers";

const INCEPTION = 27205;
const INTERSTELLAR = 157336;
const MATRIX = 603;
const DARK_KNIGHT = 155;

/** The four films Alex sends, newest first: the order they're sent in. */
const FOUR = [DARK_KNIGHT, MATRIX, INTERSTELLAR, INCEPTION];
const TITLES: Record<number, string> = { [DARK_KNIGHT]: "The Dark Knight", [MATRIX]: "The Matrix", [INTERSTELLAR]: "Interstellar", [INCEPTION]: "Inception" };

/** A private list with these films in it (two unless others are given), added in this order, open on its page. Returns the page's path. */
async function listWithFilms(page: Page, name: string, films = [INCEPTION, INTERSTELLAR]) {
  await createList(page, name, "private");
  const path = new URL(page.url()).pathname;
  for (const id of films) await addToLists(page, id, [name]);
  await page.goto(path);
  await expect(page.getByTestId(`list-item-${films[0]}`)).toBeVisible();
  return path;
}

/** Opens the Send sheet on the list's page and sends it; returns the link's path. */
async function sendList(page: Page, note = "") {
  await page.getByTestId("send-list").click();
  if (note) await page.getByTestId("send-note").fill(note);
  await page.getByTestId("send-create").click();
  const link = page.getByTestId("send-link");
  await expect(link).toHaveText(/\/pick\/[A-Z2-9]{10}$/);
  return new URL((await link.textContent())!).pathname;
}

test("Send on a list makes a link and shows it with the share panel; the list's Sent section shows it", async ({ browser }) => {
  test.setTimeout(120_000);
  const ana = await newUserPage(browser, "sender");
  await listWithFilms(ana.page, "Noir");
  await expect(ana.page.getByTestId("list-sends")).toHaveCount(0);

  const path = await sendList(ana.page, "Friday night?");
  expect(await ana.page.getByTestId("send-link").textContent()).toBe(`${new URL(ana.page.url()).origin}${path}`);
  const sheet = ana.page.getByTestId("send-sheet");
  await expect(sheet.getByTestId("round-qr")).toBeVisible();
  await expect(sheet.getByTestId("copy-round-link")).toBeVisible();
  await expect(sheet.getByTestId("share-round-link")).toBeVisible();

  await ana.page.getByTestId("send-done").click();
  const sent = ana.page.getByTestId("list-sends");
  await expect(sent).toBeVisible();
  await expect(sent).toContainText("0 started");
  await expect(sent).toContainText("0 finished");
  await expect(sent).toContainText("Open");
  // When it was sent: the send's own time, as the page writes a date.
  const createdAt = (await adminDocument(`sends/${path.split("/").pop()}`)).fields.createdAt.timestampValue!;
  const day = await ana.page.evaluate((at) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }), createdAt);
  await expect(sent).toContainText(`Sent ${day}`);
  await sent.getByRole("link").click();
  await expect(ana.page).toHaveURL(new RegExp(`${path}$`));
  await ana.context.close();
});

test("a note with a slur is refused with the filter's message", async ({ browser }) => {
  test.setTimeout(120_000);
  const ana = await newUserPage(browser, "rude");
  await listWithFilms(ana.page, "Noir");
  await ana.page.getByTestId("send-list").click();
  await ana.page.getByTestId("send-note").fill("you n1gger");
  await ana.page.getByTestId("send-create").click();
  await expect(ana.page.getByTestId("send-sheet").getByText("Please reword this: it includes words eyelevel doesn't allow.")).toBeVisible();
  await expect(ana.page.getByTestId("send-link")).toHaveCount(0);
  await ana.page.getByTestId("send-note").fill("a kind note");
  await ana.page.getByTestId("send-create").click();
  await expect(ana.page.getByTestId("send-link")).toBeVisible();
  // One Main in the sheet, Send the link: Done, which closes it, is Secondary.
  expect(await ana.page.getByTestId("send-done").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  await ana.context.close();
});

/** Stop sharing can't be undone, so it asks first, saying that people already in can still finish. */
async function confirmStop(page: Page) {
  const dialog = page.getByTestId("confirm-dialog");
  await expect(dialog).toContainText("Stop sharing?");
  await expect(dialog).toContainText("New people can't start going through it. Anyone already going through it can still finish.");
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(dialog).toHaveCount(0);
}

test("Stop sharing marks the send stopped in the Sent section", async ({ browser }) => {
  test.setTimeout(120_000);
  const ana = await newUserPage(browser, "stopper");
  await listWithFilms(ana.page, "Noir");
  await sendList(ana.page);
  await ana.page.getByTestId("send-done").click();
  const sent = ana.page.getByTestId("list-sends");
  await expect(sent).toContainText("Open");
  // Asked first: Cancel leaves it open.
  await sent.getByRole("button", { name: "Stop sharing" }).click();
  await expect(ana.page.getByTestId("confirm-dialog")).toContainText("Stop sharing?");
  await ana.page.getByTestId("confirm-dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(ana.page.getByTestId("confirm-dialog")).toHaveCount(0);
  await expect(sent).toContainText("Open");
  await sent.getByRole("button", { name: "Stop sharing" }).click();
  await confirmStop(ana.page);
  await expect(sent).toContainText("Stopped");
  await expect(sent.getByRole("button", { name: "Stop sharing" })).toHaveCount(0);
  await ana.context.close();
});

test("the sender opening their own link sees who started (none yet) and Stop sharing", async ({ browser }) => {
  test.setTimeout(120_000);
  const ana = await newUserPage(browser, "owner");
  await listWithFilms(ana.page, "Noir");
  const path = await sendList(ana.page);
  await ana.page.goto(path);
  await expect(ana.page.getByTestId("send-status")).toBeVisible();
  await expect(ana.page.getByTestId("send-status")).toContainText("Nobody has started yet");
  await expect(ana.page.getByTestId("send-status").getByTestId("round-qr")).toBeVisible();
  await ana.page.getByTestId("send-stop").click();
  await confirmStop(ana.page);
  await expect(ana.page.getByTestId("send-status")).toContainText("Sharing is stopped");
  await expect(ana.page.getByTestId("send-stop")).toHaveCount(0);
  await ana.context.close();
});

test("an unknown code shows This link isn't available", async ({ browser }) => {
  const { context, page } = await newPage(browser);
  await page.goto("/pick/ABCDEFGHJK");
  await expect(page.getByTestId("pick-unavailable")).toContainText("This link isn't available");
  await context.close();
});

/** Alex makes a list of four films ("Noir") and sends it. Returns Alex and the link's path. */
async function alexSends(browser: Browser, note = "") {
  const alex = await newUserPage(browser, "alex");
  await listWithFilms(alex.page, "Noir", [...FOUR].reverse());
  const path = await sendList(alex.page, note);
  await alex.page.getByTestId("send-done").click();
  return { alex, path };
}

/** Sam signs up, opens the link and starts going through it. */
async function startsPicking(browser: Browser, path: string) {
  const sam = await newUserPage(browser, "sam");
  await sam.page.goto(path);
  await sam.page.getByTestId("pick-start").click();
  await expect(sam.page.getByTestId("pick-progress")).toHaveText("0 of 4");
  return sam;
}

/** The title on the top card. */
const topTitle = (page: Page) => page.getByTestId("pick-card").getByTestId("pick-card-title");

/** Keeps or skips the top card, which must be `film`, with the deck's buttons. */
async function decideCard(page: Page, film: number, keep: boolean) {
  await expect(topTitle(page)).toHaveText(TITLES[film]);
  await page.getByTestId(keep ? "pick-like" : "pick-pass").click();
}

/** Switches the pick page from the cards to the grid. */
const showGrid = (page: Page) => page.getByTestId("pick-screen").getByRole("radio", { name: "Grid" }).click();

/** Finish part-way, saying yes to the question. */
async function finishNow(page: Page) {
  await page.getByTestId("pick-finish").click();
  await page.getByTestId("confirm-dialog-confirm").click();
}

/** Lets the test set this page's clock ahead (window.__clockAhead, in milliseconds), as on a phone whose clock is wrong. */
function adjustableClock() {
  const now = Date.now.bind(Date);
  const page = window as unknown as { __clockAhead: number };
  page.__clockAhead = 0;
  Date.now = () => now() + page.__clockAhead;
}

const setClockAhead = (page: Page, ms: number) => page.evaluate((ahead) => ((window as unknown as { __clockAhead: number }).__clockAhead = ahead), ms);

/** From now on, counts how many times elements with these test ids are put on the page; returns a way to read the counts. */
async function countShown(page: Page, ids: string[]) {
  await page.evaluate((watched) => {
    const counts = Object.fromEntries(watched.map((id) => [id, 0]));
    (window as unknown as { __shown: Record<string, number> }).__shown = counts;
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          for (const id of watched) {
            const selector = `[data-testid="${id}"]`;
            counts[id] += (node.matches(selector) ? 1 : 0) + node.querySelectorAll(selector).length;
          }
        }
    }).observe(document.body, { childList: true, subtree: true });
  }, ids);
  return () => page.evaluate(() => (window as unknown as { __shown: Record<string, number> }).__shown);
}

const DOCUMENTS = `projects/${PROJECT}/databases/(default)/documents`;

/** A document as stored, read as an admin (the REST API's shape: { name, fields }). */
async function adminDocument(path: string) {
  const res = await fetch(`${FIRESTORE_EMULATOR}/v1/${DOCUMENTS}/${path}`, { headers: { Authorization: "Bearer owner" } });
  expect(res.ok, await res.clone().text()).toBe(true);
  return (await res.json()) as { name: string; fields: Record<string, { stringValue?: string; timestampValue?: string; mapValue?: { fields: Record<string, { stringValue?: string }> } }> };
}

/** The id of fillCollections' collection `i`: a pick's token, as a collection's id is. */
const fillerId = (i: number) => `Filler${String(i).padStart(14, "0")}`;

/** Gives the account `count` collections (100 by default, as many as anyone can have) (written as an admin, as the app writes them). */
async function fillCollections(uid: string, count = 100) {
  const now = new Date().toISOString();
  const writes = Array.from({ length: count }, (_, i) => ({
    update: {
      name: `${DOCUMENTS}/users/${uid}/watchlists/${fillerId(i)}`,
      fields: {
        name: { stringValue: `Filler ${i}` },
        description: { stringValue: "" },
        visibility: { stringValue: "private" },
        collection: {
          mapValue: {
            fields: {
              with: { arrayValue: { values: [{ stringValue: "Someone" }] } },
              fromTitle: { stringValue: "Old list" },
              fromName: { stringValue: "Someone" },
              source: { stringValue: fillerId(i) },
            },
          },
        },
        createdAt: { timestampValue: now },
        updatedAt: { timestampValue: now },
      },
    },
  }));
  const res = await fetch(`${FIRESTORE_EMULATOR}/v1/${DOCUMENTS}:commit`, {
    method: "POST",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ writes }),
  });
  expect(res.ok, await res.clone().text()).toBe(true);
}

/** Deletes one of fillCollections' collections (as an admin). */
async function removeFiller(uid: string) {
  const res = await fetch(`${FIRESTORE_EMULATOR}/v1/${DOCUMENTS}/users/${uid}/watchlists/${fillerId(0)}`, { method: "DELETE", headers: { Authorization: "Bearer owner" } });
  expect(res.ok, await res.clone().text()).toBe(true);
}

/** The collection in the person's lists: named `name`, with exactly these films. */
async function expectCollection(page: Page, name: string, films: number[]) {
  await page.goto("/lists");
  const card = page.getByTestId("collections-section").getByTestId(`list-card-${name}`);
  await expect(card).toContainText(`${films.length} movie${films.length === 1 ? "" : "s"}`);
  await card.click();
  await expect(page.getByTestId("list-title")).toHaveText(name);
  for (const id of films) await expect(page.getByTestId(`list-item-${id}`)).toBeVisible();
  await expect(page.getByTestId(/^list-item-\d+$/)).toHaveCount(films.length);
}

test("Sam opens the link signed out, sees the preview, signs up, and lands back on it", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser, "Friday night?");
  const sam = await newPage(browser);
  const errors = trackErrors(sam.page);
  await sam.page.goto(path);
  const preview = sam.page.getByTestId("pick-preview");
  await expect(preview).toContainText(`${alex.user.displayName} sent you “Noir” · 4 films`);
  await expect(preview).toContainText("Friday night?");
  for (const id of FOUR) await expect(preview.getByTestId(`pick-poster-${id}`)).toBeVisible();
  await expect(sam.page.getByTestId("pick-start")).toHaveCount(0);

  await preview.getByRole("button", { name: "Sign in to pick" }).click();
  await expect(sam.page).toHaveURL(new RegExp(`/login\\?redirect=${escapeRegExp(encodeURIComponent(path))}$`));
  const user = uniqueUser("sam");
  await register(sam.page, user, { redirect: path });
  await expect(sam.page).toHaveURL(new RegExp(`${escapeRegExp(path)}$`));
  await sam.page.getByTestId("pick-start").click();
  await expect(sam.page.getByTestId("pick-progress")).toHaveText("0 of 4");
  await expect(topTitle(sam.page)).toHaveText(TITLES[DARK_KNIGHT]);
  expect(errors).toEqual([]);
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("Sam keeps 2 with cards and skips the rest in the grid; the counter counts; deciding the last film finishes on its own and shows You kept 2; Sam's lists have Alex & Sam with exactly those 2 films", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  const errors = trackErrors(sam.page);
  const progress = sam.page.getByTestId("pick-progress");

  await decideCard(sam.page, DARK_KNIGHT, true);
  await expect(progress).toHaveText("1 of 4");
  await decideCard(sam.page, MATRIX, true);
  await expect(progress).toHaveText("2 of 4");
  await expect(topTitle(sam.page)).toHaveText(TITLES[INTERSTELLAR]);

  // The grid has every film, the two kept ones showing so.
  await showGrid(sam.page);
  await expect(sam.page.getByTestId(`pick-keep-${DARK_KNIGHT}`)).toHaveAttribute("aria-checked", "true");
  await expect(sam.page.getByTestId(`pick-keep-${MATRIX}`)).toHaveAttribute("aria-checked", "true");
  await expect(sam.page.getByTestId(`pick-skip-${INTERSTELLAR}`)).toHaveAttribute("aria-checked", "false");
  await sam.page.getByTestId(`pick-skip-${INTERSTELLAR}`).click();
  await expect(progress).toHaveText("3 of 4");
  await expect(sam.page.getByTestId(`pick-skip-${INTERSTELLAR}`)).toHaveAttribute("aria-checked", "true");
  await sam.page.getByTestId(`pick-skip-${INCEPTION}`).click();

  const name = `${alex.user.displayName} & ${sam.user.displayName}`;
  const done = sam.page.getByTestId("pick-done");
  await expect(done).toContainText("You kept 2 films");
  await expect(done).toContainText(name);
  await expectCollection(sam.page, name, [DARK_KNIGHT, MATRIX]);
  expect(errors).toEqual([]);
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("on the cards, a tap opens the film, Trailer plays its trailer, and Undo takes back the last decision", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  await sam.context.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Player</title>" }));
  await sam.context.route("https://www.youtube.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>YouTube</title>" }));
  const errors = trackErrors(sam.page);
  const progress = sam.page.getByTestId("pick-progress");

  // A tap on the card opens its film; back from it, the film is still on top, undecided.
  await sam.page.getByTestId("pick-card").click();
  await expect(sam.page).toHaveURL(new RegExp(`/movie/${DARK_KNIGHT}$`));
  await sam.page.goBack();
  await expect(topTitle(sam.page)).toHaveText(TITLES[DARK_KNIGHT]);
  await expect(progress).toHaveText("0 of 4");

  await sam.page.getByTestId("pick-trailer").click();
  await expect(sam.page.getByTestId("trailer-layer")).toContainText(TITLES[DARK_KNIGHT]);
  await sam.page.getByTestId("trailer-close").click();
  await expect(sam.page.getByTestId("trailer-layer")).toHaveCount(0);

  // Undo brings the last film back on top, undecided, for good.
  await decideCard(sam.page, DARK_KNIGHT, true);
  await decideCard(sam.page, MATRIX, false);
  await expect(progress).toHaveText("2 of 4");
  await sam.page.getByTestId("pick-undo").click();
  await expect(progress).toHaveText("1 of 4");
  await expect(topTitle(sam.page)).toHaveText(TITLES[MATRIX]);
  await sam.page.reload();
  await expect(progress).toHaveText("1 of 4");
  await expect(topTitle(sam.page)).toHaveText(TITLES[MATRIX]);
  expect(errors).toEqual([]);
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("Finish part-way keeps only the films kept so far", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  const progress = sam.page.getByTestId("pick-progress");
  await decideCard(sam.page, DARK_KNIGHT, true);
  await decideCard(sam.page, MATRIX, false);
  await expect(progress).toHaveText("2 of 4");
  // Finish straight after keeping one: the card still flying off counts too.
  await decideCard(sam.page, INTERSTELLAR, true);
  await sam.page.getByTestId("pick-finish").click();
  await expect(progress).toHaveText("3 of 4");
  await sam.page.getByTestId("confirm-dialog-confirm").click();

  const name = `${alex.user.displayName} & ${sam.user.displayName}`;
  const done = sam.page.getByTestId("pick-done");
  await expect(done).toContainText("You kept 2 films");
  await expect(done).toContainText(name);
  // Finishing is final: the link shows the same afterwards.
  await sam.page.reload();
  await expect(sam.page.getByTestId("pick-done")).toContainText("You kept 2 films");
  await expect(sam.page.getByTestId("pick-progress")).toHaveCount(0);
  await expectCollection(sam.page, name, [DARK_KNIGHT, INTERSTELLAR]);
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("after finishing, the link offers to make Sam's collection again when it isn't in Sam's lists", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  await decideCard(sam.page, DARK_KNIGHT, true);
  await expect(sam.page.getByTestId("pick-progress")).toHaveText("1 of 4");
  await finishNow(sam.page);
  const name = `${alex.user.displayName} & ${sam.user.displayName}`;
  await expect(sam.page.getByTestId("pick-done")).toContainText(name);
  await expect(sam.page.getByTestId("pick-make-collection")).toHaveCount(0);

  // Sam deletes it (as the page closing before it was made would leave things), then opens the link again.
  await sam.page.getByTestId("pick-open-collection").click();
  await expect(sam.page.getByTestId("list-title")).toHaveText(name);
  await askToDeleteList(sam.page);
  await sam.page.getByTestId("confirm-dialog-confirm").click();
  await expect(toast(sam.page)).toContainText(`Deleted “${name}”`);
  await sam.page.goto(path);
  const done = sam.page.getByTestId("pick-done");
  await expect(done).toContainText("You kept 1 film");
  await expect(done).not.toContainText(name);
  await sam.page.getByTestId("pick-make-collection").click();
  await expect(done).toContainText(name);
  await expectCollection(sam.page, name, [DARK_KNIGHT]);

  // Made again, it can be deleted again (the final review's dismiss probe): gone, after a reload too.
  await askToDeleteList(sam.page);
  await sam.page.getByTestId("confirm-dialog-confirm").click();
  await expect(toast(sam.page)).toContainText(`Deleted “${name}”`);
  await expect(sam.page).toHaveURL(/\/lists$/);
  await expect(sam.page.getByTestId(`list-card-${name}`)).toHaveCount(0);
  await sam.page.reload();
  await expect(sam.page.getByTestId("my-lists")).toBeVisible();
  await expect(sam.page.getByTestId(`list-card-${name}`)).toHaveCount(0);
  await sam.page.goto(path);
  await expect(sam.page.getByTestId("pick-make-collection")).toBeVisible();
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("a finish the database refuses isn't tried again on its own, and Finish tries again without asking", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await newUserPage(browser, "sam");
  await sam.context.addInitScript(adjustableClock);
  await sam.page.goto(path);
  await sam.page.getByTestId("pick-start").click();
  const progress = sam.page.getByTestId("pick-progress");
  await expect(progress).toHaveText("0 of 4");
  await decideCard(sam.page, DARK_KNIGHT, true);
  await decideCard(sam.page, MATRIX, true);
  await decideCard(sam.page, INTERSTELLAR, false);
  await expect(progress).toHaveText("3 of 4");

  // Two days fast (the rules allow a day): decisions still save, but the rules refuse the finish, whose 90 days run from the phone's clock.
  await setClockAhead(sam.page, 2 * 24 * 3600 * 1000);
  const shown = await countShown(sam.page, ["pick-done", "toast"]);
  await decideCard(sam.page, INCEPTION, false);
  await expect(toast(sam.page)).toContainText("Sending lists is coming soon");
  await expect(sam.page.getByTestId("pick-finish")).toBeVisible();
  await expect(progress).toHaveText("4 of 4");
  // It tried once: no more finishes (each shows the done page for a moment) and no more refusals.
  await sam.page.waitForTimeout(3000);
  const counts = await shown();
  expect(counts["pick-done"]).toBeLessThanOrEqual(1);
  expect(counts.toast).toBe(1);
  await expect(sam.page.getByTestId("pick-done")).toHaveCount(0);

  // With the clock right again, Finish finishes, with nothing to ask as every film is decided.
  await setClockAhead(sam.page, 0);
  await sam.page.getByTestId("pick-finish").click();
  const name = `${alex.user.displayName} & ${sam.user.displayName}`;
  const done = sam.page.getByTestId("pick-done");
  await expect(done).toContainText("You kept 2 films");
  await expect(done).toContainText(name);
  await expect(sam.page.getByTestId("confirm-dialog")).toHaveCount(0);
  await expectCollection(sam.page, name, [DARK_KNIGHT, MATRIX]);
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("with 100 collections already, the done page says to remove one, and Try again makes it once there's room", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await newUserPage(browser, "sam");
  const { localId } = await lookupAccount(sam.user.email);
  await fillCollections(localId);
  await sam.page.goto(path);
  await sam.page.getByTestId("pick-start").click();
  await decideCard(sam.page, DARK_KNIGHT, true);
  await expect(sam.page.getByTestId("pick-progress")).toHaveText("1 of 4");
  await finishNow(sam.page);

  const done = sam.page.getByTestId("pick-done");
  await expect(done).toContainText("You kept 1 film");
  await expect(done).toContainText("Remove a collection to add this one");
  const again = sam.page.getByTestId("pick-make-collection");
  await expect(again).toHaveText("Try again");

  await removeFiller(localId);
  const name = `${alex.user.displayName} & ${sam.user.displayName}`;
  // (Your lists hear of the room a moment later.)
  await expect(async () => {
    await again.click({ timeout: 2000 });
    await expect(done).toContainText(name, { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await expectCollection(sam.page, name, [DARK_KNIGHT]);
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("Sam reloads mid-way and continues at the first undecided film, with earlier decisions kept", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  await decideCard(sam.page, DARK_KNIGHT, true);
  await decideCard(sam.page, MATRIX, false);
  await expect(sam.page.getByTestId("pick-progress")).toHaveText("2 of 4");

  await sam.page.reload();
  await expect(sam.page.getByTestId("pick-progress")).toHaveText("2 of 4");
  await expect(topTitle(sam.page)).toHaveText(TITLES[INTERSTELLAR]);
  await showGrid(sam.page);
  await expect(sam.page.getByTestId(`pick-keep-${DARK_KNIGHT}`)).toHaveAttribute("aria-checked", "true");
  await expect(sam.page.getByTestId(`pick-skip-${MATRIX}`)).toHaveAttribute("aria-checked", "true");
  await expect(sam.page.getByTestId(`pick-keep-${INTERSTELLAR}`)).toHaveAttribute("aria-checked", "false");
  await expect(sam.page.getByTestId(`pick-skip-${INTERSTELLAR}`)).toHaveAttribute("aria-checked", "false");

  // On another device too: the same place, and the decisions made there count.
  const other = await newPage(browser);
  await signIn(other.page, sam.user);
  await other.page.goto(path);
  await expect(other.page.getByTestId("pick-progress")).toHaveText("2 of 4");
  await decideCard(other.page, INTERSTELLAR, true);
  await decideCard(other.page, INCEPTION, false);
  const name = `${alex.user.displayName} & ${sam.user.displayName}`;
  const done = other.page.getByTestId("pick-done");
  await expect(done).toContainText("You kept 2 films");
  await expect(done).toContainText(name);
  await expectCollection(other.page, name, [DARK_KNIGHT, INTERSTELLAR]);
  await Promise.all([alex.context.close(), sam.context.close(), other.context.close()]);
});

test("after Alex stops sharing, Sam (already started) can still finish, while Jo (new) sees This link isn't available", async ({ browser }) => {
  test.setTimeout(240_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  await decideCard(sam.page, DARK_KNIGHT, true);
  await expect(sam.page.getByTestId("pick-progress")).toHaveText("1 of 4");

  await alex.page.goto(path);
  await alex.page.getByTestId("send-stop").click();
  await confirmStop(alex.page);
  await expect(alex.page.getByTestId("send-status")).toContainText("Sharing is stopped");

  const jo = await newUserPage(browser, "jo");
  await jo.page.goto(path);
  await expect(jo.page.getByTestId("pick-unavailable")).toContainText("This link isn't available");
  await expect(jo.page.getByTestId("pick-start")).toHaveCount(0);

  // Sam carries on, on the page already open and after opening the link again.
  await decideCard(sam.page, MATRIX, true);
  await expect(sam.page.getByTestId("pick-progress")).toHaveText("2 of 4");
  await sam.page.reload();
  await expect(sam.page.getByTestId("pick-progress")).toHaveText("2 of 4");
  await decideCard(sam.page, INTERSTELLAR, false);
  await finishNow(sam.page);
  const name = `${alex.user.displayName} & ${sam.user.displayName}`;
  const done = sam.page.getByTestId("pick-done");
  await expect(done).toContainText("You kept 2 films");
  await expect(done).toContainText(name);
  await expectCollection(sam.page, name, [DARK_KNIGHT, MATRIX]);
  await Promise.all([alex.context.close(), sam.context.close(), jo.context.close()]);
});

test("deleting a list Alex sent stops its open link: a newcomer sees This link isn't available, and Sam, already in, can still finish", async ({ browser }) => {
  test.setTimeout(240_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  await decideCard(sam.page, DARK_KNIGHT, true);
  await expect(sam.page.getByTestId("pick-progress")).toHaveText("1 of 4");

  // Alex deletes Noir from its page; the question says what happens to the open link.
  await askToDeleteList(alex.page);
  await expect(alex.page.getByTestId("confirm-dialog")).toContainText("Its open link stops taking new people. Anyone already going through it can finish.");
  await alex.page.getByTestId("confirm-dialog-confirm").click();
  await expect(toast(alex.page)).toContainText("Deleted “Noir”");

  // The link is stopped: Alex's own page says so, and Jo, new, can't start.
  await alex.page.goto(path);
  await expect(alex.page.getByTestId("send-status")).toContainText("Sharing is stopped");
  const jo = await newUserPage(browser, "jo");
  await jo.page.goto(path);
  await expect(jo.page.getByTestId("pick-unavailable")).toContainText("This link isn't available");
  await expect(jo.page.getByTestId("pick-start")).toHaveCount(0);

  // Sam carries on and finishes: both collections are made.
  await decideCard(sam.page, MATRIX, true);
  await decideCard(sam.page, INTERSTELLAR, false);
  await decideCard(sam.page, INCEPTION, false);
  const name = `${alex.user.displayName} & ${sam.user.displayName}`;
  await expect(sam.page.getByTestId("pick-done")).toContainText(name);
  await expectCollection(sam.page, name, [DARK_KNIGHT, MATRIX]);
  await expectCollection(alex.page, name, [DARK_KNIGHT, MATRIX]);
  await Promise.all([alex.context.close(), sam.context.close(), jo.context.close()]);
});

test("a person Alex has blocked sees This link isn't available", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await newUserPage(browser, "sam");
  await sam.page.goto(path);
  await expect(sam.page.getByTestId("pick-start")).toBeVisible();

  const { localId } = await lookupAccount(sam.user.email);
  await alex.page.goto(`/user/${localId}`);
  await openUserMenu(alex.page);
  await alex.page.getByTestId("user-block").click();
  await alex.page.getByTestId("confirm-dialog-confirm").click();
  await expect(toast(alex.page)).toContainText(`Blocked ${sam.user.displayName}`);

  await sam.page.reload();
  await expect(sam.page.getByTestId("pick-unavailable")).toContainText("This link isn't available");
  await expect(sam.page.getByTestId("pick-start")).toHaveCount(0);
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("Alex blocks Sam after Sam opened the link: Start is refused, and the page reads the send again to say This link isn't available, not coming soon", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await newUserPage(browser, "sam");
  await sam.page.goto(path);
  await expect(sam.page.getByTestId("pick-start")).toBeVisible();

  const { localId } = await lookupAccount(sam.user.email);
  await alex.page.goto(`/user/${localId}`);
  await openUserMenu(alex.page);
  await alex.page.getByTestId("user-block").click();
  await alex.page.getByTestId("confirm-dialog-confirm").click();
  await expect(toast(alex.page)).toContainText(`Blocked ${sam.user.displayName}`);

  // The page Sam has open still offers Start (nothing tells it of the block).
  await sam.page.getByTestId("pick-start").click();
  await expect(sam.page.getByTestId("pick-unavailable")).toContainText("This link isn't available");
  await expect(sam.page.getByText("Sending lists is coming soon")).toHaveCount(0);
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("Alex blocks Sam part-way through: Sam's next decision shows This link isn't available, without a reload", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  await decideCard(sam.page, DARK_KNIGHT, true);
  await expect(sam.page.getByTestId("pick-progress")).toHaveText("1 of 4");

  const { localId } = await lookupAccount(sam.user.email);
  await alex.page.goto(`/user/${localId}`);
  await openUserMenu(alex.page);
  await alex.page.getByTestId("user-block").click();
  await alex.page.getByTestId("confirm-dialog-confirm").click();
  await expect(toast(alex.page)).toContainText(`Blocked ${sam.user.displayName}`);

  await decideCard(sam.page, MATRIX, true);
  await expect(sam.page.getByTestId("pick-unavailable")).toContainText("This link isn't available");
  // (Not "coming soon": the link is closed to Sam, which the page says.)
  await expect(sam.page.getByText("Sending lists is coming soon")).toHaveCount(0);
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("Alex's Remove takes Sam out, and Sam's link becomes unavailable", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  await decideCard(sam.page, DARK_KNIGHT, true);
  await expect(sam.page.getByTestId("pick-progress")).toHaveText("1 of 4");

  const { localId } = await lookupAccount(sam.user.email);
  await alex.page.goto(path);
  await expect(alex.page.getByTestId(`send-person-${localId}`)).toContainText("kept 1 film");
  await alex.page.getByTestId(`send-remove-${localId}`).click();
  await alex.page.getByTestId("confirm-dialog-confirm").click();
  await expect(toast(alex.page)).toContainText(`${sam.user.displayName} is removed`);
  await expect(alex.page.getByTestId(`send-person-${localId}`)).toHaveCount(0);

  // On the page Sam has open, and on opening the link again.
  await expect(sam.page.getByTestId("pick-unavailable")).toContainText("This link isn't available");
  await expect(sam.page.getByTestId("pick-card")).toHaveCount(0);
  await sam.page.reload();
  await expect(sam.page.getByTestId("pick-unavailable")).toContainText("This link isn't available");
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("Report on the link reports Alex, and blocking Alex there too closes the link to Sam", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  await sam.page.getByTestId("pick-report").click();
  const sheet = sam.page.getByTestId("report-sheet");
  await expect(sheet).toContainText(`Report ${alex.user.displayName}`);
  await sheet.getByTestId("report-reason-spam").click();
  await sheet.getByTestId("report-block").click();
  await sheet.getByTestId("report-send").click();
  await expect(toast(sam.page)).toContainText("Thanks for telling us.");

  // On the page already open, at the next decision, and on opening the link again.
  await decideCard(sam.page, DARK_KNIGHT, true);
  await expect(sam.page.getByTestId("pick-unavailable")).toContainText("This link isn't available");
  await sam.page.reload();
  await expect(sam.page.getByTestId("pick-unavailable")).toContainText("This link isn't available");
  await Promise.all([alex.context.close(), sam.context.close()]);
});

/** Goes through the four films on the cards, in the order they're sent in, keeping these. The last decision finishes. */
async function decideAll(page: Page, keeps: number[], collection?: string) {
  for (const film of FOUR) await decideCard(page, film, keeps.includes(film));
  // (With `collection`: until the person's own collection is made, so going on to another page doesn't cut that short.)
  await expect(page.getByTestId("pick-done")).toContainText(collection ?? "You kept");
}

test("with Alex's page open, Alex & Sam appears in Alex's Collections when Sam finishes, holding Sam's kept films", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  await alex.page.goto("/lists");
  await expect(alex.page.getByTestId("list-card-Noir")).toBeVisible();
  await expect(alex.page.getByTestId("collections-section")).toHaveCount(0);
  const sam = await startsPicking(browser, path);
  await decideAll(sam.page, [DARK_KNIGHT, MATRIX]);

  const name = `${alex.user.displayName} & ${sam.user.displayName}`;
  // Alex's page isn't reloaded: the collection arrives on its own.
  const section = alex.page.getByTestId("collections-section");
  await expect(section).toBeVisible();
  const card = section.getByTestId(`list-card-${name}`);
  await expect(card).toContainText("2 movies");
  await expect(card).toContainText(`with ${sam.user.displayName} · from ${alex.user.displayName}'s Noir`);
  // My lists shows plain lists only, and says so in its count.
  await expect(alex.page.getByTestId("my-lists").getByTestId(`list-card-${name}`)).toHaveCount(0);
  await expect(alex.page.getByTestId("my-lists-count")).toHaveText("2 lists");
  await expect(section).toContainText("From lists you sent or were sent");
  await expect(section).not.toContainText("Made from");
  await expect(card).not.toContainText("Private");
  await expectCollection(alex.page, name, [DARK_KNIGHT, MATRIX]);
  await expect(alex.page.getByTestId("collection-from")).toContainText(`with ${sam.user.displayName} · from ${alex.user.displayName}'s Noir`);
  await expect(alex.page.getByTestId("list-visibility")).toContainText("Private");

  // Alex's own link shows who went through it and their collections: Sam's, by name, opening it.
  const { localId: samUid } = await lookupAccount(sam.user.email);
  await alex.page.goto(path);
  await expect(alex.page.getByTestId(`send-person-${samUid}`)).toContainText("Finished · kept 2 films");
  const collection = alex.page.getByTestId(`send-collection-${samUid}`);
  await expect(collection).toHaveText(name);
  await collection.click();
  await expect(alex.page.getByTestId("list-title")).toHaveText(name);
  await expect(alex.page.getByTestId(/^list-item-\d+$/)).toHaveCount(2);
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("Alex's page closed while Sam finishes: Alex & Sam appears when Alex next opens eyelevel", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  await alex.page.close();
  const sam = await startsPicking(browser, path);
  await decideAll(sam.page, [INTERSTELLAR, INCEPTION]);

  const back = await alex.context.newPage();
  await expectCollection(back, `${alex.user.displayName} & ${sam.user.displayName}`, [INTERSTELLAR, INCEPTION]);
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("Alex sends the same list to Sam again; after Sam finishes, both have Alex & Sam 2 beside the first", async ({ browser }) => {
  test.setTimeout(240_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  const first = `${alex.user.displayName} & ${sam.user.displayName}`;
  await decideAll(sam.page, [DARK_KNIGHT, MATRIX], first);
  await expectCollection(alex.page, first, [DARK_KNIGHT, MATRIX]);

  // Alex sends the list again, and Sam goes through that link too.
  await alex.page.goto("/lists");
  await alex.page.getByTestId("list-card-Noir").click();
  const again = await sendList(alex.page);
  await alex.page.getByTestId("send-done").click();
  await sam.page.goto(again);
  await sam.page.getByTestId("pick-start").click();
  const second = `${first} 2`;
  await decideAll(sam.page, [INCEPTION], second);

  for (const { page } of [alex, sam]) {
    await expectCollection(page, second, [INCEPTION]);
    // The first one is still there, with its own films.
    await expectCollection(page, first, [DARK_KNIGHT, MATRIX]);
  }
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("Sam sends Alex & Sam on to Jo; Jo keeps 1; Sam and Jo each have Sam & Jo with that film", async ({ browser }) => {
  test.setTimeout(240_000);
  const { alex, path } = await alexSends(browser);
  const alexCode = path.split("/").pop()!;
  const sam = await startsPicking(browser, path);
  const collection = `${alex.user.displayName} & ${sam.user.displayName}`;
  await decideAll(sam.page, [DARK_KNIGHT, MATRIX], collection);
  await expectCollection(sam.page, collection, [DARK_KNIGHT, MATRIX]);
  // Sam's collection is known by its pick's token, 20 letters and digits: nothing of Alex's link (C1).
  const samCopy = new URL(sam.page.url()).pathname.split("/").pop()!;
  expect(samCopy).toMatch(/^[A-Za-z0-9]{20}$/);
  expect(samCopy).not.toContain(alexCode);

  const onward = await sendList(sam.page, "for you");
  // All Jo can read of Sam's link (from.listId included) holds nothing of Alex's: the final review's leak probe.
  const sent = await adminDocument(`sends/${onward.split("/").pop()}`);
  expect(sent.fields.from.mapValue!.fields).toEqual({ kind: { stringValue: "collection" }, listId: { stringValue: samCopy } });
  expect(JSON.stringify(sent)).not.toContain(alexCode);
  await sam.page.getByTestId("send-done").click();
  const jo = await newUserPage(browser, "jo");
  await jo.page.goto(onward);
  await jo.page.getByTestId("pick-start").click();
  await showGrid(jo.page);
  await jo.page.getByTestId(`pick-keep-${DARK_KNIGHT}`).click();
  await jo.page.getByTestId(`pick-skip-${MATRIX}`).click();
  const name = `${sam.user.displayName} & ${jo.user.displayName}`;
  await expect(jo.page.getByTestId("pick-done")).toContainText("You kept 1 film");
  await expect(jo.page.getByTestId("pick-done")).toContainText(name);

  await expectCollection(jo.page, name, [DARK_KNIGHT]);
  await expect(jo.page.getByTestId("collection-from")).toContainText(`with ${sam.user.displayName} · from ${sam.user.displayName}'s ${collection}`);
  await expectCollection(sam.page, name, [DARK_KNIGHT]);
  // Alex isn't part of that send: nothing new in Alex's lists.
  await alex.page.goto("/lists");
  await expect(alex.page.getByTestId(`list-card-${collection}`)).toBeVisible();
  await expect(alex.page.getByTestId(`list-card-${name}`)).toHaveCount(0);
  await expect(alex.page.getByTestId("collections-section").getByTestId(/^list-card-/)).toHaveCount(1);
  // Alex's copy is known by the same pick's token.
  await alex.page.getByTestId(`list-card-${collection}`).click();
  await expect(alex.page.getByTestId("list-title")).toHaveText(collection);
  expect(new URL(alex.page.url()).pathname).toBe(`/list/${samCopy}`);
  await Promise.all([alex.context.close(), sam.context.close(), jo.context.close()]);
});

test("a quick-save from Discover goes to the Watchlist, never to a collection", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  const name = `${alex.user.displayName} & ${sam.user.displayName}`;
  await decideAll(sam.page, [DARK_KNIGHT, MATRIX], name);
  await expectCollection(sam.page, name, [DARK_KNIGHT, MATRIX]);

  await sam.page.goto("/");
  await sam.page.getByTestId("open-search").click();
  await sam.page.getByTestId("search-input").fill("interstellar");
  await sam.page.getByTestId(`quick-add-${INTERSTELLAR}`).click();
  await expect(toast(sam.page)).toContainText('Added "Interstellar" to Watchlist');

  await sam.page.goto("/lists");
  await expect(sam.page.getByTestId("my-lists").getByTestId("list-card-Watchlist")).toContainText("1 movie");
  await expect(sam.page.getByTestId("collections-section").getByTestId(`list-card-${name}`)).toContainText("2 movies");
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("with 100 collections already, Alex's Lists says one is waiting, and it's made once Alex removes one", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const { localId } = await lookupAccount(alex.user.email);
  await fillCollections(localId);
  const sam = await startsPicking(browser, path);
  const name = `${alex.user.displayName} & ${sam.user.displayName}`;
  await decideAll(sam.page, [DARK_KNIGHT, MATRIX], name);

  await alex.page.goto("/lists");
  await expect(alex.page.getByTestId("collections-waiting")).toContainText("Remove a collection to add this one");
  await expect(alex.page.getByTestId(`list-card-${name}`)).toHaveCount(0);

  await removeFiller(localId);
  await expect(alex.page.getByTestId("collections-waiting")).toHaveCount(0);
  await expect(alex.page.getByTestId("collections-section").getByTestId(`list-card-${name}`)).toContainText("2 movies");
  await Promise.all([alex.context.close(), sam.context.close()]);
});

/** Deletes the open collection from its page, saying yes to the question. */
async function deleteOpenCollection(page: Page) {
  await askToDeleteList(page);
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page).toHaveURL(/\/lists$/);
}

test("a collection Alex deletes stays deleted: the next finished pick doesn't bring it back, nor does a reload", async ({ browser }) => {
  test.setTimeout(240_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  const name = `${alex.user.displayName} & ${sam.user.displayName}`;
  await decideAll(sam.page, [DARK_KNIGHT, MATRIX], name);
  await expectCollection(alex.page, name, [DARK_KNIGHT, MATRIX]);
  await deleteOpenCollection(alex.page);
  await expect(alex.page.getByTestId(`list-card-${name}`)).toHaveCount(0);

  // Alex sends the list again and Sam finishes that too: a pass over both finished picks.
  await alex.page.getByTestId("list-card-Noir").click();
  const again = await sendList(alex.page);
  await alex.page.getByTestId("send-done").click();
  await sam.page.goto(again);
  await sam.page.getByTestId("pick-start").click();
  await decideAll(sam.page, [INCEPTION], name);

  // Only the new one: the deleted one's pick is still there, and not made again.
  await expectCollection(alex.page, name, [INCEPTION]);
  await expect(alex.page.getByTestId("collections-section").getByTestId(/^list-card-/)).toHaveCount(1);
  await alex.page.goto("/lists");
  await alex.page.reload();
  await expect(alex.page.getByTestId("collections-section").getByTestId(`list-card-${name}`)).toContainText("1 movie");
  await alex.page.waitForTimeout(3000);
  await expect(alex.page.getByTestId("collections-section").getByTestId(/^list-card-/)).toHaveCount(1);
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("at 100 collections, removing a sent-in one lets the waiting one in, and the removed one doesn't take the room back", async ({ browser }) => {
  test.setTimeout(240_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  const samName = `${alex.user.displayName} & ${sam.user.displayName}`;
  await decideAll(sam.page, [DARK_KNIGHT, MATRIX], samName);
  await expectCollection(alex.page, samName, [DARK_KNIGHT, MATRIX]);
  // Alex now has Sam's collection and 99 more: 100.
  const { localId } = await lookupAccount(alex.user.email);
  await fillCollections(localId, 99);

  const jo = await newUserPage(browser, "jo");
  await jo.page.goto(path);
  await jo.page.getByTestId("pick-start").click();
  const joName = `${alex.user.displayName} & ${jo.user.displayName}`;
  await decideAll(jo.page, [INTERSTELLAR], joName);

  // No room: Jo's collection waits.
  await alex.page.goto("/lists");
  await expect(alex.page.getByTestId("collections-waiting")).toContainText("Remove a collection to add this one");
  await alex.page.getByTestId("collections-section").getByTestId(`list-card-${samName}`).click();
  await deleteOpenCollection(alex.page);

  await expect(alex.page.getByTestId("collections-waiting")).toHaveCount(0);
  await expect(alex.page.getByTestId("collections-section").getByTestId(`list-card-${joName}`)).toContainText("1 movie");
  await alex.page.waitForTimeout(3000);
  await expect(alex.page.getByTestId(`list-card-${samName}`)).toHaveCount(0);
  await expect(alex.page.getByTestId("collections-waiting")).toHaveCount(0);
  await Promise.all([alex.context.close(), sam.context.close(), jo.context.close()]);
});

test("two people finish with a film Alex no longer has: both of Alex's collections hold it", async ({ browser }) => {
  test.setTimeout(240_000);
  const { alex, path } = await alexSends(browser);
  // Alex takes The Dark Knight out of his lists (it's still in what he sent), then closes his page.
  await alex.page.getByTestId(`row-menu-${DARK_KNIGHT}`).click();
  await alex.page.getByTestId(`remove-${DARK_KNIGHT}`).click();
  await expect(alex.page.getByTestId(`list-item-${DARK_KNIGHT}`)).toHaveCount(0);
  await alex.page.close();

  const sam = await startsPicking(browser, path);
  const samName = `${alex.user.displayName} & ${sam.user.displayName}`;
  await decideAll(sam.page, [DARK_KNIGHT, MATRIX], samName);
  const jo = await newUserPage(browser, "jo");
  await jo.page.goto(path);
  await jo.page.getByTestId("pick-start").click();
  const joName = `${alex.user.displayName} & ${jo.user.displayName}`;
  await decideAll(jo.page, [DARK_KNIGHT, INTERSTELLAR], joName);

  const back = await alex.context.newPage();
  await expectCollection(back, samName, [DARK_KNIGHT, MATRIX]);
  await expectCollection(back, joName, [DARK_KNIGHT, INTERSTELLAR]);
  await Promise.all([alex.context.close(), sam.context.close(), jo.context.close()]);
});

/** The computed style of the test id's element. */
const styleOf = (page: Page, testID: string, property: string) =>
  page.getByTestId(testID).evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);

test("Sent is one card with a row per send: the whole row opens it, and Stop sharing stays", async ({ browser }) => {
  test.setTimeout(180_000);
  const ana = await newUserPage(browser, "rows");
  await listWithFilms(ana.page, "Noir");
  const first = await sendList(ana.page);
  await ana.page.getByTestId("send-done").click();
  const second = await sendList(ana.page);
  await ana.page.getByTestId("send-done").click();
  const sent = ana.page.getByTestId("list-sends");
  await expect(ana.page.getByRole("heading", { name: "Sent" })).toBeVisible();
  // One card holds both rows.
  const card = sent.getByTestId("list-sends-card");
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId(/^list-send-[A-Z2-9]+$/)).toHaveCount(2);
  await expect(sent).not.toContainText("View");
  // Stop sharing stays on each open row.
  await expect(card.getByRole("button", { name: "Stop sharing" })).toHaveCount(2);
  // Each row is a link to its page, and pressing anywhere on it (its date line, say) opens it.
  const row = sent.getByTestId(`list-send-${first.split("/").pop()}`);
  await row.getByText(/^Sent /).click();
  await expect(ana.page).toHaveURL(new RegExp(`${first}$`));
  await expect(ana.page.getByTestId("send-status")).toBeVisible();
  expect(second).not.toBe(first);
  await ana.context.close();
});

test("Alex's page for a link: people are rows in one card, and the QR panel isn't in a second card", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  const { localId } = await lookupAccount(sam.user.email);
  await alex.page.goto(path);
  const people = alex.page.getByTestId("send-people");
  await expect(people.getByTestId(`send-person-${localId}`)).toContainText("Still going");
  await expect(alex.page.getByRole("heading", { name: "Noir" })).toBeVisible();
  // The people's card has an edge; nothing around the QR panel does.
  expect(await people.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe("1px");
  const edges = await alex.page.getByTestId("round-qr").evaluate((el) => {
    const out: string[] = [];
    for (let node = el.parentElement; node && node.getAttribute("data-testid") !== "send-status"; node = node.parentElement) out.push(getComputedStyle(node).borderTopWidth);
    return out;
  });
  expect(edges.filter((w) => w !== "0px")).toEqual([]);
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("a sent list's page: no eyebrows, boxes or caption in the preview, intro, grid and done views; the cards view keeps its header; Report is a muted link at the end; Skip / Keep is one 44 px choice", async ({ browser }) => {
  test.setTimeout(240_000);
  const { alex, path } = await alexSends(browser, "Friday night?");
  const sender = alex.user.displayName;
  const sam = await newPage(browser);
  await sam.page.goto(path);
  const preview = sam.page.getByTestId("pick-preview");
  await expect(preview).toContainText(`${sender} sent you “Noir” · 4 films`);
  await expect(preview.getByRole("heading", { name: new RegExp(`${sender} sent you`) })).toBeVisible();
  await expect(preview).not.toContainText(/^sent to you$/im);
  expect(await styleOf(sam.page, "pick-preview", "border-top-width")).toBe("0px");
  // No caption under Sign in to pick.
  await expect(preview).not.toContainText("Sign in or create an account to go through it");
  await expect(sam.page.getByTestId("pick-report")).toHaveCount(0);
  await expectFits(sam.page);
  await sam.page.setViewportSize({ width: 320, height: 640 });
  await expectFits(sam.page);
  await sam.page.setViewportSize({ width: 1280, height: 860 });

  await register(sam.page, uniqueUser("sam"), { redirect: path });
  const intro = sam.page.getByTestId("pick-intro");
  await expect(intro).toContainText(`${sender} sent you “Noir”`);
  await expect(intro).not.toContainText(/^sent to you$/im);
  expect(await styleOf(sam.page, "pick-intro", "border-top-width")).toBe("0px");
  // Report: a muted Quiet link at the end, 44 px, with no fill and no edge, below the way in.
  const report = sam.page.getByTestId("pick-report");
  const reportBox = (await report.boundingBox())!;
  expect(reportBox.height).toBe(44);
  expect(reportBox.y).toBeGreaterThan((await sam.page.getByTestId("pick-start").boundingBox())!.y);
  expect(await styleOf(sam.page, "pick-report", "background-color")).toBe("rgba(0, 0, 0, 0)");
  expect(await styleOf(sam.page, "pick-report", "border-top-width")).toBe("0px");
  const muted = await intro.getByText(/^Keep the films you'd watch/).evaluate((el) => getComputedStyle(el).color);
  expect(await report.getByText("Report").evaluate((el) => getComputedStyle(el).color)).toBe(muted);
  await expectFits(sam.page);

  await sam.page.getByTestId("pick-start").click();
  await expect(sam.page.getByTestId("pick-progress")).toHaveText("0 of 4");
  // The cards view keeps its header, eyebrow and all (it is frozen).
  await expect(sam.page.getByText(`${sender} sent you`, { exact: true })).toBeVisible();
  await showGrid(sam.page);
  await expect(sam.page.getByTestId("pick-grid")).toBeVisible();
  await expect(sam.page.getByText(`${sender} sent you`, { exact: true })).toHaveCount(0);
  // Each film's Skip / Keep is one two-way choice, 44 px high.
  const choice = sam.page.getByTestId(`pick-choice-${DARK_KNIGHT}`);
  expect((await choice.boundingBox())!.height).toBe(44);
  await expect(choice).toHaveAttribute("role", "radiogroup");
  await expect(choice.getByRole("radio")).toHaveCount(2);
  for (const key of ["skip", "keep"]) expect((await sam.page.getByTestId(`pick-${key}-${DARK_KNIGHT}`).boundingBox())!.height).toBe(44);
  await expectFits(sam.page);
  await sam.page.setViewportSize({ width: 320, height: 640 });
  await expectFits(sam.page);
  await sam.page.setViewportSize({ width: 1280, height: 860 });
  await sam.page.getByTestId(`pick-keep-${DARK_KNIGHT}`).click();
  await expect(sam.page.getByTestId(`pick-keep-${DARK_KNIGHT}`)).toHaveAttribute("aria-checked", "true");
  await expect(sam.page.getByTestId(`pick-skip-${DARK_KNIGHT}`)).toHaveAttribute("aria-checked", "false");

  await finishNow(sam.page);
  const done = sam.page.getByTestId("pick-done");
  await expect(done).toContainText("You kept 1 film");
  await expect(done).not.toContainText(`${sender}’s “Noir”`);
  expect(await styleOf(sam.page, "pick-done", "border-top-width")).toBe("0px");
  await expectFits(sam.page);
  await sam.page.setViewportSize({ width: 320, height: 640 });
  await expectFits(sam.page);
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("someone with only collections sees one line, not 'No lists yet', above Collections", async ({ browser }) => {
  test.setTimeout(240_000);
  const { alex, path } = await alexSends(browser);
  const sam = await startsPicking(browser, path);
  const name = `${alex.user.displayName} & ${sam.user.displayName}`;
  await decideAll(sam.page, [DARK_KNIGHT], name);
  // Sam deletes the Watchlist, the only list of Sam's own.
  await sam.page.goto("/lists");
  await sam.page.getByTestId("list-card-Watchlist").click();
  await askToDeleteList(sam.page);
  await sam.page.getByTestId("confirm-dialog-confirm").click();
  await expect(sam.page).toHaveURL(/\/lists$/);
  await expect(sam.page.getByTestId("my-lists-count")).toHaveText("0 lists");
  await expect(sam.page.getByTestId("list-card-Watchlist")).toHaveCount(0);
  await expect(sam.page.getByText("No lists yet")).toHaveCount(0);
  const line = sam.page.getByTestId("no-own-lists");
  await expect(line).toHaveText("No lists of your own yet.");
  await expect(sam.page.getByTestId("collections-section").getByTestId(`list-card-${name}`)).toBeVisible();
  const [lineBox, sectionBox] = [(await line.boundingBox())!, (await sam.page.getByTestId("collections-section").boundingBox())!];
  expect(lineBox.y).toBeLessThan(sectionBox.y);
  // New list stays in the header.
  await expect(sam.page.getByTestId("create-list")).toBeVisible();
  await Promise.all([alex.context.close(), sam.context.close()]);
});

test("at 320 px: a collection, the Send sheet and Alex's page for a link fit", async ({ browser }) => {
  test.setTimeout(240_000);
  const { alex, path } = await alexSends(browser);
  await alex.page.setViewportSize({ width: 320, height: 640 });
  await alex.page.goto("/lists");
  await alex.page.getByTestId("list-card-Noir").click();
  await expect(alex.page.getByTestId("list-item-27205")).toBeVisible();
  await expectFits(alex.page);
  await alex.page.getByTestId("send-list").click();
  await expect(alex.page.getByTestId("send-sheet")).toContainText("Anyone who opens the link");
  await expectFits(alex.page);
  await alex.page.getByTestId("send-create").click();
  await expect(alex.page.getByTestId("send-link")).toBeVisible();
  await expectFits(alex.page);
  await alex.page.getByTestId("send-done").click();
  await alex.page.goto(path);
  await expect(alex.page.getByTestId("send-status")).toBeVisible();
  await expectFits(alex.page);

  const sam = await startsPicking(browser, path);
  await sam.page.setViewportSize({ width: 320, height: 640 });
  const name = `${alex.user.displayName} & ${sam.user.displayName}`;
  await decideAll(sam.page, [DARK_KNIGHT], name);
  await sam.page.goto("/lists");
  await sam.page.getByTestId("collections-section").getByTestId(`list-card-${name}`).click();
  await expect(sam.page.getByTestId("collection-from")).toBeVisible();
  await expectFits(sam.page);
  await Promise.all([alex.context.close(), sam.context.close()]);
});
