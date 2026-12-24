import type { Page } from "@playwright/test";
import {
  addToLists,
  buttonLook,
  closeUserMenu,
  createList,
  expect,
  expectFits,
  expectOneCentreLine,
  filmRating,
  lookupAccount,
  newUserPage,
  openProfileSection,
  openUserMenu,
  test,
  toast,
  TRANSPARENT,
  visible,
  type TestUser,
} from "./helpers";

const INCEPTION = 27205;
const INTERSTELLAR = 157336;
const PARASITE = 496243;
const MATRIX = 603;

async function findPerson(page: Page, user: TestUser) {
  await page.goto("/friends?view=people");
  await page.getByTestId("people-search").fill(user.username);
  const row = page.getByTestId("people-results").getByTestId(`user-row-${user.username}`);
  await expect(row).toBeVisible();
  return row;
}

test("friends: requests, shared lists, privacy boundaries and watchlist comparison", async ({ browser }) => {
  test.setTimeout(240_000);
  const alice = await newUserPage(browser, "alice");
  const bob = await newUserPage(browser, "bob");
  const carol = await newUserPage(browser, "carol");

  // Alice: friends-visible Watchlist + a private list.
  await addToLists(alice.page, INCEPTION, ["Watchlist"]);
  await addToLists(alice.page, INTERSTELLAR, ["Watchlist"]);
  await createList(alice.page, "Secret", "private");
  await addToLists(alice.page, MATRIX, ["Secret"]);
  // Bob: overlapping interests.
  await addToLists(bob.page, INCEPTION, ["Watchlist"]);
  await addToLists(bob.page, PARASITE, ["Watchlist"]);

  // Before becoming friends, Bob can't see Alice's lists.
  const aliceRow = await findPerson(bob.page, alice.user);
  await aliceRow.getByRole("link").click();
  await expect(bob.page.getByTestId("not-friends-notice")).toBeVisible();

  // Alice finds Bob and sends a request; duplicates are impossible.
  const bobRow = await findPerson(alice.page, bob.user);
  await bobRow.getByRole("button", { name: "Add friend" }).click();
  await expect(toast(alice.page)).toContainText(`Friend request sent to ${bob.user.displayName}`);
  await expect(bobRow.getByRole("button", { name: "Cancel request" })).toBeVisible();
  await expect(bobRow.getByRole("button", { name: "Add friend" })).toHaveCount(0);

  // Bob sees the request (live) with a badge, and accepts it.
  await bob.page.goto("/friends?view=people");
  await expect(visible(bob.page.getByTestId("tab-friends"))).toHaveAttribute("aria-label", "Friends, 1 pending friend request");
  const request = bob.page.getByTestId("incoming-requests").getByTestId(`user-row-${alice.user.username}`);
  await request.getByRole("button", { name: "Accept" }).click();
  await expect(toast(bob.page)).toContainText(`You and ${alice.user.displayName} are now friends`);
  await expect(bob.page.getByTestId("friends-list")).toContainText(alice.user.displayName);
  // Alice's friends list updates in real time.
  await alice.page.goto("/friends?view=people");
  await expect(alice.page.getByTestId("friends-list")).toContainText(bob.user.displayName);
  await expect(alice.page.getByTestId("friends-list")).toContainText("1 film you both want");
  // Alice sees the match Bob will see: her private list counts on neither screen.
  await alice.page.getByTestId(`together-with-${bob.user.username}`).click();
  await expect(alice.page.getByTestId("match-score")).toHaveText("33% match");
  await alice.page.getByTestId("together-views").getByRole("tab", { name: /^Only you/ }).click();
  await expect(alice.page.getByTestId("together-results")).toContainText("Interstellar");
  await expect(alice.page.getByTestId("together-results")).not.toContainText("The Matrix");

  // Bob sees Alice's friends-visible list, never the private one.
  await bob.page.goto("/friends?view=people");
  await bob.page.getByTestId("friends-list").getByRole("link", { name: new RegExp(alice.user.displayName) }).click();
  await expect(bob.page.getByTestId("shared-list-Watchlist")).toBeVisible();
  await expect(bob.page.getByTestId("shared-list-Secret")).toHaveCount(0);
  await expect(bob.page.getByTestId("taste-match")).toContainText("33%");
  await bob.page.getByTestId("shared-list-Watchlist").click();
  await expect(bob.page.getByTestId("shared-list")).toContainText("Inception");
  await expect(bob.page.getByTestId("shared-list")).toContainText("Interstellar");
  await expect(bob.page.getByTestId("shared-list")).not.toContainText("The Matrix");
  // The owner's name links to their profile, and the taste match to Watch together.
  await bob.page.getByTestId("shared-list-owner").click();
  await expect(bob.page).toHaveURL(/\/user\/[^/]+$/);
  await visible(bob.page.getByTestId("taste-match-link")).click();
  await expect(bob.page).toHaveURL(/\/together\?with=/);
  await expect(visible(bob.page.getByTestId("match-score"))).toHaveText("33% match");

  // Movie page: "which friends have this".
  await bob.page.goto(`/movie/${INCEPTION}`);
  await expect(bob.page.getByTestId("friends-who-saved")).toContainText("1 friend has this");
  await expect(bob.page.getByTestId("friends-who-saved")).toContainText(alice.user.displayName);
  // Alice wants it too: plan it with her.
  await expect(bob.page.getByTestId("friends-saved-together")).toContainText(`Watch together with ${alice.user.displayName}`);
  await bob.page.getByTestId("friends-who-saved").getByRole("link", { name: alice.user.displayName }).click();
  await expect(bob.page).toHaveURL(/\/user\/[^/]+$/);
  await expect(visible(bob.page.getByTestId("user-profile"))).toContainText(alice.user.displayName);
  await bob.page.goto(`/movie/${INCEPTION}`);
  await bob.page.getByTestId("friends-saved-together").click();
  await expect(bob.page).toHaveURL(/\/together\?with=/);
  await expect(visible(bob.page.getByTestId("together-title"))).toHaveText(`You and ${alice.user.displayName}`);
  await bob.page.goto(`/movie/${MATRIX}`);
  await expect(bob.page.getByTestId("friends-who-saved")).toHaveCount(0);

  // Watch together, from the friends list: Alice's private list never counts.
  await bob.page.goto("/friends?view=people");
  await bob.page.getByTestId(`together-with-${alice.user.username}`).click();
  await expect(bob.page).toHaveURL(/\/together\?with=/);
  await expect(bob.page.getByTestId("match-score")).toHaveText("33% match");
  const results = bob.page.getByTestId("together-results");
  await expect(results).toContainText("Inception");
  await expect(results).not.toContainText("Parasite");
  await bob.page.getByRole("tab", { name: /^Only you/ }).click();
  await expect(results).toContainText("Parasite");
  await bob.page.getByRole("tab", { name: new RegExp(`^Only ${alice.user.displayName}`) }).click();
  await expect(results).toContainText("Interstellar");
  await expect(results).not.toContainText("The Matrix");

  // Ratings are shared only when allowed.
  await alice.page.goto(`/movie/${INTERSTELLAR}`);
  await alice.page.getByTestId("rate-5").click();
  await expect(filmRating(alice.page)).toHaveAttribute("aria-valuenow", "5");
  await bob.page.goto(`/movie/${INTERSTELLAR}`);
  await expect(bob.page.getByTestId("friends-who-saved")).toContainText("rated ★★★★★");
  await openProfileSection(alice.page, "privacy");
  await alice.page.getByTestId("toggle-share-ratings").click();
  await expect(toast(alice.page)).toContainText("Privacy settings saved");
  await bob.page.reload();
  await expect(bob.page.getByTestId("friends-who-saved")).toContainText(alice.user.displayName);
  await expect(bob.page.getByTestId("friends-who-saved")).not.toContainText("rated");

  // Making a list private removes it from what friends can see.
  await alice.page.goto("/lists");
  await alice.page.getByTestId("list-card-Watchlist").click();
  await alice.page.getByTestId("edit-list").click();
  await alice.page.getByTestId("visibility-private").click();
  await alice.page.getByTestId("list-editor-submit").click();
  await expect(alice.page.getByTestId("list-visibility")).toContainText("Private");
  await bob.page.goto(`/movie/${INCEPTION}`);
  await expect(bob.page.getByTestId("movie-title")).toHaveText("Inception");
  await expect(bob.page.getByTestId("friends-who-saved")).toHaveCount(0);

  // Carol: not discoverable -> not found by search.
  await openProfileSection(carol.page, "privacy");
  await carol.page.getByTestId("toggle-discoverable").click();
  await expect(toast(carol.page)).toContainText("Privacy settings saved");
  await alice.page.goto("/friends?view=people");
  await alice.page.getByTestId("people-search").fill(carol.user.username);
  await expect(alice.page.getByTestId("people-no-results")).toBeVisible();
  // Discoverable again, but not accepting requests.
  await carol.page.getByTestId("toggle-discoverable").click();
  await carol.page.getByTestId("toggle-requests").click();
  await expect(toast(carol.page)).toContainText("Privacy settings saved");
  const carolRow = await findPerson(alice.page, carol.user);
  await carolRow.getByRole("button", { name: "Add friend" }).click();
  await expect(toast(alice.page)).toContainText("isn't accepting friend requests");

  // Declining a request.
  await carol.page.getByTestId("toggle-requests").click();
  const bobForCarol = await findPerson(carol.page, bob.user);
  await bobForCarol.getByRole("button", { name: "Add friend" }).click();
  await expect(bobForCarol.getByRole("button", { name: "Cancel request" })).toBeVisible();
  await bob.page.goto("/friends?view=people");
  await bob.page.getByTestId("incoming-requests").getByRole("button", { name: "Decline" }).click();
  await expect(toast(bob.page)).toContainText("Request declined");
  await expect(bobForCarol.getByRole("button", { name: "Add friend" })).toBeVisible();

  // Removing a friend revokes access.
  const bobRow2 = await findPerson(alice.page, bob.user);
  await bobRow2.getByRole("button", { name: "Friends" }).click();
  await alice.page.getByTestId("confirm-dialog-confirm").click();
  await expect(toast(alice.page)).toContainText(`Removed ${bob.user.displayName} from your friends`);
  await bob.page.goto("/friends?view=people");
  await expect(bob.page.getByTestId("friends-list")).not.toContainText(alice.user.displayName);

  await Promise.all([alice.context.close(), bob.context.close(), carol.context.close()]);
});

type Person = Awaited<ReturnType<typeof newUserPage>>;

/** `a` sends `b` a friend request and `b` accepts it. */
async function befriend(a: Person, b: Person) {
  await findPerson(a.page, b.user).then((row) => row.getByRole("button", { name: "Add friend" }).click());
  await b.page.goto("/friends?view=people");
  await b.page.getByTestId("incoming-requests").getByTestId(`user-row-${a.user.username}`).getByRole("button", { name: "Accept" }).click();
  await expect(b.page.getByTestId("friends-list")).toContainText(a.user.displayName);
}

/** A section has no box: no edge and no fill on it, or on anything it sits in up to `within`. */
async function expectNoBox(page: Page, testID: string, within: string) {
  const boxes = await page.getByTestId(testID).evaluate((el, stop) => {
    const out: string[] = [];
    for (let node: HTMLElement | null = el as HTMLElement; node && node.getAttribute("data-testid") !== stop; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.borderTopWidth !== "0px" || style.backgroundColor !== "rgba(0, 0, 0, 0)") out.push(`${node.getAttribute("data-testid") ?? node.tagName}: ${style.borderTopWidth} ${style.backgroundColor}`);
    }
    return out;
  }, within);
  expect(boxes, `${testID} is boxed`).toEqual([]);
}

/** Where the element's top is on the page. */
const top = async (page: Page, testID: string) => (await visible(page.getByTestId(testID)).boundingBox())!.y;

test("the people view starts with Friend requests, then Friends, then one Add friends card, then Sent requests; No friends yet is a title only", async ({ browser }) => {
  test.setTimeout(240_000);
  const alice = await newUserPage(browser, "alice");
  const bob = await newUserPage(browser, "bob");
  const carol = await newUserPage(browser, "carol");
  const dan = await newUserPage(browser, "dan");

  // Nobody yet: the empty state is its title, and the Add friends card is there to act on.
  await alice.page.goto("/friends?view=people");
  const empty = alice.page.getByTestId("friends-list");
  await expect(empty).toContainText("No friends yet");
  await expect(empty).not.toContainText("Search for people above");
  await expect(empty).not.toContainText("Then find the films you both want to watch");
  await expect(alice.page.getByTestId("find-friends")).toBeVisible();
  // Find people, Add friends in person and Find friends you know are one card: Add friends.
  const card = alice.page.getByTestId("find-friends");
  await expect(card.getByRole("heading", { name: "Add friends" })).toBeVisible();
  for (const id of ["people-search", "invite-friends", "my-code", "nearby-open", "find-by-email", "in-person"]) await expect(card.getByTestId(id)).toBeVisible();
  await expect(alice.page.getByRole("heading", { name: /Find people|Add friends in person|Find friends you know/ })).toHaveCount(0);
  await expect(card.getByTestId("find-by-email")).toContainText("Email or contacts");

  await befriend(alice, bob);
  // In a row (search results, waiting requests, people nearby), Add friend and Accept are Secondary: a list of
  // people has no filled buttons. On a person's own page they're the Main.
  const secondary = { fill: TRANSPARENT, edge: "1px", height: 44 };
  const carolsAdd = (await findPerson(carol.page, alice.user)).getByRole("button", { name: "Add friend" });
  expect(await buttonLook(carolsAdd), "Add friend in a row").toMatchObject(secondary);
  await carolsAdd.click();
  await findPerson(alice.page, dan.user).then((row) => row.getByRole("button", { name: "Add friend" }).click());
  await expect(toast(alice.page)).toContainText(`Friend request sent to ${dan.user.displayName}`);

  await alice.page.goto("/friends?view=people");
  for (const id of ["incoming-requests", "friends-list", "find-friends", "outgoing-requests"]) await expect(alice.page.getByTestId(id)).toBeVisible();
  const order = [await top(alice.page, "incoming-requests"), await top(alice.page, "friends-list"), await top(alice.page, "find-friends"), await top(alice.page, "outgoing-requests")];
  expect(order, "Friend requests, Friends, Add friends, Sent requests").toEqual([...order].sort((a, b) => a - b));
  const request = alice.page.getByTestId("incoming-requests").getByTestId(`user-row-${carol.user.username}`);
  expect(await buttonLook(request.getByRole("button", { name: "Accept" })), "Accept in a row").toMatchObject(secondary);
  expect(await buttonLook(request.getByRole("button", { name: "Decline" })), "Decline in a row").toMatchObject(secondary);

  // On Carol's page, Accept is the Main (filled, 48 high), and keeps its test id.
  await request.getByRole("link").click();
  const accept = visible(alice.page.getByTestId("user-profile")).getByRole("button", { name: "Accept" });
  await expect(accept).toHaveAttribute("data-testid", /^accept-/);
  const main = await buttonLook(accept);
  expect(main.fill, "Accept on a profile is filled").not.toBe(TRANSPARENT);
  expect(main.height).toBe(48);
  // Decline (Secondary, 44) sits on Accept's (48) centre line.
  await expectOneCentreLine(accept, visible(alice.page.getByTestId("user-profile")).getByRole("button", { name: "Decline" }));
  // And on the page of someone you haven't asked yet, Add friend is.
  await (await findPerson(bob.page, dan.user)).getByRole("link").click();
  const add = visible(bob.page.getByTestId("user-profile")).getByRole("button", { name: "Add friend" });
  await expect(add).toHaveAttribute("data-testid", /^add-friend-/);
  const addLook = await buttonLook(add);
  expect(addLook.fill, "Add friend on a profile is filled").not.toBe(TRANSPARENT);
  expect(addLook.height).toBe(48);
  await Promise.all([alice, bob, carol, dan].map((p) => p.context.close()));
});

test("the view tabs scroll sideways on a 320 px phone instead of wrapping, and Friends, in all three views, fits", async ({ browser }) => {
  test.setTimeout(120_000);
  const alice = await newUserPage(browser, "tabs");
  const { page } = alice;
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/friends?view=people");
  const tabs = page.getByTestId("friends-views").getByRole("tab");
  await expect(tabs).toHaveCount(3);
  const centres = await tabs.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2));
  for (const y of centres) expect(Math.abs(y - centres[0]), "one line").toBeLessThan(2);
  expect(await page.getByTestId("friends-views").evaluate((el) => (el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth)).toBe(true);
  for (const view of ["people", "activity", "incoming"]) {
    await page.goto(`/friends?view=${view}`);
    await expect(page.getByTestId("friends-views")).toBeVisible();
    await expectFits(page);
  }
  await alice.context.close();
});

test("on desktop Friends is a 760 px column", async ({ browser }) => {
  test.setTimeout(120_000);
  const alice = await newUserPage(browser, "wide");
  const { page } = alice;
  await page.setViewportSize({ width: 1280, height: 860 });
  for (const view of ["people", "activity", "incoming"]) {
    await page.goto(`/friends?view=${view}`);
    const tabs = (await page.getByTestId("friends-views").boundingBox())!;
    expect(tabs.width, view).toBeLessThanOrEqual(760.5);
    expect(tabs.width, view).toBeGreaterThan(600);
  }
  await page.goto("/friends?view=people");
  const box = (await page.getByTestId("find-friends").boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(760.5);
  await alice.context.close();
});

test("on a profile Report and Block are in More; 'You and Sam', the diary and shared lists are sections without boxes; it fits 320 px", async ({ browser }) => {
  test.setTimeout(240_000);
  const alice = await newUserPage(browser, "pro");
  const sam = await newUserPage(browser, "sam");
  await addToLists(sam.page, INCEPTION, ["Watchlist"]);
  await sam.page.goto(`/movie/${INCEPTION}`);
  await sam.page.getByTestId("log-film").click();
  await sam.page.getByTestId("log-save").click();
  await expect(toast(sam.page)).toContainText("Logged");
  await addToLists(alice.page, INCEPTION, ["Watchlist"]);
  await befriend(alice, sam);

  await alice.page.goto("/friends?view=people");
  await alice.page.getByTestId("friends-list").getByRole("link", { name: new RegExp(sam.user.displayName) }).click();
  const profile = visible(alice.page.getByTestId("user-profile"));
  await expect(profile).toContainText(sam.user.displayName);
  // Report and Block are not on the page; More holds them.
  await expect(alice.page.getByTestId("user-report")).toHaveCount(0);
  await expect(alice.page.getByTestId("user-block")).toHaveCount(0);
  await expect(profile.getByTestId("user-more")).toHaveText("More");
  await openUserMenu(alice.page);
  await expect(alice.page.getByTestId("user-report")).toBeVisible();
  await expect(alice.page.getByTestId("user-block")).toBeVisible();
  await closeUserMenu(alice.page);

  // "You and Sam", the diary and the shared lists are sections, not boxes.
  await expect(visible(alice.page.getByTestId("taste-match"))).toBeVisible();
  await expect(visible(alice.page.getByTestId("friend-diary"))).toBeVisible();
  await expect(visible(alice.page.getByTestId("shared-lists"))).toBeVisible();
  for (const id of ["taste-match", "friend-diary", "shared-lists"]) await expectNoBox(alice.page, id, "user-profile");

  await alice.page.setViewportSize({ width: 320, height: 700 });
  await expectFits(alice.page);
  await alice.page.getByTestId("shared-list-Watchlist").click();
  await expect(alice.page.getByTestId("shared-list")).toContainText("Inception");
  await expectFits(alice.page);
  await Promise.all([alice.context.close(), sam.context.close()]);
});

test("More on a profile works by keyboard and screen reader: Enter opens a dialog of menu items, Escape closes it and returns focus", async ({ browser }) => {
  test.setTimeout(180_000);
  const alice = await newUserPage(browser, "kbd");
  const sam = await newUserPage(browser, "sam");
  await befriend(alice, sam);
  await alice.page.goto("/friends?view=people");
  await alice.page.getByTestId("friends-list").getByRole("link", { name: new RegExp(sam.user.displayName) }).click();
  const trigger = visible(alice.page.getByTestId("user-more"));
  await expect(trigger).toHaveAttribute("aria-haspopup", "menu");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.focus();
  await alice.page.keyboard.press("Enter");
  const menu = alice.page.getByRole("dialog", { name: "More" });
  await expect(menu).toBeVisible();
  const report = menu.getByRole("menuitem", { name: "Report" });
  const block = menu.getByRole("menuitem", { name: "Block" });
  await expect(report).toBeVisible();
  await expect(block).toBeVisible();
  const focusInDialog = () => alice.page.evaluate(() => !!document.activeElement?.closest('[role="dialog"][aria-label]'));
  await expect.poll(focusInDialog).toBe(true);
  // Up and Down move between the items (round at the ends), Home and End go to the first and the last.
  await alice.page.keyboard.press("ArrowDown");
  await expect(report).toBeFocused();
  await alice.page.keyboard.press("ArrowDown");
  await expect(block).toBeFocused();
  await alice.page.keyboard.press("ArrowDown");
  await expect(report).toBeFocused();
  await alice.page.keyboard.press("End");
  await expect(block).toBeFocused();
  await alice.page.keyboard.press("Home");
  await expect(report).toBeFocused();
  await alice.page.keyboard.press("ArrowUp");
  await expect(block).toBeFocused();
  await expect(async () => {
    await alice.page.keyboard.press("Escape");
    await expect(menu).toBeHidden({ timeout: 1000 });
  }).toPass();
  await expect(trigger).toBeFocused();
  // Space on an item does what it says: Report opens the report sheet.
  await alice.page.keyboard.press("Enter");
  await expect(menu).toBeVisible();
  await expect.poll(focusInDialog).toBe(true);
  await alice.page.keyboard.press("ArrowDown");
  await expect(report).toBeFocused();
  await alice.page.keyboard.press("Space");
  await expect(menu).toBeHidden();
  await expect(alice.page.getByTestId("report-sheet")).toBeVisible();
  await Promise.all([alice.context.close(), sam.context.close()]);
});

test("a sheet opened from a menu keeps the focus it's given, and closing it gives the focus back to the menu's button", async ({ browser }) => {
  test.setTimeout(120_000);
  const ana = await newUserPage(browser, "menufocus");
  const ben = await newUserPage(browser, "menuheld");
  const { localId } = await lookupAccount(ben.user.email);
  await ana.page.goto(`/user/${localId}`);
  const trigger = visible(ana.page.getByTestId("user-more"));
  await openUserMenu(ana.page);
  await ana.page.getByTestId("user-report").click();
  const sheet = ana.page.getByTestId("report-sheet");
  const block = visible(sheet.getByTestId("report-block"));
  await expect(block).toBeVisible();
  await block.focus();
  // Past the menu's fade (250 ms): nothing takes the focus back, neither the closing menu nor the sheet's title.
  await ana.page.waitForTimeout(600);
  await expect(block).toBeFocused();
  await ana.page.keyboard.press("Space");
  await expect(block).toHaveAttribute("aria-checked", "true");
  // Closed, the sheet gives the focus back to More. (Escape is heard once the sheet has finished fading in.)
  await expect(async () => {
    await ana.page.keyboard.press("Escape");
    await expect(sheet).toBeHidden({ timeout: 1000 });
  }).toPass();
  await expect(trigger).toBeFocused();
  await Promise.all([ana.context.close(), ben.context.close()]);
});
