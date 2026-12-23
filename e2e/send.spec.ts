import type { Browser, Page } from "@playwright/test";
import { addToLists, createList, expect, lookupAccount, newPage, newUserPage, register, signIn, test, toast, trackErrors, uniqueUser } from "./helpers";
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
  await ana.context.close();
});

test("Stop sharing marks the send stopped in the Sent section", async ({ browser }) => {
  test.setTimeout(120_000);
  const ana = await newUserPage(browser, "stopper");
  await listWithFilms(ana.page, "Noir");
  await sendList(ana.page);
  await ana.page.getByTestId("send-done").click();
  const sent = ana.page.getByTestId("list-sends");
  await expect(sent).toContainText("Open");
  await sent.getByRole("button", { name: "Stop sharing" }).click();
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

/** The collection in the person's lists: named `name`, with exactly these films. */
async function expectCollection(page: Page, name: string, films: number[]) {
  await page.goto("/lists");
  const card = page.getByTestId(`list-card-${name}`);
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
  await sam.page.getByTestId("delete-list").click();
  await sam.page.getByTestId("confirm-dialog-confirm").click();
  await expect(toast(sam.page)).toContainText(`Deleted “${name}”`);
  await sam.page.goto(path);
  const done = sam.page.getByTestId("pick-done");
  await expect(done).toContainText("You kept 1 film");
  await expect(done).not.toContainText(name);
  await sam.page.getByTestId("pick-make-collection").click();
  await expect(done).toContainText(name);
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

test("a person Alex has blocked sees This link isn't available", async ({ browser }) => {
  test.setTimeout(180_000);
  const { alex, path } = await alexSends(browser);
  const sam = await newUserPage(browser, "sam");
  await sam.page.goto(path);
  await expect(sam.page.getByTestId("pick-start")).toBeVisible();

  const { localId } = await lookupAccount(sam.user.email);
  await alex.page.goto(`/user/${localId}`);
  await alex.page.getByTestId("user-block").click();
  await alex.page.getByTestId("confirm-dialog-confirm").click();
  await expect(toast(alex.page)).toContainText(`Blocked ${sam.user.displayName}`);

  await sam.page.reload();
  await expect(sam.page.getByTestId("pick-unavailable")).toContainText("This link isn't available");
  await expect(sam.page.getByTestId("pick-start")).toHaveCount(0);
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

  await sam.page.reload();
  await expect(sam.page.getByTestId("pick-unavailable")).toContainText("This link isn't available");
  await Promise.all([alex.context.close(), sam.context.close()]);
});
