// eslint-disable-next-line @typescript-eslint/no-require-imports
const { versionCode, resolveConfig, checkApiKey } = require("../../scripts/android-build-config.js") as {
  versionCode: (version: string) => number;
  resolveConfig: (
    env: Record<string, string | undefined>,
    firebasercProject: string,
  ) => { derived: Record<string, string>; missing: string[]; problems: string[]; value: (name: string) => string };
  checkApiKey: (apiKey: string, fetchImpl: typeof fetch) => Promise<{ ok: boolean | null; message?: string }>;
};

describe("Android build configuration", () => {
  test("version codes grow with the version", () => {
    expect(versionCode("1.1.0")).toBe(10100);
    expect(versionCode("1.2.3")).toBe(10203);
    expect(versionCode("2.0.0")).toBe(20000);
    expect(versionCode("0.0.1")).toBe(1);
    expect(versionCode("1.10.0")).toBeGreaterThan(versionCode("1.9.99"));
  });

  test("versions it can't number are refused", () => {
    expect(() => versionCode("1.1")).toThrow("must look like 1.2.3");
    expect(() => versionCode("1.1.0-beta")).toThrow("must look like 1.2.3");
    expect(() => versionCode("1.100.0")).toThrow("go up to 99");
    expect(() => versionCode("0.0.0")).toThrow("outside Android's range");
  });

  test("Firebase values that follow from the project are filled in", () => {
    const config = resolveConfig({ EXPO_PUBLIC_API_BASE_URL: "https://example.app" }, "demo-project");
    expect(config.derived).toEqual({
      EXPO_PUBLIC_FIREBASE_PROJECT_ID: "demo-project",
      EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: "demo-project.firebaseapp.com",
      EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET: "demo-project.firebasestorage.app",
    });
    // The key and the app ID can't be worked out.
    expect(config.missing).toEqual(["EXPO_PUBLIC_FIREBASE_API_KEY", "EXPO_PUBLIC_FIREBASE_APP_ID"]);
  });

  test("set values win over .firebaserc, and nothing is missing when all are set", () => {
    const env = {
      EXPO_PUBLIC_API_BASE_URL: "https://example.app",
      EXPO_PUBLIC_FIREBASE_API_KEY: "key",
      EXPO_PUBLIC_FIREBASE_APP_ID: "1:2:web:3",
      EXPO_PUBLIC_FIREBASE_PROJECT_ID: "other-project",
      EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: "login.example.app",
    };
    const config = resolveConfig(env, "demo-project");
    expect(config.derived).toEqual({ EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET: "other-project.firebasestorage.app" });
    expect(config.missing).toEqual([]);
    expect(config.problems).toEqual([]);
    expect(config.value("EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN")).toBe("login.example.app");
  });

  test("the site must be an https address", () => {
    expect(resolveConfig({ EXPO_PUBLIC_API_BASE_URL: "http://example.app" }, "p").problems).toEqual([
      'EXPO_PUBLIC_API_BASE_URL must be an https:// address (it is "http://example.app").',
    ]);
    expect(resolveConfig({}, "p").missing).toContain("EXPO_PUBLIC_API_BASE_URL");
  });

  test("Google sign-in in the app is optional, and its client ID must look like one", () => {
    const site = { EXPO_PUBLIC_API_BASE_URL: "https://example.app" };
    expect(resolveConfig(site, "p").problems).toEqual([]);
    expect(resolveConfig({ ...site, EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: "123456789012-abc123def456.apps.googleusercontent.com" }, "p").problems).toEqual([]);
    expect(resolveConfig({ ...site, EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: "GOCSPX-not-a-client-id" }, "p").problems).toEqual([
      expect.stringContaining("EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID doesn't look like a Google OAuth client ID"),
    ]);
  });

  const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  test("a key the app can use gets 'invalid token' back for a made-up token", async () => {
    let asked = "";
    const fetchImpl = (async (url: string, init: RequestInit) => {
      asked = `${init.method} ${url} ${init.body}`;
      return new Response(JSON.stringify({ error: { code: 400, message: "INVALID_ID_TOKEN" } }), { status: 400 });
    }) as unknown as typeof fetch;
    await expect(checkApiKey("my key", fetchImpl)).resolves.toEqual({ ok: true });
    expect(asked).toBe('POST https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=my%20key {"idToken":"not-a-real-token"}');
  });

  test("keys limited to websites or to Android apps are explained", async () => {
    const website = await checkApiKey(
      "k",
      answer(403, {
        error: {
          code: 403,
          message: "Requests from referer <empty> are blocked.",
          details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_HTTP_REFERRER_BLOCKED" }],
        },
      }),
    );
    expect(website.ok).toBe(false);
    expect(website.message).toContain("Requests from referer <empty> are blocked.");
    expect(website.message).toContain("only works on your websites");

    const android = await checkApiKey("k", answer(403, { error: { code: 403, message: "blocked", details: [{ reason: "API_KEY_ANDROID_APP_BLOCKED" }] } }));
    expect(android.message).toContain("limited to Android apps");

    const invalid = await checkApiKey("k", answer(400, { error: { code: 400, message: "API key not valid. Please pass a valid API key." } }));
    expect(invalid.message).toContain("isn't a valid API key");
  });

  test("when Firebase can't be reached the check says so instead of failing the key", async () => {
    const offline = (async () => {
      throw new Error("getaddrinfo ENOTFOUND");
    }) as unknown as typeof fetch;
    await expect(checkApiKey("k", offline)).resolves.toEqual({ ok: null, message: "Couldn't reach Firebase to check the API key (getaddrinfo ENOTFOUND)." });
  });
});
