import type { Page } from "@playwright/test";
import { addToLists, createList, expect, newPage, newUserPage, test } from "./helpers";

const INCEPTION = 27205;
const INTERSTELLAR = 157336;

/** A private list with two films in it, open on its page. Returns the page's path. */
async function listWithFilms(page: Page, name: string) {
  await createList(page, name, "private");
  const path = new URL(page.url()).pathname;
  await addToLists(page, INCEPTION, [name]);
  await addToLists(page, INTERSTELLAR, [name]);
  await page.goto(path);
  await expect(page.getByTestId(`list-item-${INCEPTION}`)).toBeVisible();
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
