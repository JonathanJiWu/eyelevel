import type { Locator, Page } from "@playwright/test";
import { closeUserMenu, expect, expectFits, FIRESTORE_EMULATOR, lookupAccount, makeEditor, newUserPage, openProfileSection, openUserMenu, PROJECT, rulesAccepted, test, toast, trackErrors, visible, type TestUser } from "./helpers";

const INCEPTION = 27205;

const THANKS = "Thanks for telling us. We'll take a look.";
const REFUSED = "We couldn't send this: it may have been changed or deleted.";
const SIGN_UP_LINE = "By creating an account, you agree to the Community rules and the Privacy policy.";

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

/** Logs the film with a review for friends, and returns the log's address. */
async function logReview(page: Page, movieId: number, review: string) {
  await page.goto(`/movie/${movieId}`);
  await page.getByTestId("log-film").click();
  const sheet = page.getByTestId("log-sheet");
  await sheet.getByTestId("log-review").fill(review);
  await sheet.getByTestId("log-save").click();
  await expect(toast(page)).toContainText("Logged");
  await page.getByTestId("my-film-logs").getByRole("link").first().click();
  await expect(page).toHaveURL(/\/log\/[^/]+\/[^/]+$/);
  return new URL(page.url()).pathname;
}

/** A comment on the log open in `page`, found by its text, and its id. */
async function findComment(page: Page, text: string) {
  const row = page.getByTestId(/^comment-[A-Za-z0-9]{20}$/).filter({ hasText: text });
  await expect(row).toBeVisible();
  const id = ((await row.getAttribute("data-testid")) ?? "").slice("comment-".length);
  return { row, id };
}

/** Posts a comment on the log open in `page`; returns it like findComment. */
async function postComment(page: Page, text: string) {
  await page.getByTestId("comment-input").fill(text);
  await page.getByTestId("comment-post").click();
  return findComment(page, text);
}

/** Takes away an account's agreement to the community rules, as for an account from before them (as an admin). */
async function forgetRulesAgreement(uid: string) {
  const res = await fetch(`${FIRESTORE_EMULATOR}/v1/projects/${PROJECT}/databases/(default)/documents/users/${uid}?updateMask.fieldPaths=rulesAccepted`, {
    method: "PATCH",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields: {} }),
  });
  expect(res.ok, await res.text()).toBe(true);
  expect(await rulesAccepted(uid)).toBeNull();
}

/** What someone has reported (kind, reason and note), read from the emulator as an admin. */
async function reportsBy(email: string) {
  const { localId } = await lookupAccount(email);
  const res = await fetch(`${FIRESTORE_EMULATOR}/v1/projects/${PROJECT}/databases/(default)/documents:runQuery`, {
    method: "POST",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: { from: [{ collectionId: "reports" }], where: { fieldFilter: { field: { fieldPath: "reporter" }, op: "EQUAL", value: { stringValue: localId } } } },
    }),
  });
  expect(res.ok, await res.clone().text()).toBe(true);
  const rows = (await res.json()) as { document?: { fields: Record<string, { stringValue?: string }> } }[];
  return rows
    .flatMap((row) => (row.document ? [row.document.fields] : []))
    .map((f) => ({ kind: f.kind?.stringValue, reason: f.reason?.stringValue, note: f.note?.stringValue ?? null }))
    .sort((a, b) => (a.kind ?? "").localeCompare(b.kind ?? ""));
}

test("safety: report a comment and block its author, report a friend's review; a comment deleted meanwhile can't be reported", async ({ browser }) => {
  test.setTimeout(240_000);
  const alice = await newUserPage(browser, "alice");
  const bob = await newUserPage(browser, "bob");
  const carol = await newUserPage(browser, "carol");
  const errors = trackErrors(bob.page);
  await befriend(alice, bob);
  await befriend(alice, carol);
  await befriend(bob, carol);
  const log = await logReview(alice.page, INCEPTION, "A heist inside a dream. Loved every minute.");
  // Alice's review as bob sees it among friends' reviews on the film's page.
  const reviewCard = bob.page.getByTestId("friend-reviews").getByTestId(`review-${log.split("/").pop()}`);
  await carol.page.goto(log);

  await test.step("carol likes alice's review: its card on the film's page counts it for bob", async () => {
    await carol.page.getByTestId("like-entry").click();
    await expect(carol.page.getByTestId("entry-likes")).toHaveText("Liked by you");
    // Reloading waits until the like is saved.
    await carol.page.reload();
    await expect(carol.page.getByTestId("entry-likes")).toHaveText("Liked by you");
    await bob.page.goto(`/movie/${INCEPTION}`);
    await expect(reviewCard).toContainText("1 like");
  });

  await bob.page.goto(log);
  const own = await postComment(bob.page, "The hallway fight!");

  await test.step("other people's comments can be reported, bob's own can't", async () => {
    const theirs = await postComment(carol.page, "Dreams are overrated.");
    await findComment(bob.page, "Dreams are overrated.");
    await expect(bob.page.getByTestId(`comment-report-${theirs.id}`)).toBeVisible();
    await expect(bob.page.getByTestId(`comment-report-${own.id}`)).toHaveCount(0);
  });

  await test.step("a comment deleted while the report sheet is open can't be reported", async () => {
    const doomed = await findComment(carol.page, "Dreams are overrated.");
    await bob.page.getByTestId(`comment-report-${doomed.id}`).click();
    const sheet = bob.page.getByTestId("report-sheet");
    await expect(sheet).toBeVisible();
    await sheet.getByTestId("report-reason-hate").click();
    // Carol deletes it meanwhile: it goes from bob's log at once, the sheet stays.
    await doomed.row.getByRole("button", { name: "Delete comment" }).click();
    await carol.page.getByTestId("confirm-dialog-confirm").click();
    await expect(carol.page.getByTestId(`comment-${doomed.id}`)).toHaveCount(0);
    await expect(bob.page.getByTestId(`comment-${doomed.id}`)).toHaveCount(0);
    await sheet.getByTestId("report-send").click();
    await expect(sheet).toContainText(REFUSED);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(sheet).toHaveCount(0);
  });

  await test.step("bob reports alice's review as spam", async () => {
    await bob.page.getByTestId("report-review").click();
    const sheet = bob.page.getByTestId("report-sheet");
    await expect(sheet).toBeVisible();
    await sheet.getByTestId("report-reason-spam").click();
    await sheet.getByTestId("report-send").click();
    await expect(toast(bob.page)).toContainText(THANKS);
    await expect(sheet).toHaveCount(0);
  });

  await test.step("bob reports carol's comment as harassment and blocks her too", async () => {
    const rude = await postComment(carol.page, "You all have terrible taste.");
    await findComment(bob.page, "You all have terrible taste.");
    await expect(bob.page.getByTestId("entry-comments")).toContainText("2 comments");
    await bob.page.getByTestId(`comment-report-${rude.id}`).click();
    const sheet = bob.page.getByTestId("report-sheet");
    await sheet.getByTestId("report-reason-harassment").click();
    await sheet.getByTestId("report-block").click();
    await sheet.getByTestId("report-send").click();
    await expect(toast(bob.page)).toContainText(THANKS);
    // Her comment is hidden from bob (it stays on alice's log for others).
    await expect(bob.page.getByTestId(`comment-${rude.id}`)).toHaveCount(0);
    await expect(bob.page.getByTestId("entry-comments")).toContainText("1 comment");
    await expect(carol.page.getByTestId(`comment-${rude.id}`)).toBeVisible();
    await bob.page.reload();
    await findComment(bob.page, "The hallway fight!");
    await expect(bob.page.getByTestId("entry-comments")).not.toContainText("You all have terrible taste.");
    await expect(bob.page.getByTestId("entry-comments")).toContainText("1 comment");
    // And she's no longer his friend.
    await bob.page.goto("/friends?view=people");
    const friends = bob.page.getByTestId("friends-list");
    await expect(friends).toContainText(alice.user.displayName);
    await expect(friends).toContainText("1 friend");
    await expect(friends).not.toContainText(carol.user.displayName);
    // Nor is her like counted on alice's review any more.
    await bob.page.goto(`/movie/${INCEPTION}`);
    await expect(reviewCard).toContainText(alice.user.displayName);
    await expect(reviewCard).not.toContainText(/\d+ likes?\b/);
  });

  // The refused report was never written.
  expect(await reportsBy(bob.user.email)).toEqual([
    { kind: "comment", reason: "harassment", note: null },
    { kind: "review", reason: "spam", note: null },
  ]);
  expect(errors).toEqual([]);
  await Promise.all([alice.context.close(), bob.context.close(), carol.context.close()]);
});

test("safety: report and block someone from their profile; unblocking doesn't make you friends again", async ({ browser }) => {
  test.setTimeout(150_000);
  const bob = await newUserPage(browser, "bob");
  const carol = await newUserPage(browser, "carol");
  const errors = trackErrors(bob.page);
  await befriend(bob, carol);
  await bob.page.goto("/friends?view=people");
  await bob.page.getByTestId("friends-list").getByRole("link", { name: new RegExp(carol.user.displayName) }).click();
  const profile = visible(bob.page.getByTestId("user-profile"));
  await expect(profile).toContainText(carol.user.displayName);
  await expect(profile.getByRole("button", { name: "Friends" })).toBeVisible();

  await test.step("bob reports carol, with a note", async () => {
    await openUserMenu(bob.page);
    await bob.page.getByTestId("user-report").click();
    const sheet = bob.page.getByTestId("report-sheet");
    await expect(sheet).toContainText(`Report ${carol.user.displayName}`);
    await sheet.getByTestId("report-reason-other").click();
    await sheet.getByTestId("report-note").fill("Keeps sending me links to a betting site.");
    await sheet.getByTestId("report-send").click();
    await expect(toast(bob.page)).toContainText(THANKS);
  });

  await test.step("bob blocks carol, after a confirmation that says what happens", async () => {
    await openUserMenu(bob.page);
    await bob.page.getByTestId("user-block").click();
    const dialog = bob.page.getByTestId("confirm-dialog");
    await expect(dialog).toContainText(`Block ${carol.user.displayName}?`);
    await expect(dialog).toContainText("You'll stop being friends");
    await expect(dialog).toContainText("They aren't told.");
    await bob.page.getByTestId("confirm-dialog-confirm").click();
    await expect(toast(bob.page)).toContainText(`Blocked ${carol.user.displayName}`);
    await openUserMenu(bob.page);
    await expect(bob.page.getByTestId("user-unblock")).toBeVisible();
    await expect(bob.page.getByTestId("user-block")).toHaveCount(0);
    await closeUserMenu(bob.page);
    await expect(profile.getByRole("button", { name: "Friends" })).toHaveCount(0);
    await expect(profile.getByTestId("not-friends-notice")).toBeVisible();
  });

  await test.step("unblocking brings back Block, without making them friends again", async () => {
    await openUserMenu(bob.page);
    await bob.page.getByTestId("user-unblock").click();
    await expect(toast(bob.page)).toContainText(`Unblocked ${carol.user.displayName}`);
    await openUserMenu(bob.page);
    await expect(bob.page.getByTestId("user-block")).toBeVisible();
    await expect(bob.page.getByTestId("user-unblock")).toHaveCount(0);
    await closeUserMenu(bob.page);
    await expect(profile.getByRole("button", { name: "Add friend" })).toBeVisible();
    await expect(profile.getByTestId("not-friends-notice")).toBeVisible();
  });

  await test.step("Profile lists blocked people, and Unblock empties the list", async () => {
    await openUserMenu(bob.page);
    await bob.page.getByTestId("user-block").click();
    await bob.page.getByTestId("confirm-dialog-confirm").click();
    await expect(toast(bob.page)).toContainText(`Blocked ${carol.user.displayName}`);
    await openProfileSection(bob.page, "privacy");
    await expect(bob.page.getByTestId("blocked-people")).toContainText("Blocked people · 1");
    await bob.page.getByTestId("blocked-people").click();
    const sheet = bob.page.getByTestId("blocked-sheet");
    await expect(sheet).toContainText(carol.user.displayName);
    await sheet.getByTestId(`unblock-${carol.user.username}`).click();
    await expect(toast(bob.page)).toContainText(`Unblocked ${carol.user.displayName}`);
    await expect(sheet).toHaveCount(0);
    await expect(bob.page.getByTestId("blocked-people")).toHaveCount(0);
    // Blocking again later, and coming back to Profile, doesn't reopen the sheet by itself. The
    // profile stays open under the pages opened over it (Friends, then carol's profile).
    await bob.page.getByTestId("profile-stat-friends").click();
    await bob.page.getByTestId("people-search").fill(carol.user.username);
    await bob.page.getByTestId("people-results").getByTestId(`user-row-${carol.user.username}`).getByRole("link").first().click();
    await expect(visible(bob.page.getByTestId("user-profile"))).toBeVisible();
    await openUserMenu(bob.page);
    await bob.page.getByTestId("user-block").click();
    await bob.page.getByTestId("confirm-dialog-confirm").click();
    await expect(toast(bob.page)).toContainText(`Blocked ${carol.user.displayName}`);
    await bob.page.goBack();
    await expect(bob.page).toHaveURL(/\/friends/);
    await bob.page.goBack();
    await expect(bob.page).toHaveURL(/\/profile$/);
    await expect(visible(bob.page.getByTestId("blocked-people"))).toContainText("Blocked people · 1");
    await expect(bob.page.getByTestId("blocked-sheet")).toHaveCount(0);
  });

  expect(await reportsBy(bob.user.email)).toEqual([{ kind: "person", reason: "other", note: "Keeps sending me links to a betting site." }]);
  expect(errors).toEqual([]);
  await Promise.all([bob.context.close(), carol.context.close()]);
});

test("safety: editors see open reports, delete a reported comment or mark a report handled", async ({ browser }) => {
  test.setTimeout(240_000);
  const alice = await newUserPage(browser, "alice");
  const bob = await newUserPage(browser, "bob");
  const carol = await newUserPage(browser, "carol");
  const eve = await newUserPage(browser, "eve");
  const errors = trackErrors(eve.page);
  await befriend(alice, bob);
  await befriend(alice, carol);
  await befriend(bob, carol);
  await makeEditor((await lookupAccount(eve.user.email)).localId);
  const review = "A heist inside a dream. Reported by editors.";
  const log = await logReview(alice.page, INCEPTION, review);
  await bob.page.goto(log);
  await carol.page.goto(log);
  const insult = "Nobody asked for your opinion, Alice. Terrible taste.";
  const rude = await postComment(carol.page, insult);
  await findComment(bob.page, insult);

  // Editors see every open report, including earlier tests' in the shared emulator.
  const openCount = async () => {
    const text = (await eve.page.getByTestId("reports-link").textContent()) ?? "";
    return Number(/Reports · (\d+) open/.exec(text)?.[1]);
  };
  await eve.page.goto("/profile");
  await expect(eve.page.getByTestId("reports-link")).toContainText(/Reports · \d+ open/);
  const before = await openCount();

  await test.step("bob reports carol's comment; the editor's Profile row counts it", async () => {
    await bob.page.getByTestId(`comment-report-${rude.id}`).click();
    const sheet = bob.page.getByTestId("report-sheet");
    await sheet.getByTestId("report-reason-harassment").click();
    await sheet.getByTestId("report-send").click();
    await expect(toast(bob.page)).toContainText(THANKS);
    await expect(eve.page.getByTestId("reports-link")).toContainText(`Reports · ${before + 1} open`);
  });

  await test.step("/reports shows who reported whom, the reason and the full text; Delete comment removes both", async () => {
    await eve.page.getByTestId("reports-link").click();
    await expect(eve.page).toHaveURL(/\/reports$/);
    const report = eve.page.getByTestId(/^report-[A-Za-z0-9]{20}$/).filter({ hasText: insult });
    await expect(report).toBeVisible();
    await expect(report).toContainText("Harassment or bullying");
    await expect(report).toContainText(`@${bob.user.username} reported @${carol.user.username}`);
    await expect(report.getByRole("link", { name: `@${bob.user.username}` })).toBeVisible();
    await expect(report.getByTestId("report-handled")).toBeVisible();
    // Delete comment is Quiet danger (red words, no fill, no edge); Mark handled is Secondary (an edge).
    const buttonLook = (id: string) =>
      report.getByTestId(id).evaluate((el) => {
        const style = getComputedStyle(el);
        const text = Array.from(el.querySelectorAll("*")).find((node) => node.children.length === 0 && node.textContent?.trim());
        return { fill: style.backgroundColor, edge: style.borderTopWidth, ink: text ? getComputedStyle(text).color : "", height: el.getBoundingClientRect().height };
      });
    const quiet = await buttonLook("report-delete-comment");
    expect(quiet).toMatchObject({ fill: "rgba(0, 0, 0, 0)", edge: "0px" });
    expect(["rgb(213, 96, 74)", "rgb(179, 38, 30)"]).toContain(quiet.ink);
    expect(quiet.height).toBeGreaterThanOrEqual(44);
    const secondary = await buttonLook("report-handled");
    expect(secondary).toMatchObject({ fill: "rgba(0, 0, 0, 0)", edge: "1px" });
    expect(secondary.height).toBeGreaterThanOrEqual(44);
    await eve.page.setViewportSize({ width: 320, height: 700 });
    await expectFits(eve.page);
    await eve.page.setViewportSize({ width: 1280, height: 720 });
    await report.getByTestId("report-delete-comment").click();
    await expect(report).toHaveCount(0);
    await expect(alice.page.getByTestId(`comment-${rude.id}`)).toHaveCount(0);
  });

  await test.step("a review report is cleared with Mark handled (no Delete comment)", async () => {
    await bob.page.getByTestId("report-review").click();
    const sheet = bob.page.getByTestId("report-sheet");
    await sheet.getByTestId("report-reason-spam").click();
    await sheet.getByTestId("report-send").click();
    await expect(toast(bob.page)).toContainText(THANKS);
    const report = eve.page.getByTestId(/^report-[A-Za-z0-9]{20}$/).filter({ hasText: review });
    await expect(report).toBeVisible();
    await expect(report.getByTestId("report-delete-comment")).toHaveCount(0);
    await report.getByTestId("report-handled").click();
    await expect(report).toHaveCount(0);
    await eve.page.goto("/profile");
    await expect(eve.page.getByTestId("reports-link")).toContainText(`Reports · ${before} open`);
  });

  await test.step("someone who isn't an editor sees the not-an-editor page", async () => {
    await bob.page.goto("/reports");
    await expect(bob.page.getByTestId("not-an-editor")).toBeVisible();
    // Its title is the page's heading, with no eyebrow over it.
    const title = bob.page.getByTestId("not-an-editor").getByRole("heading").first();
    await expect(title).toHaveText("This account isn’t an editor yet");
    expect(await title.evaluate((el) => el.previousElementSibling === null)).toBe(true);
    await expect(bob.page.getByTestId("reports-link")).toHaveCount(0);
  });

  expect(errors).toEqual([]);
  await Promise.all([alice.context.close(), bob.context.close(), carol.context.close(), eve.context.close()]);
});

test("community rules: every way to create an account links to them and the privacy policy; /rules says what isn't allowed, how to report, what happens and who to contact", async ({ page }) => {
  const errors = trackErrors(page);
  const expectLine = async (line: Locator) => {
    await expect(line).toHaveText(SIGN_UP_LINE);
    await expect(line.getByRole("link", { name: "Community rules" })).toHaveAttribute("href", "/rules");
    await expect(line.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/privacy");
  };

  await test.step("the sign-in page's Google, GitHub and Facebook buttons, which create an account on first use", async () => {
    await page.goto("/login");
    await expectLine(page.getByTestId("social-sign-in").getByTestId("sign-up-agreement"));
  });

  await test.step("the sign-up page, once for its form and its buttons", async () => {
    await page.goto("/register");
    await expect(page.getByTestId("sign-up-agreement")).toHaveCount(1);
    await expectLine(page.getByTestId("sign-up-agreement"));
    // Right under "Create account", above the other ways in, so it's on screen when the button is tapped.
    const top = async (testId: string) => (await page.getByTestId(testId).boundingBox())?.y ?? NaN;
    expect(await top("sign-up-agreement")).toBeGreaterThan(await top("register-submit"));
    expect(await top("sign-up-agreement")).toBeLessThan(await top("social-sign-in"));
    await page.getByTestId("sign-up-agreement").getByRole("link", { name: "Community rules" }).click();
    await expect(page).toHaveURL(/\/rules$/);
  });

  await test.step("the rules page", async () => {
    await expect(page.getByRole("heading", { name: "Community rules", exact: true })).toBeVisible();
    const notAllowed = page.getByTestId("rules-not-allowed");
    for (const rule of [
      "Harassment and threats",
      "Hate speech",
      "Sexual content involving minors",
      "Sexual or violent content meant to shock",
      "Spam and scams",
      "Impersonation",
      "Illegal content",
      "Sharing someone’s private information",
    ]) {
      await expect(notAllowed).toContainText(rule);
    }
    await expect(page.getByTestId("rules-reporting")).toContainText("Report");
    await expect(page.getByTestId("rules-reporting")).toContainText("Block");
    await expect(page.getByTestId("rules-enforcement")).toContainText("removed");
    await expect(page.getByTestId("rules-enforcement")).toContainText("closed");
    // eyelevel's published support address, written out (not read from src/lib/links.ts).
    await expect(page.getByTestId("rules-contact").getByRole("link", { name: "jonathanwubrave@gmail.com" })).toHaveAttribute("href", "mailto:jonathanwubrave@gmail.com");
    const response = await page.request.get("/rules");
    expect(response.status()).toBe(200);
  });
  expect(errors).toEqual([]);
});

test("community rules: an account from before them agrees once, before its first review or comment", async ({ browser }) => {
  test.setTimeout(180_000);
  const alice = await newUserPage(browser, "alice");
  const bob = await newUserPage(browser, "bob");
  const errors = trackErrors(bob.page);
  await befriend(alice, bob);
  const [aliceUid, bobUid] = await Promise.all([lookupAccount(alice.user.email), lookupAccount(bob.user.email)]).then((a) => a.map((x) => x.localId));
  // New accounts agree as they sign up (the sign-up page says so).
  expect(await rulesAccepted(aliceUid)).toBe(1);
  await forgetRulesAgreement(aliceUid);
  await forgetRulesAgreement(bobUid);

  let log = "";
  await test.step("alice is asked in the log sheet when she saves a log with a review; Cancel takes her back to it, review and all", async () => {
    const review = "A heist inside a dream.";
    await alice.page.goto(`/movie/${INCEPTION}`);
    await alice.page.getByTestId("log-film").click();
    const sheet = alice.page.getByTestId("log-sheet");
    await sheet.getByTestId("log-review").fill(review);
    await sheet.getByTestId("log-save").click();
    // The rules take the form's place in the open sheet: no second sheet over it (iOS can't show one).
    const rules = sheet.getByTestId("rules-agreement");
    await expect(rules).toBeVisible();
    await expect(rules).toContainText("Hate speech");
    await expect(sheet.getByTestId("log-save")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(rules).toHaveCount(0);
    await expect(sheet.getByTestId("log-review")).toHaveValue(review);
    expect(await rulesAccepted(aliceUid)).toBeNull();

    await sheet.getByTestId("log-save").click();
    await expect(rules).toBeVisible();
    await sheet.getByTestId("rules-agree").click();
    await expect(toast(alice.page)).toContainText("Logged");
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => rulesAccepted(aliceUid)).toBe(1);
    await alice.page.getByTestId("my-film-logs").getByRole("link").first().click();
    await expect(alice.page).toHaveURL(/\/log\/[^/]+\/[^/]+$/);
    await expect(alice.page.getByTestId("entry-review")).toContainText(review);
    log = new URL(alice.page.url()).pathname;
  });

  await test.step("bob is asked before his first comment; Cancel leaves it unposted", async () => {
    await bob.page.goto(log);
    await bob.page.getByTestId("comment-input").fill("The hallway fight!");
    await bob.page.getByTestId("comment-post").click();
    const rules = bob.page.getByTestId("rules-agreement");
    await expect(rules).toBeVisible();
    await expect(rules.getByTestId("rules-agree")).toHaveText("Agree and post");
    await rules.getByRole("button", { name: "Cancel" }).click();
    await expect(rules).toHaveCount(0);
    await expect(bob.page.getByTestId("comment-input")).toHaveValue("The hallway fight!");
    await expect(bob.page.getByTestId(/^comment-[A-Za-z0-9]{20}$/)).toHaveCount(0);
    expect(await rulesAccepted(bobUid)).toBeNull();
  });

  await test.step("after Agree and post the comment posts, and the next one posts without asking", async () => {
    await bob.page.getByTestId("comment-post").click();
    await bob.page.getByTestId("rules-agreement").getByTestId("rules-agree").click();
    await findComment(bob.page, "The hallway fight!");
    await expect.poll(() => rulesAccepted(bobUid)).toBe(1);
    await postComment(bob.page, "And the spinning top.");
    await expect(bob.page.getByTestId("rules-agreement")).toHaveCount(0);
    await expect(bob.page.getByTestId("entry-comments")).toContainText("2 comments");
  });

  expect(errors).toEqual([]);
  await Promise.all([alice.context.close(), bob.context.close()]);
});
