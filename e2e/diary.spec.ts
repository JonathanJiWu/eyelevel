import type { Locator, Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import {
  addToLists,
  buttonLook,
  createList,
  DANGER_FILLS,
  expect,
  expectFits,
  expectOneCentreLine,
  expectQuietDanger,
  filmRating,
  newUserPage,
  test,
  toast,
  trackErrors,
  visible,
  type TestUser,
} from "./helpers";

const INCEPTION = 27205;
const INTERSTELLAR = 157336;
const MATRIX = 603;
const PARASITE = 496243;

type Person = { page: Page; user: TestUser };

/** `a` sends `b` a friend request and `b` accepts it. */
async function befriend(a: Person, b: Person) {
  await a.page.goto("/friends?view=people");
  await a.page.getByTestId("people-search").fill(b.user.username);
  const row = a.page.getByTestId("people-results").getByTestId(`user-row-${b.user.username}`);
  await row.getByRole("button", { name: "Add friend" }).click();
  await expect(row.getByRole("button", { name: "Cancel request" })).toBeVisible();
  await b.page.goto("/friends?view=people");
  await b.page.getByTestId("incoming-requests").getByTestId(`user-row-${a.user.username}`).getByRole("button", { name: "Accept" }).click();
  await expect(b.page.getByTestId("friends-list")).toContainText(a.user.displayName);
}

/** Opens the "Log a film" sheet from the film's page. */
async function openLog(page: Page, movieId: number) {
  await page.goto(`/movie/${movieId}`);
  await page.getByTestId("log-film").click();
  const sheet = page.getByTestId("log-sheet");
  await expect(sheet).toBeVisible();
  return sheet;
}

/** A muted Quiet button: words (and an icon) in the muted colour, no fill and no edge, and a 44 px box. */
async function expectMutedQuiet(page: Page, button: Locator, muted: string) {
  await page.mouse.move(0, 0);
  const box = (await button.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
  const look = await button.evaluate((el) => {
    const style = getComputedStyle(el);
    const inner = el.querySelector("*");
    return { fill: style.backgroundColor, edge: style.borderTopWidth, ink: inner ? getComputedStyle(inner).color : "" };
  });
  expect(look.fill).toBe("rgba(0, 0, 0, 0)");
  expect(look.edge).toBe("0px");
  expect(look.ink).toBe(muted);
}

const csv = (...lines: string[]) => lines.join("\n") + "\n";

test("a friend's run of adds to one list reads 'Sam added 3 films to Favourites'; names are underlined only on hover and focus", async ({ browser }) => {
  test.setTimeout(240_000);
  const alice = await newUserPage(browser, "alice");
  const bob = await newUserPage(browser, "bob");
  await befriend(alice, bob);
  await createList(bob.page, "Favourites", "friends");
  for (const id of [INCEPTION, INTERSTELLAR, MATRIX]) await addToLists(bob.page, id, ["Favourites"]);

  await alice.page.goto("/friends?view=activity");
  const run = alice.page.getByTestId("friend-feed").getByTestId("feed-listed-run");
  await expect(run).toContainText(`${bob.user.displayName} added 3 films to Favourites`);
  await expect(alice.page.getByTestId("friend-feed").locator('[data-testid^="feed-listed-"]')).toHaveCount(1);
  await expect(run.getByRole("link", { name: "Favourites" })).toHaveAttribute("href", /\/shared\//);

  const name = run.getByRole("link", { name: bob.user.displayName });
  const underline = () => name.evaluate((el) => getComputedStyle(el).textDecorationLine);
  expect(await underline()).toBe("none");
  await name.hover();
  await expect.poll(underline).toBe("underline");
  await alice.page.mouse.move(0, 0);
  await expect.poll(underline).toBe("none");
  await name.focus();
  await alice.page.keyboard.press("Tab");
  await alice.page.keyboard.press("Shift+Tab");
  await expect.poll(underline).toBe("underline");
  await Promise.all([alice.context.close(), bob.context.close()]);
});

test("diary: log a viewing with a date, half stars, a heart and a review; edit and delete it", async ({ browser }) => {
  test.setTimeout(150_000);
  const { context, page } = await newUserPage(browser, "dina");
  const errors = trackErrors(page);

  const sheet = await openLog(page, INCEPTION);
  await sheet.getByTestId("log-date").fill("2025-11-20");
  await sheet.getByTestId("log-rate-4.5").click();
  await sheet.getByTestId("log-like").click();
  await sheet.getByTestId("log-review").fill("Dreams inside dreams.\n\nAnd the top keeps spinning.");
  await sheet.getByTestId("log-spoilers").click();
  await sheet.getByTestId("log-tags").fill("cinema, IMAX, cinema");
  await sheet.getByTestId("log-save").click();
  await expect(toast(page)).toContainText("Logged “Inception”");

  // Logging rates, likes and marks the film watched; the log is on its page.
  await expect(filmRating(page)).toHaveAttribute("aria-valuenow", "4.5");
  await expect(page.getByTestId("like-film")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("toggle-watched")).toHaveText(/Watched/);
  const myLogs = page.getByTestId("my-film-logs");
  await expect(myLogs.getByRole("heading", { name: "Your diary" })).toBeVisible();
  await expect(myLogs).toContainText("1 log");
  await expect(myLogs).toContainText("20 Nov 2025");
  await expect(myLogs).toContainText("Contains spoilers.");

  // The entry page: spoilers stay hidden until asked for.
  await myLogs.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/log\/[^/]+\/[^/]+$/);
  await expect(page.getByTestId("entry-title")).toContainText("Inception");
  await expect(page.getByTestId("entry-rating")).toHaveText("★★★★½");
  await expect(page.getByTestId("entry-date")).toContainText("Watched");
  await expect(page.getByTestId("entry-date")).toContainText("2025");
  await expect(page.getByTestId("entry-review")).not.toContainText("top keeps spinning");
  await page.getByTestId("show-spoilers").click();
  await expect(page.getByTestId("entry-review")).toContainText("And the top keeps spinning.");
  await expect(page.getByTestId("diary-entry")).toContainText("cinema");
  await expect(page.getByTestId("diary-entry")).toContainText("imax");
  await expect(page.getByTestId("entry-likes")).toHaveText("No likes yet");

  // Edit: a rewatch with a new rating and no spoilers, only for me.
  await page.getByTestId("edit-entry").click();
  const edit = page.getByTestId("log-sheet");
  await expect(edit).toBeVisible();
  await expect(edit.getByTestId("log-review")).toHaveValue("Dreams inside dreams.\n\nAnd the top keeps spinning.");
  await edit.getByTestId("log-rewatch").click();
  await edit.getByTestId("log-rate-3").click();
  await edit.getByTestId("log-spoilers").click();
  await edit.getByTestId("log-visibility").getByRole("tab", { name: "Only me" }).click();
  await edit.getByTestId("log-save").click();
  await expect(toast(page)).toContainText("Log updated");
  await expect(page.getByTestId("entry-rating")).toHaveText("★★★");
  await expect(page.getByTestId("entry-date")).toContainText("Rewatched");
  await expect(page.getByTestId("entry-review")).toContainText("And the top keeps spinning.");
  await expect(page.getByText("Only you can see this log.")).toBeVisible();

  // A second viewing, logged today; the diary lists both, newest first.
  const again = await openLog(page, INTERSTELLAR);
  await again.getByTestId("log-today").click();
  await again.getByTestId("log-rate-5").click();
  await again.getByTestId("log-save").click();
  await expect(toast(page)).toContainText("Logged “Interstellar”");
  await page.goto("/profile");
  await page.getByTestId("open-diary").click();
  await expect(page.getByTestId("diary-page")).toBeVisible();
  await expect(page.getByTestId("diary-page")).toContainText("Interstellar");
  await expect(page.getByTestId("diary-count")).toContainText("2");
  const diary = page.getByTestId("diary-page");
  const order = await diary.getByTestId(/^diary-row-/).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  expect(order).toEqual(["Interstellar, watched Today", "Inception, watched 20 Nov 2025"]);
  await diary.getByRole("tab", { name: /Reviews/ }).click();
  await expect(diary).toContainText("And the top keeps spinning.");

  // Delete (with confirmation): the film stays watched and rated.
  await diary.getByRole("tab", { name: "Diary" }).click();
  await diary.getByRole("link", { name: "Inception, watched 20 Nov 2025" }).click();
  await page.getByTestId("edit-entry").click();
  // The way into the delete is Quiet in the danger tone; the confirmation's Delete is the Main danger button.
  await expectQuietDanger(page.getByTestId("log-delete"));
  await page.getByTestId("log-delete").click();
  await expect(page.getByTestId("confirm-dialog")).toContainText("Delete this log?");
  expect(DANGER_FILLS).toContain((await buttonLook(page.getByTestId("confirm-dialog-confirm"))).fill);
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(toast(page)).toContainText("Log deleted");
  await page.goto(`/movie/${INCEPTION}`);
  await expect(page.getByTestId("movie-title")).toHaveText("Inception");
  await expect(page.getByTestId("my-film-logs")).toHaveCount(0);
  await expect(filmRating(page)).toHaveAttribute("aria-valuenow", "3");
  await expect(page.getByTestId("toggle-watched")).toHaveText(/Watched/);

  // The activity log tells the story.
  await page.goto("/profile");
  await expect(page.getByTestId("activity")).toContainText("Logged Interstellar ★★★★★");
  expect(errors).toEqual([]);
  await context.close();
});

test("at 360 px the Edit log sheet's footer keeps Delete, Cancel and Save changes on the screen, on two lines", async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page } = await newUserPage(browser, "footer360");
  const sheet = await openLog(page, INCEPTION);
  await sheet.getByTestId("log-save").click();
  await expect(toast(page)).toContainText("Logged");
  await page.getByTestId("my-film-logs").getByRole("link").first().click();
  await expect(page).toHaveURL(/\/log\/[^/]+\/[^/]+$/);
  await page.setViewportSize({ width: 360, height: 760 });
  await page.getByTestId("edit-entry").click();
  const edit = page.getByTestId("log-sheet");
  await expect(edit).toBeVisible();
  // Together they're wider than the 328 px a 360 px phone leaves: the footer wraps instead of pushing Delete off the left.
  for (const id of ["log-delete", "log-cancel", "log-save"]) {
    const box = (await edit.getByTestId(id).boundingBox())!;
    expect(box.x, `${id}'s left edge`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${id}'s right edge`).toBeLessThanOrEqual(360);
  }
  await expectFits(page);
  await context.close();
});

test("the comment box empties as a comment posts, keeps what's typed meanwhile, and gets a refused comment back", async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page } = await newUserPage(browser, "slowpost");
  const errors = trackErrors(page);
  const sheet = await openLog(page, INCEPTION);
  await sheet.getByTestId("log-save").click();
  await expect(toast(page)).toContainText("Logged");
  await page.getByTestId("my-film-logs").getByRole("link").first().click();
  await expect(page).toHaveURL(/\/log\/[^/]+\/[^/]+$/);
  const input = page.getByTestId("comment-input");
  const post = page.getByTestId("comment-post");
  // A slow network for writes: the comment shows at once, but reaches the server 1.5 s later.
  const writes = "**/google.firestore.v1.Firestore/Write/channel**";
  await page.route(writes, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await input.fill("First.");
  await post.click();
  // Empty while it's still posting, so what's typed next is a new comment.
  await expect(input).toHaveValue("");
  await expect(post).toHaveAttribute("aria-busy", "true");
  const next = "Second, typed while the first posts.";
  await input.fill(next);
  await expect(post).toHaveAttribute("aria-busy", "true");
  await expect(post).toHaveAttribute("aria-busy", "false");
  await expect(input).toHaveValue(next);
  await page.unroute(writes);
  // A comment the word filter refuses isn't posted: it comes back to the box to reword.
  const refused = "What a retard.";
  await input.fill(refused);
  await post.click();
  await expect(toast(page)).toContainText("Please reword this");
  await expect(input).toHaveValue(refused);
  expect(errors).toEqual([]);
  await context.close();
});

test("an empty diary shows only its empty state, with Import your history (open-import), and the title is a heading", async ({ browser }) => {
  const { context, page } = await newUserPage(browser, "empty");
  await page.goto("/profile");
  await page.getByTestId("open-diary").click();
  await expect(page.getByTestId("diary-empty")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your diary", level: 1 })).toBeVisible();
  // No counts, ratings, tabs or second Import button while there is nothing.
  for (const id of ["diary-count", "rating-spread", "diary-views"]) await expect(page.getByTestId(id), id).toHaveCount(0);
  const open = page.getByTestId("open-import");
  await expect(open).toHaveCount(1);
  await expect(open).toHaveText("Import your history");
  await page.setViewportSize({ width: 320, height: 700 });
  await expectFits(page);
  await open.click();
  await expect(page.getByTestId("import-wizard")).toBeVisible();
  // Import: the privacy note is muted sans (not the mono caption), and the page fits 320 px.
  const note = page.getByTestId("import-privacy-note");
  await expect(note).toContainText("Your files are read in this browser");
  const [noteStyle, mutedStyle] = await Promise.all([
    note.evaluate((el) => ({ font: getComputedStyle(el).fontFamily, color: getComputedStyle(el).color })),
    page.getByText("Bring your diary, ratings").evaluate((el) => ({ font: getComputedStyle(el).fontFamily, color: getComputedStyle(el).color })),
  ]);
  expect(noteStyle).toEqual(mutedStyle);
  expect(noteStyle.font).not.toMatch(/Courier/i);
  await expect(page.getByRole("heading", { name: "Import your film history" })).toBeVisible();
  await expectFits(page);
  await context.close();
});

test("a diary with entries shows Import in its header, plus the counts and tabs", async ({ browser }) => {
  const { context, page } = await newUserPage(browser, "filled");
  const sheet = await openLog(page, MATRIX);
  await sheet.getByTestId("log-save").click();
  await expect(toast(page)).toContainText("Logged");
  await page.goto("/profile");
  await page.getByTestId("open-diary").click();
  await expect(page.getByTestId("diary-count")).toBeVisible();
  await expect(page.getByTestId("diary-views")).toBeVisible();
  await expect(page.getByTestId("open-import")).toHaveCount(1);
  await expect(page.getByTestId("open-import")).toContainText("Import");
  await expect(page.getByTestId("open-import")).not.toContainText("Import your history");
  await page.setViewportSize({ width: 320, height: 700 });
  await expectFits(page);
  await context.close();
});

test("friends: the feed shows friends' logs, with likes and comments going back to the owner", async ({ browser }) => {
  test.setTimeout(180_000);
  const alice = await newUserPage(browser, "alice");
  const bob = await newUserPage(browser, "bob");
  await befriend(alice, bob);

  // Alice reviews Inception for friends, and logs Interstellar only for herself.
  const sheet = await openLog(alice.page, INCEPTION);
  await sheet.getByTestId("log-rate-4.5").click();
  await sheet.getByTestId("log-like").click();
  await sheet.getByTestId("log-review").fill("A heist inside a dream. Loved every minute.");
  await sheet.getByTestId("log-save").click();
  await expect(toast(alice.page)).toContainText("Logged “Inception”");
  const secret = await openLog(alice.page, INTERSTELLAR);
  await secret.getByTestId("log-visibility").getByRole("tab", { name: "Only me" }).click();
  await secret.getByTestId("log-save").click();
  await expect(toast(alice.page)).toContainText("Logged “Interstellar”");

  // Bob's friends tab opens on their activity.
  await bob.page.goto("/friends");
  await expect(bob.page.getByTestId("friends-views").getByRole("tab", { name: "Activity" })).toHaveAttribute("aria-selected", "true");
  const item = bob.page.getByTestId(`feed-log-${INCEPTION}`);
  await expect(item).toContainText(`${alice.user.displayName} reviewed Inception`);
  await expect(item).toContainText("A heist inside a dream. Loved every minute.");
  await expect(item).toContainText("★★★★½");
  await expect(bob.page.getByTestId(`feed-log-${INTERSTELLAR}`)).toHaveCount(0);

  // He likes it and replies.
  await item.getByRole("link", { name: "Read and reply" }).click();
  await expect(bob.page.getByTestId("diary-entry")).toContainText(`${alice.user.displayName}’s diary`);
  // The log's title is a heading, and Report review is a muted Quiet button, 44 px high.
  const mutedInk = await bob.page.getByTestId("entry-likes").evaluate((el) => getComputedStyle(el).color);
  await expectMutedQuiet(bob.page, bob.page.getByTestId("report-review"), mutedInk);
  await expect(bob.page.getByTestId("report-review")).toHaveAccessibleName("Report review");
  await bob.page.getByTestId("like-entry").click();
  await expect(bob.page.getByTestId("entry-likes")).toHaveText("Liked by you");
  await bob.page.getByTestId("comment-input").fill("The hallway fight!");
  await bob.page.getByTestId("comment-post").click();
  await expect(bob.page.getByTestId("entry-comments")).toContainText("1 comment");
  await expect(bob.page.getByTestId("entry-comments")).toContainText("The hallway fight!");
  await expect(bob.page.getByTestId("comment-input")).toHaveValue("");

  // The film's page shows friends' reviews.
  await bob.page.goto(`/movie/${INCEPTION}`);
  await expect(bob.page.getByTestId("friend-reviews")).toContainText(alice.user.displayName);
  await expect(bob.page.getByTestId("friend-reviews")).toContainText("A heist inside a dream.");
  // Her private log can't be opened.
  await bob.page.goto(`/movie/${INTERSTELLAR}`);
  await expect(bob.page.getByTestId("movie-title")).toHaveText("Interstellar");
  await expect(bob.page.getByTestId("friend-reviews")).toHaveCount(0);

  // Alice sees the like and the comment come in.
  await alice.page.goto("/friends?view=incoming");
  const incoming = alice.page.getByTestId("incoming");
  await expect(incoming.getByTestId("incoming-like")).toContainText(`${bob.user.displayName} liked your log of Inception`);
  await expect(incoming.getByTestId("incoming-comment")).toContainText("“The hallway fight!”");
  await incoming.getByTestId("incoming-comment").getByRole("link", { name: "Inception" }).click();
  await expect(alice.page.getByTestId("entry-likes")).toHaveText(`Liked by ${bob.user.displayName}`);
  await alice.page.getByTestId("comment-input").fill("Right?!");
  await alice.page.getByTestId("comment-post").click();
  await expect(alice.page.getByTestId("entry-comments")).toContainText("2 comments");
  // The flag beside Bob's comment is muted Quiet too.
  const aliceMuted = await alice.page.getByTestId("entry-likes").evaluate((el) => getComputedStyle(el).color);
  await expectMutedQuiet(alice.page, alice.page.getByTestId(/^comment-report-/).first(), aliceMuted);
  await alice.page.setViewportSize({ width: 320, height: 700 });
  await expectFits(alice.page);

  // Bob can read Alice's diary, without the private log.
  await bob.page.goto("/friends?view=people");
  await bob.page.getByTestId("friends-list").getByRole("link", { name: new RegExp(alice.user.displayName) }).click();
  await bob.page.getByTestId("friend-diary-open").click();
  await expect(bob.page.getByTestId("diary-page")).toContainText("Inception");
  await expect(bob.page.getByTestId("diary-page")).not.toContainText("Interstellar");
  await expect(bob.page.getByTestId("diary-count")).toContainText("1");

  await Promise.all([alice.context.close(), bob.context.close()]);
});

test("import: a Letterboxd export fills the diary, ratings, likes and lists, once", async ({ browser }) => {
  test.setTimeout(150_000);
  const { context, page } = await newUserPage(browser, "lena");
  const errors = trackErrors(page);
  const diaryRows = [
    "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date",
    '2024-03-02,Inception,2010,https://boxd.it/e1,4.5,,"cinema, imax",2024-03-01',
    "2024-05-10,The Matrix,1999,https://boxd.it/e2,5,Yes,,2024-05-09",
    "2024-06-01,A Film Nobody Made,1901,https://boxd.it/e3,3,,,2024-06-01",
  ];
  const files = {
    "profile.csv": strToU8(csv("Date Joined,Username,Given Name,Family Name,Email Address,Location,Website,Bio,Pronoun,Favorite Films", "2020-01-01,lena,,,,,,,,")),
    "diary.csv": strToU8(csv(...diaryRows)),
    "reviews.csv": strToU8(
      csv(
        "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date",
        '2024-03-02,Inception,2010,https://boxd.it/e1,4.5,,"Totems, kicks and<br />a spinning top.","cinema, imax",2024-03-01',
      ),
    ),
    "ratings.csv": strToU8(csv("Date,Name,Year,Letterboxd URI,Rating", "2024-05-10,The Matrix,1999,https://boxd.it/f1,5", "2024-07-01,Parasite,2019,https://boxd.it/f2,4")),
    "watched.csv": strToU8(csv("Date,Name,Year,Letterboxd URI", "2024-07-01,Parasite,2019,https://boxd.it/f2")),
    "watchlist.csv": strToU8(csv("Date,Name,Year,Letterboxd URI", "2024-08-01,Interstellar,2014,https://boxd.it/f3", "2024-08-02,Amélie,2001,https://boxd.it/f4")),
    "likes/films.csv": strToU8(csv("Date,Name,Year,Letterboxd URI", "2024-05-10,The Matrix,1999,https://boxd.it/f1")),
    "lists/mind-benders.csv": strToU8(
      csv(
        "Letterboxd list export v7",
        "Date,Name,Tags,URL,Description",
        "2024-09-01,Mind benders,,https://letterboxd.com/lena/list/mind-benders/,Films that fold in on themselves",
        "",
        "Position,Name,Year,URL,Description",
        "1,Inception,2010,https://boxd.it/f5,",
        "2,The Matrix,1999,https://boxd.it/f6,",
      ),
    ),
  };
  const file = { name: "letterboxd-lena-2026-12-13-utc.zip", mimeType: "application/zip", buffer: Buffer.from(zipSync(files)) };
  // A later export, with one more viewing.
  const later = zipSync({ ...files, "diary.csv": strToU8(csv(...diaryRows, "2024-07-02,Parasite,2019,https://boxd.it/e4,4,,,2024-07-01")) });
  const laterFile = { name: "letterboxd-lena-2027-01-13-utc.zip", mimeType: "application/zip", buffer: Buffer.from(later) };

  // Import lives on the diary page, one step from the profile's Diary row.
  await page.goto("/profile");
  await page.getByTestId("open-diary").click();
  await page.getByTestId("open-import").click();
  await expect(page.getByTestId("import-wizard")).toBeVisible();
  await page.getByTestId("import-file").setInputFiles(file);

  const preview = page.getByTestId("import-preview");
  await expect(preview).toBeVisible();
  await expect(preview).toContainText("From Letterboxd");
  await expect(preview).toContainText("Diary · 3 entries");
  await expect(preview).toContainText("Watchlist · 2 films");
  await expect(preview).toContainText("Mind benders (2)");
  // New accounts start with an empty "Watchlist": the watchlist goes into it.
  await expect(preview).toContainText("Into your list “Watchlist”");
  await expect(page.getByTestId("import-not-found")).toContainText("A Film Nobody Made (1901)");
  // Import (Main, 48) and Choose other files (Secondary, 44) sit on one centre line.
  await expectOneCentreLine(page.getByTestId("import-save"), page.getByTestId("import-restart"));
  await page.getByTestId("import-save").click();

  const done = page.getByTestId("import-done");
  await expect(done).toBeVisible();
  await expect(done).toContainText("Imported from Letterboxd");
  await expect(done).toContainText("2 diary entries added");
  await expect(done).toContainText("5 films added or updated");
  await expect(done).toContainText("1 new list: Mind benders");
  await expect(done).toContainText("2 films added to “Watchlist”");
  await expect(done).toContainText("1 film wasn’t found and was left out.");
  await expectOneCentreLine(page.getByTestId("import-open-diary"), page.getByTestId("import-open-lists"), page.getByTestId("import-again"));

  // The diary, with the review joined to its viewing.
  await page.getByTestId("import-open-diary").click();
  // (The diary opened to reach Import is still in the stack, under this one.)
  await expect(visible(page.getByTestId("diary-count"))).toContainText("2");
  const diary = visible(page.getByTestId("diary-page"));
  await expect(diary.getByRole("link", { name: "The Matrix, watched 9 May 2024" })).toBeVisible();
  await diary.getByRole("link", { name: "Inception, watched 1 Mar 2024" }).click();
  await expect(page.getByTestId("entry-review")).toContainText("Totems, kicks and");
  await expect(page.getByTestId("entry-rating")).toHaveText("★★★★½");
  await expect(page.getByTestId("diary-entry")).toContainText("Imported from Letterboxd");
  await expect(page.getByTestId("diary-entry")).toContainText("imax");

  // Ratings, likes, watched films and lists.
  await page.goto(`/movie/${MATRIX}`);
  await expect(filmRating(page)).toHaveAttribute("aria-valuenow", "5");
  await expect(page.getByTestId("like-film")).toHaveAttribute("aria-checked", "true");
  await page.goto(`/movie/${PARASITE}`);
  await expect(filmRating(page)).toHaveAttribute("aria-valuenow", "4");
  await expect(page.getByTestId("toggle-watched")).toHaveText(/Watched/);
  await page.goto("/lists");
  await expect(page.getByTestId("list-card-Watchlist")).toContainText("2 movies");
  await expect(page.getByTestId("list-card-Mind benders")).toContainText("2 movies");
  await page.getByTestId("list-card-Mind benders").click();
  await expect(page.getByTestId(`list-item-${MATRIX}`)).toBeVisible();
  const order = await page.getByTestId(/^list-item-/).evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  expect(order).toEqual([`list-item-${INCEPTION}`, `list-item-${MATRIX}`]);

  // Importing the same export again adds nothing twice…
  await page.goto("/import");
  await page.getByTestId("import-file").setInputFiles(file);
  const summary = page.getByTestId("import-summary");
  await expect(summary).toContainText("Nothing new to import.");
  await expect(summary).toContainText("2 diary entries were imported before and won’t be added again.");
  await expect(preview).toContainText("Into your list “Watchlist”");
  await expect(page.getByTestId("import-save")).toBeDisabled();
  // …and a later export adds only what's new.
  await page.getByTestId("import-restart").click();
  await page.getByTestId("import-file").setInputFiles(laterFile);
  await expect(summary).toContainText("1 diary entry");
  await expect(summary).toContainText("2 diary entries were imported before and won’t be added again.");
  await page.getByTestId("import-save").click();
  await expect(page.getByTestId("import-done")).toContainText("1 diary entry added");
  await page.goto("/lists");
  await expect(page.getByTestId("list-card-Watchlist")).toContainText("2 movies");
  await expect(page.getByTestId("list-card-Mind benders")).toContainText("2 movies");
  await page.getByTestId("list-card-Watchlist").click();
  await expect(page.getByTestId(`list-item-${INTERSTELLAR}`)).toBeVisible();

  await page.goto("/profile");
  await expect(page.getByTestId("diary-card-counts")).toContainText("3 logs");
  await expect(page.getByTestId("activity")).toContainText("from Letterboxd");
  expect(errors).toEqual([]);
  await context.close();
});

test("import: IMDb ratings and a watchlist, leaving out TV", async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page } = await newUserPage(browser, "ivan");
  const header = "Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors";
  const ratings = csv(
    header,
    "tt0000603,8,2024-02-03,The Matrix,The Matrix,https://www.imdb.com/title/tt0000603/,Movie,8.7,136,1999,\"Action, Sci-Fi\",2000000,1999-03-31,Lana Wachowski",
    "tt0496243,7,2024-02-04,Parasite,Gisaengchung,https://www.imdb.com/title/tt0496243/,Movie,8.5,132,2019,Drama,900000,2019-05-30,Bong Joon Ho",
    "tt0903747,10,2024-02-05,Breaking Bad,Breaking Bad,https://www.imdb.com/title/tt0903747/,TV Series,9.5,49,2008,Drama,2000000,2008-01-20,",
  );
  const watchlist = csv(
    "Position,Const,Created,Modified,Description,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors,Your Rating,Date Rated",
    "1,tt0157336,2024-03-01,2024-03-01,,Interstellar,Interstellar,https://www.imdb.com/title/tt0157336/,Movie,8.7,169,2014,Sci-Fi,2000000,2014-11-05,Christopher Nolan,,",
  );

  await page.goto("/import");
  await page.getByTestId("import-source").getByRole("tab", { name: "IMDb" }).click();
  await expect(page.getByTestId("import-wizard")).toContainText("TV series and episodes are left out.");
  await page.getByTestId("import-file").setInputFiles([
    { name: "ratings.csv", mimeType: "text/csv", buffer: Buffer.from(ratings) },
    { name: "WATCHLIST.csv", mimeType: "text/csv", buffer: Buffer.from(watchlist) },
  ]);
  const preview = page.getByTestId("import-preview");
  await expect(preview).toContainText("From IMDb");
  await expect(preview).toContainText("Films · 2 films");
  await expect(page.getByTestId("import-skipped")).toContainText("Breaking Bad");
  // Only for me.
  await page.getByTestId("import-visibility").getByRole("tab", { name: "Only me" }).click();
  await page.getByTestId("import-save").click();
  await expect(page.getByTestId("import-done")).toContainText("Imported from IMDb");
  await expect(page.getByTestId("import-done")).toContainText("1 film added to “Watchlist”");

  // IMDb's 8/10 is four stars; 7/10 is three and a half.
  await page.goto(`/movie/${MATRIX}`);
  await expect(filmRating(page)).toHaveAttribute("aria-valuenow", "4");
  await page.goto(`/movie/${PARASITE}`);
  await expect(filmRating(page)).toHaveAttribute("aria-valuenow", "3.5");
  await page.goto("/lists");
  await expect(page.getByTestId("list-card-Watchlist")).toContainText("1 movie");
  await context.close();
});
