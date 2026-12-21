// Learn more https://docs.expo.dev/guides/customizing-metro
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Firebase ships CommonJS builds with the .cjs extension (already a default
// in recent Expo SDKs; kept for safety).
if (!config.resolver.sourceExts.includes("cjs")) {
  config.resolver.sourceExts.push("cjs");
}

// Keep generated output (web builds, native projects) and test tooling at the project root out of Metro's
// file map. Paths are anchored to this directory so folders with the same
// name inside node_modules (e.g. package `dist/` builds) are unaffected.
const escape = (value) => value.replace(/[/\\^$.*+?()[\]{}|-]/g, "\\$&");
const projectOnly = ["dist", "dist-e2e", "android", "ios", "e2e", "tests", "test-results", "playwright-report", ".firebase"].map(
  (dir) => new RegExp(`^${escape(path.join(__dirname, dir))}\\/.*$`),
);
const defaults = config.resolver.blockList
  ? Array.isArray(config.resolver.blockList)
    ? config.resolver.blockList
    : [config.resolver.blockList]
  : [];
config.resolver.blockList = [...defaults, ...projectOnly];

// The word filter loads obscenity with import() (src/lib/moderation.ts), so
// Metro takes the "import" entry of its package exports on the website:
// dist/index.mjs, a wrapper whose `import mod from "./index.js"` only works
// with Node's CommonJS interop. In the bundle `mod` is undefined (index.js
// marks itself __esModule), the wrapper throws as it loads, and every check
// fails. Resolve it as a require instead: dist/index.js, the CommonJS build
// that Android (its "react-native" entry) and the unit tests load.
// tests/unit/lazyImports.test.ts checks every package loaded with import().
const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) =>
  (resolveRequest ?? context.resolveRequest)(moduleName === "obscenity" ? { ...context, isESMImport: false } : context, moduleName, platform);

module.exports = config;
