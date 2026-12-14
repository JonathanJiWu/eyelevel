import type { Page } from "@playwright/test";
import { AUTH_EMULATOR, expect, newPage, oobCodes, register, signedOutHeader, signIn, signOut, test, toast, trackErrors, uniqueUser, visible } from "./helpers";

type Provider = "google" | "github" | "facebook" | "x";

/**
 * Runs `open` (by default: clicks "Continue with <provider>") and returns the
 * Auth emulator's sign-in window, which stands in for Google, GitHub, Facebook and X.
 */
async function providerWindow(page: Page, provider: Provider, open = () => page.getByTestId(`${provider}-sign-in`).click()) {
  const [popup] = await Promise.all([page.waitForEvent("popup"), open()]);
  await popup.waitForLoadState("domcontentloaded");
  return popup;
}

/** In the emulator's X window, this email address stands for an X account that shares none. */
const NO_EMAIL = "nobody@no-email.invalid";

/**
 * Makes the emulator's GitHub, Facebook and X sign-in windows behave like the real ones.
 *
 * In production Firebase doesn't treat GitHub, Facebook or X as proof that someone
 * owns an email address, so when that address already has an account it refuses the
 * sign-in and asks for the usual one first. The emulator's window marks every
 * address as verified, which makes it quietly sign in to the existing account
 * instead. It also returns only an ID token, while the real sites return an access
 * token (X, on OAuth 1.0, a token secret too), which is what the app keeps to
 * connect the provider later. And X shares an email address only if it has one and
 * the X app may ask for it, while the emulator's window always needs one: with
 * NO_EMAIL it leaves the address out.
 */
async function useRealProviderRules(page: Page) {
  await page.context().route(`${AUTH_EMULATOR}/emulator/auth/handler?**`, async (route) => {
    const provider = new URL(route.request().url()).searchParams.get("providerId");
    const response = await route.fetch();
    let body = await response.text();
    if (provider === "github.com" || provider === "facebook.com" || provider === "twitter.com") {
      const unverified = body.replace("email_verified: true,", "email_verified: false,");
      const withAccessToken = unverified.replace(
        "url += '&id_token=' + urlEncodedIdToken;",
        "url += '&id_token=' + urlEncodedIdToken + '&access_token=' + urlEncodedIdToken;",
      );
      // Fail loudly if a newer emulator changes the code this relies on.
      expect(unverified, "emulator sign-in window changed").not.toBe(body);
      expect(withAccessToken, "emulator sign-in window changed").not.toBe(unverified);
      body = withAccessToken;
    }
    if (provider === "twitter.com") {
      const emailOptional = body.replace("if (email) claims.email = email;", `if (email && email !== "${NO_EMAIL}") claims.email = email;`);
      expect(emailOptional, "emulator sign-in window changed").not.toBe(body);
      body = emailOptional;
    }
    await route.fulfill({ response, body });
  });
  await page.context().route(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?**`, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch();
    const json = (await response.json().catch(() => null)) as { providerId?: string; oauthAccessToken?: string; oauthTokenSecret?: string } | null;
    if (json?.providerId !== "twitter.com" || !json.oauthAccessToken) return route.fulfill({ response });
    await route.fulfill({ response, json: { ...json, oauthTokenSecret: "emulator-token-secret" } });
  });
}

/** In the emulator's sign-in window, creates a new provider account. */
async function addProviderAccount(popup: Page, email: string, name: string) {
  await popup.locator("#add-account-button").click();
  await popup.locator("#email-input").fill(email);
  await popup.locator("#display-name-input").fill(name);
  await popup.locator("#sign-in").click();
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
    for (const provider of ["google", "github", "facebook", "x"]) await expect(page.getByTestId(`${provider}-sign-in`)).toBeVisible();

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

  test("X signs in too, with or without an email address; one whose email already has an account is connected after the usual sign-in", async ({
    page,
  }) => {
    const errors = trackErrors(page);
    await useRealProviderRules(page);
    const user = uniqueUser("xan");
    await register(page, user);
    await signOut(page);

    // X with the same email can't sign in on its own; signing in the usual way connects it.
    await page.goto("/login");
    let popup = await providerWindow(page, "x");
    await addProviderAccount(popup, user.email, "Xan on X");
    await expect(page.getByText("You already have an eyelevel account with this email.", { exact: false })).toBeVisible();
    await page.getByTestId("login-email").fill(user.email);
    await page.getByTestId("login-password").fill(user.password);
    await page.getByTestId("login-submit").click();
    await expect(toast(page)).toContainText("X is now connected to your account");
    await page.goto("/profile");
    await expect(page.getByTestId("sign-in-methods")).toHaveText("You can sign in with your password or X.");

    // From now on X signs straight in to the same account.
    await signOut(page);
    await page.goto("/login");
    popup = await providerWindow(page, "x");
    await popup.getByText(user.email).click();
    await expect(visible(page.getByTestId("header-profile"))).toBeVisible();
    await page.goto("/profile");
    await expect(page.getByTestId("profile-username")).toHaveText(`@${user.username}`);
    await signOut(page);

    // An X account that shares no email address gets an account without one; deleting it is confirmed with X.
    const name = `Xia ${Date.now().toString(36).slice(-5)}`;
    await page.goto("/register");
    popup = await providerWindow(page, "x");
    await addProviderAccount(popup, NO_EMAIL, name);
    await expect(visible(page.getByTestId("header-profile"))).toBeVisible();
    await page.goto("/profile");
    await expect(page.getByTestId("profile-name")).toHaveText(name);
    await expect(page.getByTestId("profile-email")).toHaveCount(0);
    await expect(page.getByTestId("sign-in-methods")).toHaveText("You can sign in with X.");
    await page.getByTestId("delete-account").click();
    await expect(page.getByText("You’ll confirm with X in a pop-up window.")).toBeVisible();
    await page.getByTestId("delete-confirm-text").fill("DELETE");
    popup = await providerWindow(page, "x", () => page.getByTestId("confirm-delete-account").click());
    await popup.getByText(name).click();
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
