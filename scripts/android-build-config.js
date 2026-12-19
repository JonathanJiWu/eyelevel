#!/usr/bin/env node
/**
 * Prepares and checks an Android build on CI (.github/workflows/android.yml),
 * before `expo prebuild`:
 *
 * - Sets android.versionCode from the version in app.json (1.2.3 → 10203), so
 *   each release installs over the one before it.
 * - Fills in the Firebase values that follow from the project ID in
 *   .firebaserc (auth domain, storage bucket) when they aren't set.
 * - Checks the app's public configuration. Without it the app can't sign in or
 *   load films, so a release stops here; other builds only warn.
 * - Checks that the Firebase API key works outside a browser. A key limited to
 *   websites (or to Android apps) is refused when the app uses it.
 * - For a release, checks that the tag (v1.2.3) matches app.json.
 *
 * Later steps read the results from $GITHUB_ENV and $GITHUB_OUTPUT.
 * Usage (from the repository root): RELEASE=true|false node scripts/android-build-config.js
 */
const fs = require("fs");
const path = require("path");

/** What the app needs to work: Firebase (see isFirebaseConfigured) and the site that serves /api. */
const REQUIRED = {
  EXPO_PUBLIC_FIREBASE_API_KEY: "Firebase API key",
  EXPO_PUBLIC_FIREBASE_APP_ID: "Firebase app ID",
  EXPO_PUBLIC_FIREBASE_PROJECT_ID: "Firebase project ID",
  EXPO_PUBLIC_API_BASE_URL: "Site address (serves /api)",
};
const OPTIONAL = {
  EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: "Firebase auth domain",
  EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET: "Firebase storage bucket",
  EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "Firebase messaging sender ID",
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: "Google sign-in (web client ID)",
};

/** An OAuth client ID as Google writes it: 1234567890-abc123.apps.googleusercontent.com. */
const GOOGLE_CLIENT_ID = /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/;

/** Android's version code for a version like 1.2.3: 10203. Minor and patch go up to 99. */
function versionCode(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version));
  if (!match) throw new Error(`"version" in app.json must look like 1.2.3 (it is "${version}").`);
  const [major, minor, patch] = match.slice(1).map(Number);
  if (minor > 99 || patch > 99) throw new Error(`Minor and patch versions go up to 99 (the version is ${version}).`);
  const code = major * 10000 + minor * 100 + patch;
  if (code < 1 || code > 2100000000) throw new Error(`Version ${version} gives version code ${code}, outside Android's range.`);
  return code;
}

/**
 * The configuration as the build will see it. Values that are unset but follow
 * from the Firebase project ID are filled in (`derived`); `missing` lists the
 * required ones that are still empty.
 */
function resolveConfig(env, firebasercProject) {
  const derived = {};
  const project = env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || firebasercProject || "";
  if (project) {
    if (!env.EXPO_PUBLIC_FIREBASE_PROJECT_ID) derived.EXPO_PUBLIC_FIREBASE_PROJECT_ID = project;
    if (!env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN) derived.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN = `${project}.firebaseapp.com`;
    if (!env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET) derived.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET = `${project}.firebasestorage.app`;
  }
  const value = (name) => env[name] || derived[name] || "";
  const missing = Object.keys(REQUIRED).filter((name) => !value(name));
  const problems = [];
  const site = value("EXPO_PUBLIC_API_BASE_URL");
  if (site && !/^https:\/\/[^/\s]+/.test(site)) problems.push(`EXPO_PUBLIC_API_BASE_URL must be an https:// address (it is "${site}").`);
  const google = value("EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID").trim();
  if (google && !GOOGLE_CLIENT_ID.test(google)) {
    problems.push(
      "EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID doesn't look like a Google OAuth client ID (1234567890-abc….apps.googleusercontent.com). Copy the Web client ID from Firebase → Authentication → Sign-in method → Google.",
    );
  }
  return { derived, missing, problems, value };
}

const KEY_ADVICE = {
  API_KEY_HTTP_REFERRER_BLOCKED:
    "The key only works on your websites. The app sends no website address, so Google refuses it. Use a key with API restrictions only (DEPLOYMENT.md, section 1.3).",
  API_KEY_ANDROID_APP_BLOCKED:
    "The key is limited to Android apps. The app uses Firebase's JavaScript SDK, which doesn't identify the app to Google, so the key is refused. Use a key with API restrictions only (DEPLOYMENT.md, section 1.3).",
  API_KEY_IOS_APP_BLOCKED: "The key is limited to iOS apps. Use a key with API restrictions only (DEPLOYMENT.md, section 1.3).",
  API_KEY_IP_ADDRESS_BLOCKED: "The key is limited to certain IP addresses, which phones don't have. Use a key with API restrictions only (DEPLOYMENT.md, section 1.3).",
  API_KEY_SERVICE_BLOCKED:
    "The key may not call the Identity Toolkit API, which signs people in. Allow Identity Toolkit API, Token Service API and Cloud Firestore API in its API restrictions.",
  API_KEY_INVALID: "This isn't a valid API key. Copy it again from the Firebase console (Project settings → General).",
};

/**
 * Asks Firebase Auth to look up an account with a made-up token: a key the app
 * can use gets "invalid token" back, a key it can't use is refused. Nothing is
 * created or changed. `ok` is null when the check itself couldn't run.
 */
async function checkApiKey(apiKey, fetchImpl = fetch) {
  let response;
  try {
    response = await fetchImpl(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken: "not-a-real-token" }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    return { ok: null, message: `Couldn't reach Firebase to check the API key (${error.message}).` };
  }
  const body = await response.json().catch(() => ({}));
  const error = (body && body.error) || {};
  const message = String(error.message || "");
  if (response.status === 400 && message.startsWith("INVALID_ID_TOKEN")) return { ok: true };
  const details = Array.isArray(error.details) ? error.details : [];
  const reason = (details.find((d) => d && d.reason) || {}).reason || (/API key not valid/i.test(message) ? "API_KEY_INVALID" : "");
  const advice = KEY_ADVICE[reason] || "Check the key in the Google Cloud console (APIs & Services → Credentials).";
  return { ok: false, message: `Firebase refused the API key (${response.status}${message ? `: ${message}` : ""}). ${advice}` };
}

/** Workflow commands put a message on the run's page; they must stay on one line. */
const oneLine = (text) => String(text).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const annotate = (level, title, text) => console.log(`::${level} title=${oneLine(title)}::${oneLine(text)}`);

function append(file, text) {
  if (file) fs.appendFileSync(file, text);
}

async function main() {
  const root = path.resolve(__dirname, "..");
  const env = process.env;
  const release = env.RELEASE === "true";
  const errors = [];
  const warnings = [];

  // Version and version code.
  const appJsonPath = path.join(root, "app.json");
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, "utf8"));
  const version = appJson.expo.version;
  const code = versionCode(version);
  appJson.expo.android = { ...appJson.expo.android, versionCode: code };
  fs.writeFileSync(appJsonPath, `${JSON.stringify(appJson, null, 2)}\n`);
  const tag = `v${version}`;
  if (env.GITHUB_REF_TYPE === "tag" && env.GITHUB_REF_NAME !== tag) {
    errors.push(`The tag ${env.GITHUB_REF_NAME} doesn't match the version in app.json (${version}). Tag the release ${tag}, or change "version" in app.json first.`);
  }

  // Configuration.
  let firebasercProject = "";
  try {
    firebasercProject = JSON.parse(fs.readFileSync(path.join(root, ".firebaserc"), "utf8")).projects.default || "";
  } catch {
    // No .firebaserc: the project ID must be set.
  }
  const config = resolveConfig(env, firebasercProject);
  for (const [name, value] of Object.entries(config.derived)) append(env.GITHUB_ENV, `${name}=${value}\n`);
  const where = "Add them under Settings → Secrets and variables → Actions (DEPLOYMENT.md, “Android releases on GitHub”).";
  if (config.missing.length) {
    const list = config.missing.map((name) => `${name} (${REQUIRED[name]})`).join(", ");
    const text = `Missing: ${list}. The app can't sign in or load films without them. ${where}`;
    (release ? errors : warnings).push(text);
  }
  (release ? errors : warnings).push(...config.problems);

  const apiKey = config.value("EXPO_PUBLIC_FIREBASE_API_KEY");
  let keyStatus = apiKey ? "set" : "missing";
  if (apiKey) {
    const check = await checkApiKey(apiKey);
    if (check.ok) keyStatus = "set, works outside a browser";
    else if (check.ok === null) warnings.push(check.message);
    else {
      keyStatus = "set, refused outside a browser";
      (release ? errors : warnings).push(check.message);
    }
  }

  // What this build uses, without the values themselves.
  const status = (name) => (env[name] ? "set" : config.derived[name] ? `from .firebaserc (${config.derived[name]})` : "missing");
  const rows = [
    ["Site address", config.value("EXPO_PUBLIC_API_BASE_URL") || "missing"],
    ["Firebase project", config.value("EXPO_PUBLIC_FIREBASE_PROJECT_ID") || "missing"],
    [REQUIRED.EXPO_PUBLIC_FIREBASE_API_KEY, keyStatus],
    [REQUIRED.EXPO_PUBLIC_FIREBASE_APP_ID, status("EXPO_PUBLIC_FIREBASE_APP_ID")],
    ...Object.keys(OPTIONAL).map((name) => [OPTIONAL[name], status(name)]),
  ];
  annotate("notice", "Android build configuration", `Version ${version} (code ${code})${release ? `, release ${tag}` : ""}. ${rows.map(([k, v]) => `${k}: ${v}`).join(" · ")}`);
  append(
    env.GITHUB_STEP_SUMMARY,
    `### Android build ${version} (version code ${code})\n\n| Setting | This build |\n| --- | --- |\n${rows.map(([k, v]) => `| ${k} | ${v} |`).join("\n")}\n\n`,
  );
  append(
    env.GITHUB_OUTPUT,
    `version=${version}\ntag=${tag}\nrelease=${release}\nsite=${config.value("EXPO_PUBLIC_API_BASE_URL")}\ngoogle=${env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ? "yes" : "no"}\n`,
  );

  for (const text of warnings) annotate("warning", "Android build configuration", text);
  for (const text of errors) annotate("error", release ? "Android release stopped" : "Android build configuration", text);
  if (errors.length) process.exitCode = 1;
}

module.exports = { versionCode, resolveConfig, checkApiKey };

if (require.main === module) {
  main().catch((error) => {
    annotate("error", "Android build configuration", error.message);
    process.exitCode = 1;
  });
}
