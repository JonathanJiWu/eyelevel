/**
 * How the nightly cleanup signs in from GitHub Actions without a key: the
 * job's identity token, Google's token exchange, then the service account.
 * (Deleting closed rounds is tested on the emulator: tests/rules/cleanup.test.ts.)
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { googleTokenFromGitHub, cleanupSends } = require("../../scripts/cleanup-rounds.js") as {
  cleanupSends: (options: {
    baseUrl: string;
    project: string;
    token: string;
    now: Date;
    dryRun?: boolean;
    log: (line: string) => void;
  }) => Promise<{ sends: number; picks: number }>;
  googleTokenFromGitHub: (options: { provider: string; serviceAccount: string; env: Record<string, string | undefined> }) => Promise<string>;
};

const PROVIDER = "projects/123/locations/global/workloadIdentityPools/github-cleanup/providers/eyelevel-cleanup";
const ACCOUNT = "github-rounds-cleanup@eyelevel-2025.iam.gserviceaccount.com";
const GITHUB = { ACTIONS_ID_TOKEN_REQUEST_URL: "https://actions.example/token?api-version=2.0", ACTIONS_ID_TOKEN_REQUEST_TOKEN: "request-token" };

type Call = { url: string; init?: RequestInit };
const realFetch = global.fetch;
afterEach(() => {
  global.fetch = realFetch;
});

/** Answers as GitHub, Google's STS and IAM credentials would, or fails one of them. */
function fakeGoogle(fail?: "sts" | "iam") {
  const calls: Call[] = [];
  global.fetch = jest.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.startsWith("https://actions.example/")) return new Response(JSON.stringify({ value: "github-jwt" }));
    if (url.startsWith("https://sts.googleapis.com/")) {
      return fail === "sts" ? new Response('{"error":"unauthorized_client"}', { status: 400 }) : new Response(JSON.stringify({ access_token: "federated-token" }));
    }
    return fail === "iam" ? new Response('{"error":{"status":"PERMISSION_DENIED"}}', { status: 403 }) : new Response(JSON.stringify({ accessToken: "account-token" }));
  }) as typeof fetch;
  return calls;
}

describe("signing in from GitHub Actions", () => {
  it("swaps the job's identity token for a short token as the service account", async () => {
    const calls = fakeGoogle();
    await expect(googleTokenFromGitHub({ provider: PROVIDER, serviceAccount: ACCOUNT, env: GITHUB })).resolves.toBe("account-token");
    expect(calls).toHaveLength(3);

    // 1. GitHub's token, for this pool's provider.
    expect(calls[0].url).toBe(`${GITHUB.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=${encodeURIComponent(`https://iam.googleapis.com/${PROVIDER}`)}`);
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe("Bearer request-token");
    // 2. Swapped at Google's STS.
    expect(calls[1].url).toBe("https://sts.googleapis.com/v1/token");
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({
      grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
      audience: `//iam.googleapis.com/${PROVIDER}`,
      scope: "https://www.googleapis.com/auth/cloud-platform",
      requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
      subjectTokenType: "urn:ietf:params:oauth:token-type:jwt",
      subjectToken: "github-jwt",
    });
    // 3. Then a ten-minute token as the service account, for Firestore only.
    expect(calls[2].url).toBe(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${ACCOUNT}:generateAccessToken`);
    expect((calls[2].init?.headers as Record<string, string>).Authorization).toBe("Bearer federated-token");
    expect(JSON.parse(String(calls[2].init?.body))).toEqual({ scope: ["https://www.googleapis.com/auth/datastore"], lifetime: "600s" });
  });

  it("says what's missing when GitHub gave the job no identity token", async () => {
    const calls = fakeGoogle();
    await expect(googleTokenFromGitHub({ provider: PROVIDER, serviceAccount: ACCOUNT, env: {} })).rejects.toThrow("It needs the id-token: write permission");
    expect(calls).toHaveLength(0);
  });

  it("says which step Google refused", async () => {
    fakeGoogle("sts");
    await expect(googleTokenFromGitHub({ provider: PROVIDER, serviceAccount: ACCOUNT, env: GITHUB })).rejects.toThrow(/^Swapping it for a Google token: HTTP 400/);
    fakeGoogle("iam");
    await expect(googleTokenFromGitHub({ provider: PROVIDER, serviceAccount: ACCOUNT, env: GITHUB })).rejects.toThrow(`Acting as ${ACCOUNT}: HTTP 403`);
  });
});

describe("cleaning up sends", () => {
  const NOW = new Date("2026-12-23T03:00:00.000Z");
  const DB = "http://fs.test/v1/projects/p/databases/(default)";
  const DOCS = "projects/p/databases/(default)/documents";
  const pick = (send: string, uid: string) => ({ document: { name: `${DOCS}/sends/${send}/pickers/${uid}`, fields: { expiresAt: { timestampValue: "2026-12-01T00:00:00Z" } } } });
  const sendDoc = (code: string) => ({ document: { name: `${DOCS}/sends/${code}`, fields: { expiresAt: { timestampValue: "2026-12-01T00:00:00Z" } } } });

  /** Answers each call from `answers` in order, recording the calls. */
  function fakeFirestore(answers: unknown[]) {
    const calls: { url: string; method: string; body: unknown }[] = [];
    global.fetch = jest.fn(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(answers[calls.length - 1] ?? {}));
    }) as typeof fetch;
    return calls;
  }

  it("deletes expired picks, then closed sends with none left (their removed docs first)", async () => {
    const calls = fakeFirestore([
      [pick("AAAAAAAAAA", "ana"), pick("BBBBBBBBBB", "ben")], // expired picks
      {}, // commit
      [sendDoc("AAAAAAAAAA"), sendDoc("CCCCCCCCCC")], // sends past their 30 days
      {}, // AAAAAAAAAA's picks: none
      { documents: [{ name: `${DOCS}/sends/AAAAAAAAAA/removed/zed` }] }, // its removed docs
      {}, // commit
      { documents: [{ name: `${DOCS}/sends/CCCCCCCCCC/pickers/cy`, fields: { expiresAt: { timestampValue: "2026-12-30T00:00:00Z" } } }] }, // CCCCCCCCCC: a live pick
      [{ readTime: "x" }], // stopped sends: none
    ]);
    const lines: string[] = [];
    await expect(cleanupSends({ baseUrl: "http://fs.test", project: "p", token: "t", now: NOW, log: (l) => lines.push(l) })).resolves.toEqual({ sends: 1, picks: 2 });

    expect(calls[0].url).toBe(`${DB}/documents:runQuery`);
    expect(calls[0].body).toEqual({
      structuredQuery: {
        from: [{ collectionId: "pickers", allDescendants: true }],
        where: { fieldFilter: { field: { fieldPath: "expiresAt" }, op: "LESS_THAN", value: { timestampValue: NOW.toISOString() } } },
        orderBy: [{ field: { fieldPath: "expiresAt" }, direction: "ASCENDING" }],
        select: { fields: [{ fieldPath: "expiresAt" }] },
        limit: 100,
      },
    });
    expect(calls[1].url).toBe(`${DB}/documents:commit`);
    expect(calls[1].body).toEqual({ writes: [{ delete: `${DOCS}/sends/AAAAAAAAAA/pickers/ana` }, { delete: `${DOCS}/sends/BBBBBBBBBB/pickers/ben` }] });
    // Sends past their 30 days, then (further down) the stopped ones.
    expect((calls[2].body as { structuredQuery: Record<string, unknown> }).structuredQuery).toMatchObject({
      from: [{ collectionId: "sends" }],
      where: { fieldFilter: { field: { fieldPath: "expiresAt" }, op: "LESS_THAN", value: { timestampValue: NOW.toISOString() } } },
      limit: 100,
    });
    expect(calls[3].url).toMatch(/\/v1\/projects\/p\/databases\/\(default\)\/documents\/sends\/AAAAAAAAAA\/pickers\?/);
    expect(calls[4].url).toMatch(/\/documents\/sends\/AAAAAAAAAA\/removed\?/);
    expect(calls[5].body).toEqual({ writes: [{ delete: `${DOCS}/sends/AAAAAAAAAA/removed/zed` }, { delete: `${DOCS}/sends/AAAAAAAAAA` }] });
    expect(calls[7].body).toMatchObject({ structuredQuery: { from: [{ collectionId: "sends" }], where: { unaryFilter: { field: { fieldPath: "stoppedAt" }, op: "IS_NOT_NULL" } } } });
    expect(lines).toEqual(["Deleted 2 expired picks", "Deleted 1 closed send"]);
  });

  it("deletes nothing on a dry run, counting what it would delete", async () => {
    const calls = fakeFirestore([
      [pick("AAAAAAAAAA", "ana")],
      [sendDoc("AAAAAAAAAA")],
      { documents: [{ name: `${DOCS}/sends/AAAAAAAAAA/pickers/ana`, fields: { expiresAt: { timestampValue: "2026-12-01T00:00:00Z" } } }] }, // the expired pick it would delete
      {}, // removed
      [{ readTime: "x" }],
    ]);
    const lines: string[] = [];
    await expect(cleanupSends({ baseUrl: "http://fs.test", project: "p", token: "t", now: NOW, dryRun: true, log: (l) => lines.push(l) })).resolves.toEqual({ sends: 1, picks: 1 });
    expect(calls.some((c) => c.url.endsWith(":commit"))).toBe(false);
    expect(lines).toEqual(["Would delete 1 expired pick", "Would delete 1 closed send"]);
  });
});
