import type { Locator } from "@playwright/test";
import {
  addProviderAccount,
  confirmOnPanel,
  expect,
  expectFits,
  FIRESTORE_EMULATOR,
  lookupAccount,
  newPage,
  oobCodes,
  openProfileSection,
  PROJECT,
  providerWindow,
  register,
  signedOutHeader,
  signIn,
  signOut,
  test,
  toast,
  trackErrors,
  uniqueUser,
  useRealProviderRules,
  visible,
  type TestUser,
} from "./helpers";

const REWORD = "Please reword this: it includes words eyelevel doesn't allow.";

/** The error under a form field, found from the test id of its input. */
const fieldMessage = (scope: Locator, testId: string) => scope.getByTestId(testId).locator("xpath=ancestor::div[2]").getByRole("alert");

/**
 * Gives an account names it could have had from before the word filter, which
 * it now refuses, as an admin (the app itself refuses them): its username
 * claim moves to the new name, as the app's own renames do.
 */
async function namesFromBeforeTheFilter(user: TestUser, names: { username: string; displayName: string }) {
  const { localId: uid } = await lookupAccount(user.email);
  const root = `projects/${PROJECT}/databases/(default)/documents`;
  const lower = names.username.toLowerCase();
  const res = await fetch(`${FIRESTORE_EMULATOR}/v1/${root}:commit`, {
    method: "POST",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({
      writes: [
        { update: { name: `${root}/usernames/${lower}`, fields: { uid: { stringValue: uid }, createdAt: { timestampValue: new Date().toISOString() } } } },
        { delete: `${root}/usernames/${user.username.toLowerCase()}` },
        {
          update: {
            name: `${root}/profiles/${uid}`,
            fields: {
              username: { stringValue: names.username },
              usernameLower: { stringValue: lower },
              displayName: { stringValue: names.displayName },
              displayNameLower: { stringValue: names.displayName.toLowerCase() },
            },
          },
          updateMask: { fieldPaths: ["username", "usernameLower", "displayName", "displayNameLower"] },
        },
      ],
    }),
  });
  expect(res.ok, await res.text()).toBe(true);
}

test.describe("authentication", () => {
  test("registration validates input, then creates a persistent session", async ({ page }) => {
    const errors = trackErrors(page);
    const user = uniqueUser("ana");
    await page.goto("/register");

    // Client-side validation.
    await page.getByTestId("register-submit").click();
    await expect(page.getByText("Enter a display name.")).toBeVisible();
    await expect(page.getByText("Enter your email address.")).toBeVisible();
    await page.getByTestId("register-email").fill("not-an-email");
    await page.getByTestId("register-password").fill("short");
    await page.getByTestId("register-submit").click();
    await expect(page.getByText("Enter a valid email address.")).toBeVisible();
    await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
    // No second field: the eye button shows what was typed.
    await expect(page.getByTestId("register-confirm")).toHaveCount(0);
    await page.getByTestId("register-password").fill("typed-password1");
    await expect(page.getByTestId("register-password")).toHaveJSProperty("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(page.getByTestId("register-password")).toHaveJSProperty("type", "text");
    await expect(page.getByTestId("register-password")).toHaveValue("typed-password1");

    await register(page, user);
    await expect(page).toHaveURL(/\/$/);

    // Profile data persisted.
    await page.goto("/profile");
    await expect(page.getByTestId("profile-name")).toHaveText(user.displayName);
    await expect(page.getByTestId("profile-username")).toHaveText(`@${user.username}`);
    // The email is inside Account, not under the name.
    await expect(page.getByTestId("profile-email")).toHaveCount(0);
    await openProfileSection(page, "account");
    await expect(page.getByTestId("profile-email")).toContainText(user.email);

    // Session survives a full reload.
    await page.reload();
    await expect(page.getByTestId("profile-name")).toHaveText(user.displayName);

    // Logout clears the session and protects private pages.
    await signOut(page);
    await page.goto("/profile");
    await expect(page.getByTestId("sign-in-prompt")).toBeVisible();

    // Wrong password is rejected with a clear message; correct password works.
    await page.goto("/login");
    await page.getByTestId("login-email").fill(user.email);
    await page.getByTestId("login-password").fill("wrongpass123");
    await page.getByTestId("login-submit").click();
    await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
    await page.getByTestId("login-password").fill(user.password);
    await page.getByTestId("login-submit").click();
    await expect(visible(page.getByTestId("header-profile"))).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("the sign-up form refuses names the word filter refuses, before any account is made", async ({ page }) => {
    const user = uniqueUser("reword");
    const message = "Please reword this: it includes words eyelevel doesn't allow.";
    await page.goto("/register");
    await page.getByTestId("register-email").fill(user.email);
    await page.getByTestId("register-password").fill(user.password);

    // Usernames get the whole word list; display names, people's real names, only slurs.
    await page.getByTestId("register-name").fill("Dick Smith");
    await page.getByTestId("register-username").fill("dickhead");
    // The availability hint asks the filter too, so it never says "@dickhead is available".
    await expect(page.getByText(message)).toHaveCount(1);
    await expect(page.getByText("@dickhead is available")).toHaveCount(0);
    await page.getByTestId("register-submit").click();
    await expect(page.getByText(message)).toHaveCount(1);
    await expect(page.getByTestId("register-username")).toHaveValue("dickhead");
    await expect(page).toHaveURL(/\/register/);
    await expect(lookupAccount(user.email)).rejects.toThrow(`No account for ${user.email}`);

    await page.getByTestId("register-name").fill("you n1gger");
    await page.getByTestId("register-username").fill(user.username);
    await page.getByTestId("register-submit").click();
    await expect(page.getByText(message)).toHaveCount(1);
    await expect(page.getByText(`@${user.username} is available`)).toBeVisible();
    await expect(lookupAccount(user.email)).rejects.toThrow(`No account for ${user.email}`);

    // Reworded, the account is made.
    await page.getByTestId("register-name").fill("Dick Smith");
    await page.getByTestId("register-submit").click();
    await expect(page.getByTestId("confirm-email")).toBeVisible();
    expect((await lookupAccount(user.email)).localId).toBeTruthy();
  });

  test("someone whose old names the word filter now refuses can still edit their profile; a new name it refuses is pointed out on its field", async ({ page }) => {
    const errors = trackErrors(page);
    const user = uniqueUser("enrique");
    await register(page, user);
    // Social sign-up made usernames from real names before there was a filter.
    const old = { username: `dick_${Date.now().toString(36)}`, displayName: "Kike Hernández" };
    await namesFromBeforeTheFilter(user, old);
    await page.goto("/profile");
    await expect(page.getByTestId("profile-username")).toHaveText(`@${old.username}`);

    // The rest of the profile can be edited; the old names stay as they are.
    await page.getByTestId("edit-profile").click();
    const sheet = page.getByTestId("edit-profile-sheet");
    await sheet.getByTestId("profile-bio").fill("Baseball films, mostly.");
    await sheet.getByTestId("save-profile").click();
    await expect(toast(page)).toContainText("Profile updated");
    await expect(sheet).toHaveCount(0);
    await expect(page.getByTestId("profile-name")).toHaveText(old.displayName);
    await expect(page.getByText("Baseball films, mostly.")).toBeVisible();

    // A new username the filter refuses is pointed out while typing, and a bio on saving, each on its own field.
    await page.getByTestId("edit-profile").click();
    await sheet.getByTestId("profile-username-input").fill("cockpit");
    await expect(fieldMessage(sheet, "profile-username-input")).toHaveText(REWORD);
    await sheet.getByTestId("profile-username-input").fill(old.username);
    await expect(fieldMessage(sheet, "profile-username-input")).toHaveCount(0);
    await sheet.getByTestId("profile-bio").fill("a k1ke");
    await sheet.getByTestId("save-profile").click();
    await expect(fieldMessage(sheet, "profile-bio")).toHaveText(REWORD);
    await expect(sheet.getByText(REWORD)).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test("duplicate emails and taken usernames are rejected", async ({ browser }) => {
    const first = uniqueUser("dup");
    const one = await newPage(browser);
    await register(one.page, first);
    await one.context.close();

    const { context, page } = await newPage(browser);
    await page.goto("/register");
    await page.getByTestId("register-name").fill("Someone Else");
    await page.getByTestId("register-username").fill(first.username);
    await expect(page.getByText(`@${first.username} is already taken.`)).toBeVisible();

    const second = uniqueUser("dup");
    await page.getByTestId("register-username").fill(second.username);
    await page.getByTestId("register-email").fill(first.email);
    await page.getByTestId("register-password").fill(second.password);
    await expect(page.getByText(`@${second.username} is available`)).toBeVisible();
    await page.getByTestId("register-submit").click();
    await expect(page.getByText(/An account with this email already exists/)).toBeVisible();
    await context.close();
  });

  test("password reset sends a reset email without revealing account existence", async ({ browser, page }) => {
    const user = uniqueUser("reset");
    const other = await newPage(browser);
    await register(other.page, user);
    await other.context.close();

    await page.goto("/login");
    await page.getByTestId("login-email").fill(user.email);
    await page.getByTestId("forgot-password-link").click();
    await expect(page).toHaveURL(/forgot-password/);
    await expect(page.getByTestId("reset-email")).toHaveValue(user.email);
    await page.getByTestId("reset-submit").click();
    await expect(page.getByTestId("reset-sent")).toBeVisible();
    await expect.poll(async () => (await oobCodes(user.email)).some((c) => c.requestType === "PASSWORD_RESET")).toBe(true);

    // Unknown address: same neutral confirmation.
    await page.getByTestId("reset-email").fill(`nobody_${Date.now()}@example.com`);
    await page.getByTestId("reset-submit").click();
    await expect(page.getByTestId("reset-sent")).toBeVisible();
  });

  test("protected pages ask to sign in and return afterwards; external redirects are blocked", async ({ browser, page }) => {
    const user = uniqueUser("guard");
    const other = await newPage(browser);
    await register(other.page, user);
    await other.context.close();

    await page.goto("/lists");
    await expect(page.getByTestId("sign-in-prompt")).toBeVisible();
    await page.getByRole("button", { name: "Sign in or create an account" }).click();
    await expect(page).toHaveURL(/\/login\?redirect=%2Flists/);
    await page.getByTestId("login-email").fill(user.email);
    await page.getByTestId("login-password").fill(user.password);
    await page.getByTestId("login-submit").click();
    await expect(page).toHaveURL(/\/lists$/);
    await expect(visible(page.getByTestId("create-list"))).toBeVisible();

    await signOut(page);
    await page.goto(`/login?redirect=${encodeURIComponent("https://evil.example/phish")}`);
    await page.getByTestId("login-email").fill(user.email);
    await page.getByTestId("login-password").fill(user.password);
    await page.getByTestId("login-submit").click();
    await expect(visible(page.getByTestId("header-profile"))).toBeVisible();
    expect(new URL(page.url()).host).toBe(new URL(test.info().project.use.baseURL!).host);
  });

  test("users can change their password and delete their account", async ({ page }) => {
    const user = uniqueUser("acct");
    await register(page, user);
    await openProfileSection(page, "account");
    await page.getByTestId("change-password").click();
    await page.getByTestId("current-password").fill(user.password);
    await page.getByTestId("new-password").fill("newpass2025");
    await page.getByTestId("confirm-new-password").fill("newpass2025");
    await page.getByTestId("submit-password-change").click();
    await expect(page.getByText("Password changed")).toBeVisible();

    await signOut(page);
    await signIn(page, { ...user, password: "newpass2025" });

    await openProfileSection(page, "account");
    await page.getByTestId("delete-account").click();
    await page.getByTestId("delete-password").fill("newpass2025");
    await expect(page.getByTestId("confirm-delete-account")).toBeDisabled();
    await page.getByTestId("delete-confirm-text").fill("DELETE");
    await page.getByTestId("confirm-delete-account").click();
    await expect(signedOutHeader(page)).toBeVisible();
    await expect(page).toHaveURL(/:\d+\/$/);

    // The account no longer exists and the username is free again.
    await page.goto("/login");
    await page.getByTestId("login-email").fill(user.email);
    await page.getByTestId("login-password").fill("newpass2025");
    await page.getByTestId("login-submit").click();
    await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
    await page.goto("/register");
    await page.getByTestId("register-username").fill(user.username);
    await expect(page.getByText(`@${user.username} is available`)).toBeVisible();
  });

  test("Google sign-in creates the account on first use, signs back in, and confirms deletion with Google", async ({ page }) => {
    const errors = trackErrors(page);
    const stamp = Date.now().toString(36);
    const email = `gina_${stamp}@example.com`;
    const name = `Gina ${stamp.slice(-4)}`;

    await page.goto("/register");
    for (const provider of ["google", "github", "facebook"]) await expect(page.getByTestId(`${provider}-sign-in`)).toBeVisible();

    // First sign-in: add a new Google account in the emulator's sign-in window.
    await page.goto("/login");
    let popup = await providerWindow(page, "google");
    await addProviderAccount(popup, email, name);
    await expect(visible(page.getByTestId("header-profile"))).toBeVisible();
    await expect(page).toHaveURL(/\/$/);

    // The eyelevel profile is set up from the Google account; there's no password to change.
    await page.goto("/profile");
    await expect(page.getByTestId("profile-name")).toHaveText(name);
    await expect(page.getByTestId("profile-username")).toHaveText(/^@gina_/i);
    await openProfileSection(page, "account");
    await expect(page.getByTestId("profile-email")).toContainText(email);
    await expect(page.getByTestId("sign-in-methods")).toHaveText("You can sign in with Google.");
    await expect(page.getByTestId("change-password")).toHaveCount(0);

    // Signing back in with the same Google account returns to the same profile.
    await signOut(page);
    await page.goto("/login");
    popup = await providerWindow(page, "google");
    await popup.getByText(email).click();
    await expect(visible(page.getByTestId("header-profile"))).toBeVisible();
    await page.goto("/profile");
    await expect(page.getByTestId("profile-name")).toHaveText(name);
    await openProfileSection(page, "account");

    // Deleting the account is confirmed with Google instead of a password.
    await page.getByTestId("delete-account").click();
    await expect(page.getByTestId("delete-password")).toHaveCount(0);
    await expect(page.getByText("You’ll confirm with Google in a pop-up window.")).toBeVisible();
    await page.getByTestId("delete-confirm-text").fill("DELETE");
    popup = await providerWindow(page, "google", () => page.getByTestId("confirm-delete-account").click());
    await popup.getByText(email).click();
    await expect(signedOutHeader(page)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("Google sign-in with a name the word filter refuses still makes the account, and says what changed", async ({ browser }) => {
    const stamp = Date.now().toString(36);
    /** A first Google sign-in, then Profile (opened in the app: the notice isn't kept over a reload). */
    const firstSignIn = async (email: string, name: string) => {
      const { context, page } = await newPage(browser);
      const errors = trackErrors(page);
      await page.goto("/login");
      const popup = await providerWindow(page, "google");
      await addProviderAccount(popup, email, name);
      await visible(page.getByTestId("header-profile")).click();
      return { context, page, errors };
    };

    // A real name is fine as a display name, but the username made from it isn't allowed.
    const dick = await firstSignIn(`dick_${stamp}@example.com`, "Dick Smith");
    await expect(dick.page.getByText(/^@Dick_Smith isn't allowed, so you're @member\d{4}\. You can change it in your profile\.$/)).toBeVisible();
    await expect(dick.page.getByTestId("profile-username")).toHaveText(/^@member\d{4}$/);
    await expect(dick.page.getByTestId("profile-name")).toHaveText("Dick Smith");
    expect(dick.errors).toEqual([]);

    // A display name with a slur becomes Film fan.
    const rude = await firstSignIn(`rude_${stamp}@example.com`, "you n1gger");
    await expect(rude.page.getByText("Your display name isn't allowed, so it's Film fan. You can change it in your profile.")).toBeVisible();
    await expect(rude.page.getByTestId("profile-name")).toHaveText("Film fan");
    expect(rude.errors).toEqual([]);
    await Promise.all([dick.context.close(), rude.context.close()]);
  });

  test("GitHub and Facebook sign in too; one whose email already has an account is connected after the usual sign-in", async ({ page }) => {
    const errors = trackErrors(page);
    await useRealProviderRules(page);
    const user = uniqueUser("hal");
    await register(page, user);
    await signOut(page);

    // GitHub with the same email can't sign in on its own...
    await page.goto("/login");
    let popup = await providerWindow(page, "github");
    await addProviderAccount(popup, user.email, "Hal on GitHub");
    await expect(page.getByText("You already have an eyelevel account with this email.", { exact: false })).toBeVisible();
    await expect(page).toHaveURL(/\/login/);

    // ...signing in the usual way connects it to the account.
    await page.getByTestId("login-email").fill(user.email);
    await page.getByTestId("login-password").fill(user.password);
    await page.getByTestId("login-submit").click();
    await expect(toast(page)).toContainText("GitHub is now connected to your account");
    await openProfileSection(page, "account");
    await expect(page.getByTestId("sign-in-methods")).toHaveText("You can sign in with your password or GitHub.");

    // From now on GitHub signs straight in to the same account.
    await signOut(page);
    await page.goto("/login");
    popup = await providerWindow(page, "github");
    await popup.getByText(user.email).click();
    await expect(visible(page.getByTestId("header-profile"))).toBeVisible();
    await page.goto("/profile");
    await expect(page.getByTestId("profile-username")).toHaveText(`@${user.username}`);
    await signOut(page);

    // Facebook makes a new account from the sign-up page; deleting it is confirmed with Facebook.
    const fbEmail = `fay_${Date.now().toString(36)}@example.com`;
    await page.goto("/register");
    popup = await providerWindow(page, "facebook");
    await addProviderAccount(popup, fbEmail, "Fay Facebook");
    // Facebook doesn't count as a confirmed address: the account waits for one.
    await expect(page.getByTestId("confirm-email-send")).toBeVisible();
    await confirmOnPanel(page, fbEmail);
    await expect(visible(page.getByTestId("header-profile"))).toBeVisible();
    await openProfileSection(page, "account");
    await expect(page.getByTestId("profile-name")).toHaveText("Fay Facebook");
    await expect(page.getByTestId("sign-in-methods")).toHaveText("You can sign in with Facebook.");
    await page.getByTestId("delete-account").click();
    await expect(page.getByText("You’ll confirm with Facebook in a pop-up window.")).toBeVisible();
    await page.getByTestId("delete-confirm-text").fill("DELETE");
    popup = await providerWindow(page, "facebook", () => page.getByTestId("confirm-delete-account").click());
    await popup.getByText(fbEmail).click();
    await expect(signedOutHeader(page)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("Sign in and Create account have no second eyelevel and no box, About at the bottom, and Create account has no Confirm password or Let friends find me", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const path of ["/login", "/register", "/forgot-password"]) {
      await test.step(path, async () => {
        await page.goto(path);
        const form = page.getByTestId("auth-form");
        await expect(form).toBeVisible();
        // The top bar has the wordmark; the form doesn't repeat it.
        await expect(form.getByText(/^eyelevel$/i)).toHaveCount(0);
        // The title leads the column, and nothing draws a box around the form.
        await expect(form.getByRole("heading").first()).toBeVisible();
        const box = await form.evaluate((el) => {
          const style = getComputedStyle(el);
          return {
            border: style.borderTopWidth,
            background: style.backgroundColor,
          };
        });
        expect(box.border).toBe("0px");
        expect(box.background).toBe("rgba(0, 0, 0, 0)");
        // About is below the form.
        const about = page.getByTestId("about-card");
        await expect(about).toBeVisible();
        const formBox = (await form.boundingBox())!;
        const aboutBox = (await about.boundingBox())!;
        expect(aboutBox.y).toBeGreaterThanOrEqual(formBox.y + formBox.height);
        await expect(page.getByTestId("auth-privacy-link")).toHaveCount(0);
      });
    }
    await page.goto("/register");
    await expect(page.getByTestId("register-confirm")).toHaveCount(0);
    await expect(page.getByText("Confirm password")).toHaveCount(0);
    await expect(page.getByTestId("register-findable")).toHaveCount(0);
    await expect(page.getByText("Let friends find me")).toHaveCount(0);
    // The agreement stays, right under Create account.
    await expect(page.getByTestId("register-submit")).toBeVisible();
    await expect(page.getByText(/Community rules/).first()).toBeVisible();
  });

  test("the sign-in pages fit the smallest phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const path of ["/login", "/register", "/forgot-password"]) {
      await page.goto(path);
      await expect(page.getByTestId("auth-form")).toBeVisible();
      await expectFits(page);
    }
  });

  test("every sign-in prompt is a title and one line", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const path of ["/lists", "/friends", "/import", "/diary/x"]) {
      await page.goto(path);
      const prompt = visible(page.getByTestId("sign-in-prompt"));
      await expect(prompt).toBeVisible();
      const message = prompt.getByTestId("sign-in-prompt-message");
      await expect(message, path).toBeVisible();
      expect((await message.textContent())!.length, path).toBeLessThanOrEqual(55);
      const lines = await message.evaluate((el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
      expect(lines, `${path}: the message is one line`).toBeLessThan(1.5);
      await expect(prompt.getByRole("button", { name: "Sign in or create an account" })).toBeVisible();
    }
  });

  test("the privacy page explains what's stored and how to delete it, and the auth pages link to it", async ({ page }) => {
    await page.goto("/login");
    await page.getByTestId("about-card").getByTestId("about-privacy").click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
    const deleting = page.getByTestId("privacy-delete");
    await expect(deleting).toContainText("open your profile (the picture at the top right) → Account → Delete account");
    await expect(deleting.getByRole("link", { name: "your profile" })).toHaveAttribute("href", "/profile");
    const response = await page.request.get("/privacy");
    expect(response.status()).toBe(200);
  });
});
