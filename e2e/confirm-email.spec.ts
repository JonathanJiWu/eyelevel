import type { Page } from "@playwright/test";
import {
  addProviderAccount,
  AUTH_EMULATOR,
  confirmEmail,
  expect,
  FIRESTORE_EMULATOR,
  lookupAccount,
  PROJECT,
  providerWindow,
  signIn,
  signOut,
  test,
  trackErrors,
  uniqueUser,
  visible,
  type TestUser,
} from "./helpers";

/** A call to the Auth emulator's REST API, as an app (not an admin) would make it. */
async function auth<T>(path: string, body: object): Promise<T> {
  const res = await fetch(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/${path}?key=demo-api-key`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as T & { error?: { message: string } };
  if (!res.ok) throw new Error(`${path}: ${json.error?.message ?? res.status}`);
  return json;
}

/**
 * Someone signs in to the account with its password and adds their own GitHub
 * account to it (as Firebase lets any signed-in client do).
 */
async function addSomeonesGitHub(email: string, password: string, githubEmail: string) {
  const { idToken } = await auth<{ idToken: string }>("accounts:signInWithPassword", { email, password, returnSecureToken: true });
  const github = JSON.stringify({ sub: `gh-${Date.now()}`, email: githubEmail, email_verified: true });
  await auth("accounts:signInWithIdp", {
    idToken,
    requestUri: "http://localhost",
    postBody: `providerId=github.com&id_token=${encodeURIComponent(github)}`,
    returnSecureToken: true,
  });
}

async function signInMethods(email: string) {
  return ((await lookupAccount(email)).providerUserInfo ?? []).map((p) => p.providerId).sort();
}

async function hasProfile(uid: string) {
  const res = await fetch(`${FIRESTORE_EMULATOR}/v1/projects/${PROJECT}/databases/(default)/documents/profiles/${uid}`, {
    headers: { Authorization: "Bearer owner" },
  });
  return res.ok;
}

test.describe("confirming your email address", () => {
  test("a new account is set up only once its address is confirmed; a way in added before then is removed", async ({ page }) => {
    const errors = trackErrors(page);
    const user = uniqueUser("cora");
    await page.goto("/register");
    await page.getByTestId("register-name").fill(user.displayName);
    await page.getByTestId("register-username").fill(user.username);
    await page.getByTestId("register-email").fill(user.email);
    await page.getByTestId("register-password").fill(user.password);
    await page.getByTestId("register-confirm").fill(user.password);
    await expect(page.getByText(`@${user.username} is available`)).toBeVisible();
    await page.getByTestId("register-submit").click();

    const panel = page.getByTestId("confirm-email");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(user.email);
    await page.getByTestId("confirm-email-check").click();
    await expect(page.getByTestId("confirm-email-not-yet")).toBeVisible();

    // Nothing is set up meanwhile.
    const { localId } = await lookupAccount(user.email);
    expect(await hasProfile(localId)).toBe(false);

    // Before the address is confirmed, someone adds their GitHub to the account.
    await addSomeonesGitHub(user.email, user.password, "stranger@example.com");
    expect(await signInMethods(user.email)).toEqual(["github.com", "password"]);

    // Its owner opens the link: GitHub is taken off, and a new password asked for.
    await confirmEmail(user.email);
    await page
      .getByTestId("confirm-email-check")
      .click({ timeout: 3000 })
      .catch(() => undefined);
    const removed = page.getByTestId("removed-sign-ins");
    await expect(removed).toBeVisible();
    await expect(removed).toContainText("GitHub (stranger@example.com) could also sign in to this account");
    expect(await signInMethods(user.email)).toEqual(["password"]);
    await page.getByTestId("removed-new-password").fill("brandnew2025");
    await page.getByTestId("removed-confirm-password").fill("brandnew2025");
    await page.getByTestId("removed-save-password").click();
    await expect(removed).toHaveCount(0);

    // Then the account is set up as chosen on the form.
    await expect(visible(page.getByTestId("header-profile"))).toBeVisible();
    await page.goto("/profile");
    await expect(page.getByTestId("profile-username")).toHaveText(`@${user.username}`);
    await expect(page.getByTestId("sign-in-methods")).toHaveText("You can sign in with your password.");
    await signOut(page);
    await signIn(page, { ...user, password: "brandnew2025" });
    expect(errors).toEqual([]);
  });

  /**
   * An account made on the website before the form checked names: the names it
   * chose wait on this device until the address is confirmed. Confirms it, signs
   * in and opens the profile.
   */
  async function registeredBeforeTheCheck(page: Page, user: TestUser, chosen: { displayName: string; username: string }) {
    const { idToken } = await auth<{ idToken: string }>("accounts:signUp", { email: user.email, password: user.password, returnSecureToken: true });
    await auth("accounts:sendOobCode", { requestType: "VERIFY_EMAIL", idToken });
    await page.goto("/login");
    const registration = JSON.stringify({ email: user.email, ...chosen });
    await page.evaluate((value) => localStorage.setItem("eyelevel.pendingRegistration", value), registration);
    await confirmEmail(user.email);
    await signIn(page, user);
    await visible(page.getByTestId("header-profile")).click();
  }

  test("an account that chose a username the word filter refuses is still set up, with one that's allowed", async ({ page }) => {
    const errors = trackErrors(page);
    const user = uniqueUser("early");
    await registeredBeforeTheCheck(page, user, { displayName: user.displayName, username: "dickhead" });
    await expect(page.getByText(/^@dickhead isn't allowed, so you're @member\d{4}\. You can change it in your profile\.$/)).toBeVisible();
    await expect(page.getByTestId("profile-username")).toHaveText(/^@member\d{4}$/);
    await expect(page.getByTestId("profile-name")).toHaveText(user.displayName);
    expect(errors).toEqual([]);
  });

  test("an account whose display name the word filter refuses keeps its username, and is set up as Film fan", async ({ page }) => {
    const errors = trackErrors(page);
    const user = uniqueUser("early");
    // Longer than the 14 characters a generated username is cut to.
    expect(user.username.length).toBeGreaterThanOrEqual(15);
    await registeredBeforeTheCheck(page, user, { displayName: "you n1gger", username: user.username });
    await expect(page.getByText("Your display name isn't allowed, so it's Film fan. You can change it in your profile.")).toBeVisible();
    await expect(page.getByTestId("profile-username")).toHaveText(`@${user.username}`);
    await expect(page.getByTestId("profile-name")).toHaveText("Film fan");
    expect(errors).toEqual([]);
  });

  test("signing in with Google to an account someone else made with your address removes their ways in", async ({ page }) => {
    const errors = trackErrors(page);
    const email = `gia_${Date.now().toString(36)}@example.com`;
    // Someone makes an account with this address (never confirmed) and adds their GitHub.
    await auth("accounts:signUp", { email, password: "stranger123", returnSecureToken: true });
    await addSomeonesGitHub(email, "stranger123", "stranger@example.com");

    // The address's owner signs in with Google, which proves the address is theirs.
    // Firebase itself then drops the unconfirmed password, but not the GitHub
    // account: eyelevel removes that.
    await page.goto("/login");
    const popup = await providerWindow(page, "google");
    await addProviderAccount(popup, email, "Gia Owner");
    const removed = page.getByTestId("removed-sign-ins");
    await expect(removed).toBeVisible();
    await expect(removed).toContainText("We removed GitHub");
    await expect(removed).toContainText("GitHub (stranger@example.com) could also sign in to this account");
    expect(await signInMethods(email)).toEqual(["google.com"]);
    await page.getByTestId("removed-ok").click();
    await expect(removed).toHaveCount(0);
    await expect(visible(page.getByTestId("header-profile"))).toBeVisible();

    // The other person's password doesn't get in any more.
    await expect(auth("accounts:signInWithPassword", { email, password: "stranger123", returnSecureToken: true })).rejects.toThrow();
    expect(errors).toEqual([]);
  });
});
