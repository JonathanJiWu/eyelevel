/**
 * How the nightly cleanup signs in from GitHub Actions without a key: the
 * job's identity token, Google's token exchange, then the service account.
 * (Deleting closed rounds is tested on the emulator: tests/rules/cleanup.test.ts.)
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { googleTokenFromGitHub } = require("../../scripts/cleanup-rounds.js") as {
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
