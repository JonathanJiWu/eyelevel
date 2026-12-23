import { defineConfig, devices } from "@playwright/test";

/**
 * Run through `npm run test:e2e`, which starts the mock TMDB API, Firebase
 * emulators and the production server before invoking Playwright.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 2,
  retries: 0,
  reporter: [["list"]],
  outputDir: "test-results/playwright",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3200",
    trace: "off",
    screenshot: "only-on-failure",
    viewport: { width: 1280, height: 860 },
    actionTimeout: 15_000,
  },
  projects: [
    { name: "chromium", testIgnore: /editorial\.spec\.ts/, use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 860 } } },
    // Lists published in the Editor's Choice tests appear on every Discover
    // page, above the films, which would move them under other tests' clicks
    // and measurements. So those tests run on their own, after the rest (and
    // are skipped when another test has failed).
    // Safari's engine on an iPhone, and Firefox on a computer: the smoke tests
    // and Swipe together. CI installs these browsers and turns them on with
    // E2E_OTHER_BROWSERS=1 (the tests also open phones and computers of their own).
    ...(process.env.E2E_OTHER_BROWSERS
      ? [
          { name: "webkit-iphone", testMatch: /(smoke|swipe)\.spec\.ts/, use: { ...devices["iPhone 13"] } },
          { name: "firefox", testMatch: /(smoke|swipe)\.spec\.ts/, use: { ...devices["Desktop Firefox"], viewport: { width: 1280, height: 860 } } },
        ]
      : []),
    {
      name: "editorial",
      testMatch: /editorial\.spec\.ts/,
      dependencies: ["chromium"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 860 } },
    },
    // Screenshots of every screen for a UI audit, before and after a redesign
    // (e2e/audit/screens.audit.ts; it opens phones and a computer of its own),
    // and the frozen guard (e2e/audit/frozen.audit.ts), whose baselines are
    // its snapshots: <folder>/<viewport>/<scheme>/<region>.png, git-ignored.
    // Only with E2E_AUDIT=1, never in the default run: its files end in
    // .audit.ts, which the other projects' file patterns don't match.
    ...(process.env.E2E_AUDIT
      ? [
          {
            name: "audit",
            testDir: "./e2e/audit",
            testMatch: /\.audit\.ts$/,
            snapshotPathTemplate: `${process.env.FROZEN_DIR ?? ".superpowers/sdd/2026-12-23-declutter/audit/frozen"}/{arg}{ext}`,
            use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 860 } },
          },
        ]
      : []),
  ],
});
