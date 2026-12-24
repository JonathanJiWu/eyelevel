import { createHash } from "crypto";
import type { Browser, Page } from "@playwright/test";
import {
  addProviderAccount,
  confirmOnPanel,
  expect,
  expectOneCentreLine,
  findByEntries,
  lookupAccount,
  newPage,
  openProfileSection,
  providerWindow,
  register,
  test,
  toast,
  trackCspViolations,
  trackErrors,
  uniqueUser,
  useRealProviderRules,
  visible,
  waitForSetup,
} from "./helpers";

/** The key a verified email address is found by (src/lib/findKeys.ts). */
const emailKey = (email: string) => `email:${createHash("sha256").update(email.toLowerCase()).digest("hex")}`;

const stamp = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

/**
 * A new member who signs up with Google (the emulator's window, where email
 * addresses count as verified). They choose nothing at sign-up: the Friends
 * tab asks them the first time they open it.
 */
async function googleMember(browser: Browser, prefix: string) {
  const { context, page } = await newPage(browser);
  const id = stamp();
  const email = `${prefix}_${id}@example.com`;
  const name = `${prefix[0].toUpperCase()}${prefix.slice(1)} ${id.slice(-4)}`;
  await page.goto("/login");
  const popup = await providerWindow(page, "google");
  await addProviderAccount(popup, email, name);
  await expect(visible(page.getByTestId("header-profile"))).toBeVisible();
  const { localId: uid } = await lookupAccount(email);
  return { context, page, email, name, uid };
}

/** Waits for the lookup entry `key` to point at `uid` (or, with uid null, to be gone). */
async function expectEntry(key: string, uid: string | null) {
  await expect.poll(async () => (await findByEntries()).find((e) => e.key === key)?.uid ?? null, { timeout: 15_000 }).toBe(uid);
}

async function openPeople(page: Page) {
  await page.goto("/friends?view=people");
  await expect(page.getByTestId("find-friends")).toBeVisible();
}

test.describe("finding friends", () => {
  test("members choose whether they can be found; contacts and email addresses find only those who said yes", async ({ browser }) => {
    test.setTimeout(180_000);
    const bea = await googleMember(browser, "bea");
    const cal = await googleMember(browser, "cal");
    // Each is asked on the first visit to Friends: Bea says yes, Cal says no.
    await openPeople(bea.page);
    // A setting asked once, in the Add friends card: both answers are Secondary, so it never competes with the screen's Main (Accept, when a request waits).
    for (const id of ["findable-yes", "findable-no"]) {
      expect(await bea.page.getByTestId(id).evaluate((el) => getComputedStyle(el).backgroundColor), id).toBe("rgba(0, 0, 0, 0)");
    }
    await bea.page.getByTestId("findable-prompt").getByTestId("findable-yes").click();
    await openPeople(cal.page);
    await cal.page.getByTestId("findable-prompt").getByTestId("findable-no").click();
    await expectEntry(emailKey(bea.email), bea.uid);
    expect((await findByEntries()).some((e) => e.uid === cal.uid)).toBe(false);
    // Not asked again.
    await openPeople(bea.page);
    await expect(bea.page.getByTestId("findable-prompt")).toHaveCount(0);
    await openPeople(cal.page);
    await expect(cal.page.getByTestId("findable-prompt")).toHaveCount(0);

    const ann = await googleMember(browser, "ann");
    const errors = trackErrors(ann.page);
    // Chrome on Android's contact picker, with the contacts Ann picks.
    await ann.page.addInitScript((emails: string[]) => {
      Object.defineProperty(navigator, "contacts", {
        configurable: true,
        value: { select: async () => emails.map((email) => ({ email: email ? [email] : [] })), getProperties: async () => ["email"] },
      });
    }, [bea.email.toUpperCase(), cal.email, `nobody_${stamp()}@example.com`, ""]);

    await test.step("someone who hasn't chosen is asked once, on the Friends tab", async () => {
      await openPeople(ann.page);
      const prompt = ann.page.getByTestId("findable-prompt");
      await expect(prompt).toContainText("Let friends find you?");
      // At the top of the Add friends card, above the search.
      expect((await prompt.boundingBox())!.y).toBeLessThan((await ann.page.getByTestId("people-search").boundingBox())!.y);
      await expect(ann.page.getByTestId("find-friends").getByTestId("findable-prompt")).toBeVisible();
      await prompt.getByTestId("findable-no").click();
      await expect(toast(ann.page)).toContainText("You can change this in your profile's privacy settings");
      await expect(prompt).toHaveCount(0);
      await ann.page.reload();
      await expect(ann.page.getByTestId("find-friends")).toBeVisible();
      await expect(ann.page.getByTestId("findable-prompt")).toHaveCount(0);
    });

    await test.step("contacts find the member who lets friends find her, not the one who doesn't", async () => {
      // "Email or contacts" opens the email field and, where contacts work, the contacts button.
      await ann.page.getByTestId("find-by-email").click();
      await expect(ann.page.getByTestId("find-emails")).toBeVisible();
      await expect(ann.page.getByText("You choose which contacts to check.")).toBeVisible();
      await ann.page.getByTestId("find-from-contacts").click();
      const results = ann.page.getByTestId("find-results");
      await expect(results.getByTestId("find-results-summary")).toHaveText("1 person you know is on eyelevel");
      await expect(results).toContainText("Checked 3 email addresses.");
      const row = results.locator('[data-testid^="user-row-"]');
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(bea.name);
      await row.getByTestId(`add-friend-${bea.uid}`).click();
      await expect(toast(ann.page)).toContainText(`Friend request sent to ${bea.name}`);
      await expect(row.getByTestId(`cancel-${bea.uid}`)).toBeVisible();
    });

    await test.step("so do email addresses typed in", async () => {
      await ann.page.getByTestId("find-emails-submit").click();
      await expect(ann.page.getByText("Enter someone's email address.")).toBeVisible();
      await ann.page.getByTestId("find-emails").fill(`${cal.email}, ${bea.email}`);
      await ann.page.getByTestId("find-emails-submit").click();
      await expect(ann.page.getByTestId("find-results-summary")).toHaveText("1 person you know is on eyelevel");
      await expect(ann.page.getByTestId("find-results")).toContainText(bea.name);
      await ann.page.getByTestId("find-emails").fill(cal.email);
      await ann.page.getByTestId("find-emails-submit").click();
      await expect(ann.page.getByTestId("find-results-summary")).toHaveText(/We couldn't find anyone with that address/);
    });

    await test.step("turning it on in the profile makes Ann findable; turning it off removes her entry", async () => {
      await openProfileSection(ann.page, "privacy");
      const toggle = ann.page.getByTestId("toggle-findable");
      // The whole row is the switch.
      await expect(toggle).toHaveAttribute("role", "switch");
      await expect(toggle).not.toBeChecked();
      await toggle.click();
      await expect(toast(ann.page)).toContainText("Privacy settings saved");
      await expectEntry(emailKey(ann.email), ann.uid);

      await openPeople(bea.page);
      await bea.page.getByTestId("find-by-email").click();
      await bea.page.getByTestId("find-emails").fill(ann.email);
      await bea.page.getByTestId("find-emails-submit").click();
      await expect(bea.page.getByTestId("find-results")).toContainText(ann.name);
      // Ann's request is waiting, so Bea can accept it from here.
      await expect(bea.page.getByTestId("find-results").getByTestId(`accept-${ann.uid}`)).toBeVisible();

      await toggle.click();
      await expect(toast(ann.page)).toContainText("Privacy settings saved");
      await expectEntry(emailKey(ann.email), null);
      await bea.page.getByTestId("find-emails-submit").click();
      await expect(bea.page.getByTestId("find-results-summary")).toHaveText(/We couldn't find anyone with that address/);
    });

    await test.step("deleting an account removes its entries", async () => {
      await openProfileSection(bea.page, "account");
      await bea.page.getByTestId("delete-account").click();
      await bea.page.getByTestId("delete-confirm-text").fill("DELETE");
      const popup = await providerWindow(bea.page, "google", () => bea.page.getByTestId("confirm-delete-account").click());
      await popup.getByText(bea.email).click();
      await expectEntry(emailKey(bea.email), null);
    });
    expect(errors).toEqual([]);
    for (const member of [ann, bea, cal]) await member.context.close();
  });

  test("an invite link welcomes someone new and brings them to the inviter's profile", async ({ browser }) => {
    const { context, page } = await newPage(browser);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.addInitScript(() => {
      // Like a desktop browser without a share sheet.
      Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
    });
    const ann = uniqueUser("annie");
    await register(page, ann);
    await openPeople(page);
    // Signed up with the form, which doesn't ask: Ann is asked here, says no, and isn't asked again.
    await expect(page.getByTestId("findable-prompt")).toBeVisible();
    await page.getByTestId("findable-no").click();
    await expect(page.getByTestId("findable-prompt")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("find-friends")).toBeVisible();
    await expect(page.getByTestId("findable-prompt")).toHaveCount(0);
    await page.getByTestId("invite-friends").click();
    await expect(toast(page)).toContainText("Invite link copied");
    const link = (await page.getByTestId("invite-link").textContent()) ?? "";
    expect(link).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/invite\/[A-Za-z0-9]+$/);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
    const annUid = link.split("/").pop() ?? "";

    const guest = await newPage(browser);
    const errors = trackErrors(guest.page);
    await guest.page.goto(link);
    await expect(guest.page.getByTestId("invite-screen")).toContainText("Watch with friends on eyelevel");
    // One line and no eyebrow; Create account is the Main button, Sign in the Secondary.
    await expect(guest.page.getByTestId("invite-screen")).not.toContainText("You're invited");
    const fill = (id: string) => guest.page.getByTestId(id).evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await fill("invite-register")).not.toBe("rgba(0, 0, 0, 0)");
    expect(await fill("invite-sign-in")).toBe("rgba(0, 0, 0, 0)");
    // On one line, Sign in (44) centred on Create account (48).
    await expectOneCentreLine(guest.page.getByTestId("invite-register"), guest.page.getByTestId("invite-sign-in"));
    await guest.page.getByTestId("invite-register").click();
    await expect(guest.page).toHaveURL(/\/register\?redirect=/);
    const ben = uniqueUser("ben");
    await guest.page.getByTestId("register-name").fill(ben.displayName);
    await guest.page.getByTestId("register-username").fill(ben.username);
    await guest.page.getByTestId("register-email").fill(ben.email);
    await guest.page.getByTestId("register-password").fill(ben.password);
    await expect(guest.page.getByText(`@${ben.username} is available`)).toBeVisible();
    await guest.page.getByTestId("register-submit").click();
    await expect(guest.page).toHaveURL(new RegExp(`/user/${annUid}$`));
    await confirmOnPanel(guest.page, ben.email);
    await waitForSetup(ben.username);
    await expect(guest.page.getByTestId("user-profile")).toContainText(ann.displayName);
    await guest.page.getByTestId(`add-friend-${annUid}`).click();
    await expect(toast(guest.page)).toContainText(`Friend request sent to ${ann.displayName}`);

    // Signed in, the link goes straight to the profile.
    await guest.page.goto(link);
    await expect(guest.page).toHaveURL(new RegExp(`/user/${annUid}$`));
    await expect(guest.page.getByTestId(`cancel-${annUid}`)).toBeVisible();
    // A broken link says so.
    await guest.page.goto("/invite/not%20an%20id");
    await expect(guest.page.getByText("This invite link isn't complete")).toBeVisible();
    expect(errors).toEqual([]);
    await guest.context.close();
    await context.close();
  });

  test("people you follow on GitHub are found once GitHub is connected", async ({ browser }) => {
    test.setTimeout(150_000);
    // Gus signs up with GitHub and lets friends find him.
    const gus = await newPage(browser);
    await useRealProviderRules(gus.page, { numericIds: true });
    const gusEmail = `gus_${stamp()}@example.com`;
    await gus.page.goto("/register");
    const popup = await providerWindow(gus.page, "github");
    await addProviderAccount(popup, gusEmail, "Gus Hub");
    // GitHub doesn't vouch for his email address, so he confirms it first;
    // then he's found by it and by his GitHub account.
    await confirmOnPanel(gus.page, gusEmail);
    await expect(visible(gus.page.getByTestId("header-profile"))).toBeVisible();
    // Sign-up doesn't ask; the Friends tab does, and he says yes.
    await openPeople(gus.page);
    await gus.page.getByTestId("findable-yes").click();
    const gusAccount = await lookupAccount(gusEmail);
    const gusGithubId = gusAccount.providerUserInfo?.find((p) => p.providerId === "github.com")?.rawId ?? "";
    expect(gusGithubId).toMatch(/^[1-9]\d{8}$/);
    await expectEntry(`github:${gusGithubId}`, gusAccount.localId);
    await expectEntry(emailKey(gusEmail), gusAccount.localId);
    expect((await findByEntries()).filter((e) => e.uid === gusAccount.localId)).toHaveLength(2);

    // Ann has a password account, and follows Gus and someone else on GitHub.
    const { context, page } = await newPage(browser);
    await useRealProviderRules(page, { numericIds: true });
    const csp = await trackCspViolations(page);
    const errors = trackErrors(page);
    const tokens: string[] = [];
    await context.route("https://api.github.com/user/following**", async (route) => {
      const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, accept" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      tokens.push(route.request().headers().authorization ?? "");
      await route.fulfill({ json: [{ login: "gus", id: Number(gusGithubId) }, { login: "someone", id: 583231 }], headers: cors });
    });
    const ann = uniqueUser("hubann");
    await register(page, ann);
    await openPeople(page);
    const [github] = await Promise.all([page.waitForEvent("popup"), page.getByTestId("find-from-github").click()]);
    await github.waitForLoadState("domcontentloaded");
    await addProviderAccount(github, `hubann_${stamp()}@example.com`, "Ann on GitHub");
    const results = page.getByTestId("find-results");
    await expect(results.getByTestId("find-results-summary")).toHaveText("1 person you know is on eyelevel");
    await expect(results).toContainText("Gus Hub");
    await expect(results).toContainText("Checked 2 GitHub accounts.");
    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toMatch(/^Bearer .+/);
    await results.getByTestId(`add-friend-${gusAccount.localId}`).click();
    await expect(toast(page)).toContainText("Friend request sent to Gus Hub");

    // GitHub stays connected: it's a way to sign in now, and the next look asks GitHub again.
    await openProfileSection(page, "account");
    await expect(page.getByTestId("sign-in-methods")).toHaveText("You can sign in with your password or GitHub.");
    expect(csp).toEqual([]);
    expect(errors).toEqual([]);
    await gus.context.close();
    await context.close();
  });
});
