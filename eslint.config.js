// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");
const globals = require("globals");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*", "dist-*/*", "android/*", "ios/*", "test-results/*", "playwright-report/*", ".expo/*"],
  },
  {
    files: ["scripts/**/*.js", "server/**/*.js", "api/**/*.js", "*.config.js"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["tests/**/*.ts", "e2e/**/*.ts"],
    languageOptions: { globals: { ...globals.jest, ...globals.node } },
    // Playwright fixtures receive a `use` callback, which is not React's use().
    rules: { "react-hooks/rules-of-hooks": "off" },
  },
  {
    rules: {
      // React Compiler readiness rule (the app doesn't use the compiler). The
      // flagged effects deliberately reset state when their inputs change
      // (subscriptions, fetches) or flag hydration, and are covered by E2E tests.
      "react-hooks/set-state-in-effect": "off",
    },
  },
  {
    files: ["app/**/*.{ts,tsx}", "src/**/*.{ts,tsx}"],
    ignores: ["src/components/ui/icons.ts"],
    rules: {
      // The icon sets in @expo/vector-icons bring whole fonts (Material Icons
      // alone is 357 KB). Icons come from the trimmed set instead.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@expo/vector-icons", "@expo/vector-icons/*", "!@expo/vector-icons/createIconSet"],
              message: "Import icons from @/src/components/ui/icons (a trimmed font; `npm run fonts` adds new icons).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["app/**/*.{ts,tsx}", "src/**/*.{ts,tsx}"],
    ignores: ["src/lib/firebaseServices.ts", "src/lib/firebaseAuth.ts", "src/lib/firebaseAuth.native.ts", "src/lib/appCheck.web.ts"],
    rules: {
      // The Firebase SDK loads after the page starts (src/lib/firebaseSdk.ts);
      // importing it anywhere else would put it back in every page's scripts.
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["firebase/*", "@firebase/*"],
              allowTypeImports: true,
              message: "Import Firestore and Auth functions from @/src/lib/firestore and @/src/lib/auth (types can come from firebase/*).",
            },
          ],
        },
      ],
    },
  },
]);
