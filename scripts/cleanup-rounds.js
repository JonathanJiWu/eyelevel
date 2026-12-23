#!/usr/bin/env node
/**
 * Deletes the rounds of Swipe together that have closed (their expiresAt has
 * passed, a day after they started), each with everyone's swipes in it, in
 * one atomic write per round; and the People nearby beacons left behind
 * (by someone who closed the page instead of stopping: the app deletes them
 * otherwise), any not refreshed for ten minutes; the reports an editor
 * handled more than 90 days ago (open ones are never deleted); and sent
 * lists: expired picks, then closed sends with none left. Run every night by
 * .github/workflows/rounds-cleanup.yml.
 *
 *   node scripts/cleanup-rounds.js [--dry-run]
 *
 * Env, to sign in (one of):
 *   WORKLOAD_IDENTITY_PROVIDER and SERVICE_ACCOUNT
 *                        in GitHub Actions: swaps the job's identity token for
 *                        a ten-minute Google token as that service account (no
 *                        key anywhere; the job needs id-token: write)
 *   GOOGLE_ACCESS_TOKEN  a token for a Google account that can list, read and
 *                        delete Firestore documents ("owner" for the emulator)
 * and:
 *   FIREBASE_PROJECT     default eyelevel-2025
 *   FIRESTORE_URL        default https://firestore.googleapis.com (the emulator
 *                        in tests, e.g. http://127.0.0.1:8080)
 * --dry-run lists what it would delete (the first 100 rounds) and deletes nothing.
 */

const PAGE = 100;
const WRITES_PER_COMMIT = 450; // Firestore allows 500 writes in one commit.

async function call(url, token, init = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...init.headers },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    throw new Error(`${init.method ?? "GET"} ${url.replace(/\?.*$/, "")}: HTTP ${response.status} ${detail}`);
  }
  return response.json();
}

/** The names of up to PAGE closed rounds, oldest first. */
async function closedRounds(database, token, now) {
  const rows = await call(`${database}/documents:runQuery`, token, {
    method: "POST",
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "swipes" }],
        where: { fieldFilter: { field: { fieldPath: "expiresAt" }, op: "LESS_THAN", value: { timestampValue: now.toISOString() } } },
        orderBy: [{ field: { fieldPath: "expiresAt" }, direction: "ASCENDING" }],
        limit: PAGE,
      },
    }),
  });
  return rows
    .map((row) => row.document)
    .filter(Boolean)
    // Belt and braces: never touch a round that hasn't closed.
    .filter((doc) => Date.parse(doc.fields?.expiresAt?.timestampValue ?? "") < now.getTime())
    .map((doc) => doc.name);
}

/** The names of everyone's swipes in a round (its swipers subcollection). */
async function swipersOf(base, round, token) {
  const names = [];
  let pageToken = "";
  do {
    const query = new URLSearchParams({ pageSize: "300", "mask.fieldPaths": "expiresAt" });
    if (pageToken) query.set("pageToken", pageToken);
    const page = await call(`${base}/v1/${round}/swipers?${query}`, token);
    for (const doc of page.documents ?? []) names.push(doc.name);
    pageToken = page.nextPageToken ?? "";
  } while (pageToken);
  return names;
}

async function deleteAll(database, token, names) {
  for (let i = 0; i < names.length; i += WRITES_PER_COMMIT) {
    const writes = names.slice(i, i + WRITES_PER_COMMIT).map((name) => ({ delete: name }));
    await call(`${database}/documents:commit`, token, { method: "POST", body: JSON.stringify({ writes }) });
  }
}

/**
 * Deletes every closed round with its swipes. Returns how many rounds and
 * swipes it deleted (or, with dryRun, would delete).
 */
async function cleanupRounds({ baseUrl = "https://firestore.googleapis.com", project, token, now = new Date(), dryRun = false, log = console.log }) {
  if (!project || !token) throw new Error("cleanupRounds needs a project and a token");
  const base = baseUrl.replace(/\/+$/, "");
  const database = `${base}/v1/projects/${project}/databases/(default)`;
  const done = { rounds: 0, swipes: 0 };
  for (;;) {
    const rounds = await closedRounds(database, token, now);
    for (const round of rounds) {
      const swipers = await swipersOf(base, round, token);
      // Swipes first, then the round, in the same commit (one, unless a
      // round has hundreds of people), so nothing is left without its round.
      if (!dryRun) await deleteAll(database, token, [...swipers, round]);
      done.rounds += 1;
      done.swipes += swipers.length;
      log(`${dryRun ? "Would delete" : "Deleted"} round ${round.split("/").pop()} and ${swipers.length} ${swipers.length === 1 ? "person's swipes" : "people's swipes"}`);
    }
    if (dryRun || rounds.length < PAGE) break;
  }
  return done;
}

async function json(url, init, what) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  const body = await response.text();
  if (!response.ok) throw new Error(`${what}: HTTP ${response.status} ${body.slice(0, 500)}`);
  return JSON.parse(body);
}

/**
 * A ten-minute Google token for the service account, from this GitHub Actions
 * job's identity token (workload identity federation): GitHub's token, then
 * Google's token exchange (STS), then acting as the service account.
 */
async function googleTokenFromGitHub({ provider, serviceAccount, env = process.env }) {
  const { ACTIONS_ID_TOKEN_REQUEST_URL: url, ACTIONS_ID_TOKEN_REQUEST_TOKEN: requestToken } = env;
  if (!url || !requestToken) throw new Error("GitHub gave this job no identity token. It needs the id-token: write permission.");
  const github = await json(
    `${url}&audience=${encodeURIComponent(`https://iam.googleapis.com/${provider}`)}`,
    { headers: { Authorization: `Bearer ${requestToken}` } },
    "Getting GitHub's identity token",
  );
  const federated = await json(
    "https://sts.googleapis.com/v1/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
        audience: `//iam.googleapis.com/${provider}`,
        scope: "https://www.googleapis.com/auth/cloud-platform",
        requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
        subjectTokenType: "urn:ietf:params:oauth:token-type:jwt",
        subjectToken: github.value,
      }),
    },
    "Swapping it for a Google token",
  );
  const account = await json(
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${serviceAccount}:generateAccessToken`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${federated.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ scope: ["https://www.googleapis.com/auth/datastore"], lifetime: "600s" }),
    },
    `Acting as ${serviceAccount}`,
  );
  return account.accessToken;
}

/** A People nearby beacon not refreshed for this long has been left behind (they're refreshed every minute). */
const BEACON_STALE_MS = 10 * 60 * 1000;

/** The names of up to PAGE People nearby beacons left behind (nearby/{cell}/beacons/{uid}), oldest first. */
async function staleBeacons(database, token, now) {
  const cutoff = new Date(now.getTime() - BEACON_STALE_MS);
  const rows = await call(`${database}/documents:runQuery`, token, {
    method: "POST",
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "beacons", allDescendants: true }],
        where: { fieldFilter: { field: { fieldPath: "updatedAt" }, op: "LESS_THAN", value: { timestampValue: cutoff.toISOString() } } },
        orderBy: [{ field: { fieldPath: "updatedAt" }, direction: "ASCENDING" }],
        select: { fields: [{ fieldPath: "updatedAt" }] },
        limit: PAGE,
      },
    }),
  });
  return rows
    .map((row) => row.document)
    .filter(Boolean)
    .filter((doc) => /\/documents\/nearby\/[^/]+\/beacons\/[^/]+$/.test(doc.name))
    .filter((doc) => Date.parse(doc.fields?.updatedAt?.timestampValue ?? "") < cutoff.getTime())
    .map((doc) => doc.name);
}

/** Deletes every People nearby beacon left behind. Returns how many it deleted (or, with dryRun, would delete). */
async function cleanupBeacons({ baseUrl = "https://firestore.googleapis.com", project, token, now = new Date(), dryRun = false, log = console.log }) {
  if (!project || !token) throw new Error("cleanupBeacons needs a project and a token");
  const database = `${baseUrl.replace(/\/+$/, "")}/v1/projects/${project}/databases/(default)`;
  let beacons = 0;
  for (;;) {
    const names = await staleBeacons(database, token, now);
    if (!dryRun) await deleteAll(database, token, names);
    beacons += names.length;
    if (dryRun || names.length < PAGE) break;
  }
  if (beacons) log(`${dryRun ? "Would delete" : "Deleted"} ${beacons} People nearby ${beacons === 1 ? "beacon" : "beacons"} left behind`);
  return beacons;
}

/** A handled report is kept this long after handledAt, then deleted. */
const REPORT_KEEP_MS = 90 * 24 * 60 * 60 * 1000;

/** The names of up to PAGE reports handled before the cutoff, oldest first (index: status, handledAt). */
async function oldHandledReports(database, token, now) {
  const cutoff = new Date(now.getTime() - REPORT_KEEP_MS);
  const rows = await call(`${database}/documents:runQuery`, token, {
    method: "POST",
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "reports" }],
        where: {
          compositeFilter: {
            op: "AND",
            filters: [
              { fieldFilter: { field: { fieldPath: "status" }, op: "EQUAL", value: { stringValue: "handled" } } },
              { fieldFilter: { field: { fieldPath: "handledAt" }, op: "LESS_THAN", value: { timestampValue: cutoff.toISOString() } } },
            ],
          },
        },
        orderBy: [{ field: { fieldPath: "handledAt" }, direction: "ASCENDING" }],
        select: { fields: [{ fieldPath: "status" }, { fieldPath: "handledAt" }] },
        limit: PAGE,
      },
    }),
  });
  return rows
    .map((row) => row.document)
    .filter(Boolean)
    // Belt and braces: never touch an open report, or one handled recently.
    .filter((doc) => doc.fields?.status?.stringValue === "handled")
    .filter((doc) => Date.parse(doc.fields?.handledAt?.timestampValue ?? "") < cutoff.getTime())
    .map((doc) => doc.name);
}

/** Deletes every report handled more than 90 days ago. Returns how many it deleted (or, with dryRun, would delete). */
async function cleanupReports({ baseUrl = "https://firestore.googleapis.com", project, token, now = new Date(), dryRun = false, log = console.log }) {
  if (!project || !token) throw new Error("cleanupReports needs a project and a token");
  const database = `${baseUrl.replace(/\/+$/, "")}/v1/projects/${project}/databases/(default)`;
  let reports = 0;
  for (;;) {
    const names = await oldHandledReports(database, token, now);
    if (!dryRun) await deleteAll(database, token, names);
    reports += names.length;
    if (dryRun || names.length < PAGE) break;
  }
  if (reports) log(`${dryRun ? "Would delete" : "Deleted"} ${reports} ${reports === 1 ? "report" : "reports"} handled over 90 days ago`);
  return reports;
}

/** The names of up to PAGE documents from a collection-group query for pickers expired before now, oldest first. */
async function expiredPickers(database, token, now) {
  const rows = await call(`${database}/documents:runQuery`, token, {
    method: "POST",
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "pickers", allDescendants: true }],
        where: { fieldFilter: { field: { fieldPath: "expiresAt" }, op: "LESS_THAN", value: { timestampValue: now.toISOString() } } },
        orderBy: [{ field: { fieldPath: "expiresAt" }, direction: "ASCENDING" }],
        select: { fields: [{ fieldPath: "expiresAt" }] },
        limit: PAGE,
      },
    }),
  });
  return rows
    .map((row) => row.document)
    .filter(Boolean)
    .filter((doc) => /\/documents\/sends\/[^/]+\/pickers\/[^/]+$/.test(doc.name))
    // Belt and braces: never touch a pick that hasn't expired.
    .filter((doc) => Date.parse(doc.fields?.expiresAt?.timestampValue ?? "") < now.getTime())
    .map((doc) => doc.name);
}

/**
 * Up to PAGE closed sends (`field` is expiresAt: past its 30 days; or
 * stoppedAt: the sender stopped sharing), after `after` (the last one of the
 * page before, as returned), ordered by that field then name. Sends that stay
 * (a live pick is left) are skipped over by the cursor, not asked for again.
 */
async function closedSends(database, token, now, field, after) {
  const filter =
    field === "expiresAt"
      ? { fieldFilter: { field: { fieldPath: "expiresAt" }, op: "LESS_THAN", value: { timestampValue: now.toISOString() } } }
      : { unaryFilter: { field: { fieldPath: "stoppedAt" }, op: "IS_NOT_NULL" } };
  const rows = await call(`${database}/documents:runQuery`, token, {
    method: "POST",
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "sends" }],
        where: filter,
        orderBy: [
          { field: { fieldPath: field }, direction: "ASCENDING" },
          { field: { fieldPath: "__name__" }, direction: "ASCENDING" },
        ],
        select: { fields: [{ fieldPath: field }] },
        ...(after ? { startAt: { values: [{ timestampValue: after.fields[field].timestampValue }, { referenceValue: after.name }], before: false } } : {}),
        limit: PAGE,
      },
    }),
  });
  return rows
    .map((row) => row.document)
    .filter(Boolean)
    .filter((doc) => /\/documents\/sends\/[^/]+$/.test(doc.name));
}

/** The names of a subcollection's documents (a send's pickers or removed), with the first page's expiresAt where asked. */
async function listSub(base, send, sub, token) {
  const query = new URLSearchParams({ pageSize: "300", "mask.fieldPaths": "expiresAt" });
  const page = await call(`${base}/v1/${send}/${sub}?${query}`, token);
  return { docs: page.documents ?? [], more: Boolean(page.nextPageToken) };
}

/**
 * Deletes the picks of sends past their expiresAt (30 days from starting, or 90
 * from finishing), then every send that's closed (past its 30 days, or
 * stopped) with no live pick left, each with its removed docs, those first:
 * a code could be used again, and a leftover "removed" would keep someone out
 * of the new send. Returns how many sends and picks it deleted (or, with dryRun,
 * would delete).
 */
async function cleanupSends({ baseUrl = "https://firestore.googleapis.com", project, token, now = new Date(), dryRun = false, log = console.log }) {
  if (!project || !token) throw new Error("cleanupSends needs a project and a token");
  const base = baseUrl.replace(/\/+$/, "");
  const database = `${base}/v1/projects/${project}/databases/(default)`;
  const done = { sends: 0, picks: 0 };
  for (;;) {
    const names = await expiredPickers(database, token, now);
    if (!dryRun) await deleteAll(database, token, names);
    done.picks += names.length;
    if (dryRun || names.length < PAGE) break;
  }
  if (done.picks) log(`${dryRun ? "Would delete" : "Deleted"} ${done.picks} expired ${done.picks === 1 ? "pick" : "picks"}`);
  for (const field of ["expiresAt", "stoppedAt"]) {
    let after = null;
    for (;;) {
      const sends = await closedSends(database, token, now, field, after);
      for (const send of sends) {
        const pickers = await listSub(base, send.name, "pickers", token);
        // On a dry run the expired ones are still there: they'd be gone.
        const live = pickers.more || pickers.docs.some((d) => !(Date.parse(d.fields?.expiresAt?.timestampValue ?? "") < now.getTime()));
        if (live) continue;
        // Their removed docs, a page at a time if there are hundreds, then
        // the send in the commit with the last.
        let removed = await listSub(base, send.name, "removed", token);
        while (removed.more && !dryRun) {
          await deleteAll(database, token, removed.docs.map((d) => d.name));
          removed = await listSub(base, send.name, "removed", token);
        }
        if (!dryRun) await deleteAll(database, token, [...removed.docs.map((d) => d.name), send.name]);
        done.sends += 1;
      }
      if (sends.length < PAGE) break;
      after = sends[sends.length - 1];
    }
  }
  if (done.sends) log(`${dryRun ? "Would delete" : "Deleted"} ${done.sends} closed ${done.sends === 1 ? "send" : "sends"}`);
  return done;
}

module.exports = { cleanupRounds, cleanupBeacons, cleanupReports, cleanupSends, googleTokenFromGitHub };

async function signIn(env) {
  if (env.WORKLOAD_IDENTITY_PROVIDER && env.SERVICE_ACCOUNT) {
    return googleTokenFromGitHub({ provider: env.WORKLOAD_IDENTITY_PROVIDER, serviceAccount: env.SERVICE_ACCOUNT, env });
  }
  if (env.GOOGLE_ACCESS_TOKEN) return env.GOOGLE_ACCESS_TOKEN;
  throw new Error("Nothing to sign in with: set WORKLOAD_IDENTITY_PROVIDER and SERVICE_ACCOUNT (in GitHub Actions) or GOOGLE_ACCESS_TOKEN.");
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run");
  const options = { baseUrl: process.env.FIRESTORE_URL, project: process.env.FIREBASE_PROJECT || "eyelevel-2025", dryRun };
  const report = (line) => {
    console.log(line);
    if (process.env.GITHUB_STEP_SUMMARY) require("fs").appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
  };
  signIn(process.env)
    .then(async (token) => {
      const { rounds, swipes } = await cleanupRounds({ ...options, token });
      report(`${dryRun ? "Would delete" : "Deleted"} ${rounds} closed ${rounds === 1 ? "round" : "rounds"} and ${swipes} people's swipes in them.`);
      try {
        const beacons = await cleanupBeacons({ ...options, token });
        report(`${dryRun ? "Would delete" : "Deleted"} ${beacons} People nearby ${beacons === 1 ? "beacon" : "beacons"} left behind.`);
      } catch (error) {
        // Until its index (firestore.indexes.json) is published and built,
        // Firestore can't run the query: say so, and leave it for tomorrow.
        if (!/FAILED_PRECONDITION|requires an index/i.test(error.message)) throw error;
        console.log(`::warning title=People nearby beacons weren't cleaned up::Firestore says the query needs its index: publish firestore.indexes.json (the Publish Firestore rules workflow), then it runs from the next night. ${error.message.slice(0, 300)}`);
      }
      try {
        const reports = await cleanupReports({ ...options, token });
        report(`${dryRun ? "Would delete" : "Deleted"} ${reports} ${reports === 1 ? "report" : "reports"} handled over 90 days ago.`);
      } catch (error) {
        if (!/FAILED_PRECONDITION|requires an index/i.test(error.message)) throw error;
        console.log(`::warning title=Old handled reports weren't cleaned up::Firestore says the query needs its index: publish firestore.indexes.json (the Publish Firestore rules workflow), then it runs from the next night. ${error.message.slice(0, 300)}`);
      }
      try {
        const { sends, picks } = await cleanupSends({ ...options, token });
        report(`${dryRun ? "Would delete" : "Deleted"} ${picks} expired ${picks === 1 ? "pick" : "picks"} and ${sends} closed ${sends === 1 ? "send" : "sends"}.`);
      } catch (error) {
        if (!/FAILED_PRECONDITION|requires an index/i.test(error.message)) throw error;
        console.log(`::warning title=Sent lists weren't cleaned up::Firestore says the query needs its index: publish firestore.indexes.json (the Publish Firestore rules workflow), then it runs from the next night. ${error.message.slice(0, 300)}`);
      }
    })
    .catch((error) => {
      console.error(`Cleaning up failed: ${error.message}`);
      process.exit(1);
    });
}
