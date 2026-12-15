/**
 * Find-friends lookup keys (src/lib/findKeys.ts, src/lib/sha256.ts). The email
 * key must equal what Firestore's rules compute with hashing.sha256, which is
 * standard SHA-256 of the UTF-8 bytes, so the hash is checked against Node's.
 */
import { createHash } from "crypto";
import { contactFindKeys, emailFindKey, githubFindKeys, MAX_CONTACT_EMAILS, normalizeEmail, ownFindKeys } from "@/src/lib/findKeys";
import { sha256Hex } from "@/src/lib/sha256";

const nodeSha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

describe("sha256Hex", () => {
  it("matches the published test vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
  });

  it("matches Node's SHA-256 for every length across block boundaries and for non-ASCII text", () => {
    for (let length = 0; length <= 200; length++) expect(sha256Hex("a".repeat(length))).toBe(nodeSha256("a".repeat(length)));
    for (const text of ["zoë@exämple.com", "名前@例え.jp", "emoji😀@example.com", "\u{1f3ac}\u{1f37f}", "lone\ud800surrogate", "x".repeat(1000)]) {
      expect(sha256Hex(text)).toBe(nodeSha256(text));
    }
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let n = 0; n < 200; n++) {
      const text = Array.from({ length: Math.floor(random() * 90) }, () => String.fromCodePoint(Math.floor(random() * 0x2fff) + 32)).join("");
      expect(sha256Hex(text)).toBe(nodeSha256(text));
    }
  });
});

describe("find keys", () => {
  it("normalizes contacts' email addresses and rejects what isn't one", () => {
    expect(normalizeEmail("  Ann@Example.COM ")).toBe("ann@example.com");
    expect(normalizeEmail("mailto:bo@example.org")).toBe("bo@example.org");
    for (const bad of ["", "ann", "ann@", "@example.com", "ann@example", "a b@example.com", `${"a".repeat(250)}@example.com`]) {
      expect(normalizeEmail(bad)).toBeNull();
    }
  });

  it("keys an email address by the hash of its lowercase form, as the rules do", () => {
    expect(emailFindKey("Ann@Example.com")).toBe(`email:${nodeSha256("ann@example.com")}`);
  });

  it("checks each contact address once, never your own, and at most MAX_CONTACT_EMAILS", () => {
    const keys = contactFindKeys(["ann@example.com", "ANN@example.com ", "me@example.com", "not an email", "bo@example.org"], "Me@Example.com");
    expect(keys).toEqual([emailFindKey("ann@example.com"), emailFindKey("bo@example.org")]);
    const many = Array.from({ length: MAX_CONTACT_EMAILS + 50 }, (_, i) => `friend${i}@example.com`);
    expect(contactFindKeys(many, null)).toHaveLength(MAX_CONTACT_EMAILS);
  });

  it("keys GitHub accounts by id, each once", () => {
    expect(githubFindKeys([583231, "583231", 9, "bad/id"])).toEqual(["github:583231", "github:9"]);
  });

  it("finds you by your verified email and connected GitHub accounts only", () => {
    const github = { firebase: { identities: { "github.com": ["583231"], email: ["ann@example.com"] } } };
    expect(ownFindKeys({ email: "Ann@Example.com", email_verified: true, ...github })).toEqual([emailFindKey("ann@example.com"), "github:583231"]);
    expect(ownFindKeys({ email: "ann@example.com", email_verified: false, ...github })).toEqual(["github:583231"]);
    expect(ownFindKeys({ email: "ann@example.com", email_verified: true })).toEqual([emailFindKey("ann@example.com")]);
    expect(ownFindKeys({})).toEqual([]);
  });
});
