import {
  addProviderAccount,
  confirmOnPanel,
  expect,
  lookupAccount,
  newPage,
  oobCodes,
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
} from "./helpers";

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
    await page.getByTestId("register-confirm").fill("different");
    await page.getByTestId("register-submit").click();
    await expect(page.getByText("Enter a valid email address.")).toBeVisible();
    await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
    await expect(page.getByText("Passwords don't match.")).toBeVisible();

    await register(page, user);
    await expect(page).toHaveURL(/\/$/);

    // Profile data persisted.
    await page.goto("/profile");
    await expect(page.getByTestId("profile-name")).toHaveText(user.displayName);
    await expect(page.getByTestId("profile-username")).toHaveText(`@${user.username}`);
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
    await page.getByTestId("register-confirm").fill(user.password);

    // Usernames get the whole word list; display names, people's real names, only slurs.
    await page.getByTestId("register-name").fill("Dick Smith");
    await page.getByTestId("register-username").fill("dickhead");
    await expect(page.getByText("@dickhead is available")).toBeVisible();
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
    await page.getByTestId("register-confirm").fill(second.password);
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
    await page.goto("/profile");
    await page.getByTestId("change-password").click();
    await page.getByTestId("current-password").fill(user.password);
    await page.getByTestId("new-password").fill("newpass2025");
    await page.getByTestId("confirm-new-password").fill("newpass2025");
    await page.getByTestId("submit-password-change").click();
    await expect(page.getByText("Password changed")).toBeVisible();

    await signOut(page);
    await signIn(page, { ...user, password: "newpass2025" });

    await page.goto("/profile");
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
    await page.goto("/profile");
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
    await page.goto("/profile");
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

  test("the privacy page explains what's stored and how to delete it, and the auth pages link to it", async ({ page }) => {
    await page.goto("/login");
    await page.getByTestId("auth-privacy-link").click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
    await expect(page.getByTestId("privacy-delete")).toContainText("Delete account");
    const response = await page.request.get("/privacy");
    expect(response.status()).toBe(200);
  });
});
