/**
 * What sign-up says when it sets an account up with other names than the
 * ones chosen on the form (ensureAccount in src/context/AuthContext.tsx).
 */
import { setupFallbackNotice } from "@/src/data/profile";

describe("the notice after sign-up picks other names", () => {
  it("a username someone else took first", () => {
    expect(setupFallbackNotice("ana", { username: "ana4821", displayName: "Ana" }, { taken: true })).toBe(
      "@ana was just taken, so you're @ana4821. You can change it in your profile.",
    );
  });

  it("a username the word filter refuses", () => {
    expect(setupFallbackNotice("dickhead", { username: "member1234", displayName: "Dick Smith" }, { usernameRefused: true })).toBe(
      "@dickhead isn't allowed, so you're @member1234. You can change it in your profile.",
    );
  });

  it("a display name the word filter refuses: it doesn't blame the username, and says what it is now", () => {
    expect(setupFallbackNotice("ana_s", { username: "ana_s", displayName: "Film fan" }, { displayNameRefused: true })).toBe(
      "Your display name isn't allowed, so you're Film fan (@ana_s). You can change it in your profile.",
    );
  });

  it("both refused", () => {
    expect(setupFallbackNotice("dickhead", { username: "member1234", displayName: "Film fan" }, { usernameRefused: true, displayNameRefused: true })).toBe(
      "@dickhead and your display name aren't allowed, so you're Film fan (@member1234). You can change them in your profile.",
    );
  });

  it("no reason given: says only what changed", () => {
    expect(setupFallbackNotice("ana", { username: "ana4821", displayName: "Ana" }, {})).toBe("We couldn't use @ana, so you're @ana4821. You can change it in your profile.");
  });
});
