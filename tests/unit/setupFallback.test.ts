/**
 * What sign-up says when it sets an account up with other names than the
 * ones chosen on the form, or than a social sign-in's own (ensureAccount in
 * src/context/AuthContext.tsx).
 */
import { generatedUsername, setupFallbackNotice } from "@/src/data/profile";

describe("the notice after sign-up couldn't use the names chosen", () => {
  it("both names used: no notice", () => {
    expect(setupFallbackNotice("ana_smith_films_2024", { username: "ana_smith_films_2024", displayName: "Ana" }, {})).toBeNull();
  });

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

  it("a display name the word filter refuses, with the username kept: only the display name is mentioned", () => {
    expect(setupFallbackNotice("ana_smith_films_2024", { username: "ana_smith_films_2024", displayName: "Film fan" }, { displayNameRefused: true })).toBe(
      "Your display name isn't allowed, so it's Film fan. You can change it in your profile.",
    );
  });

  it("a display name the word filter refuses, and a username taken meanwhile", () => {
    expect(setupFallbackNotice("ana", { username: "ana4821", displayName: "Film fan" }, { displayNameRefused: true, taken: true })).toBe(
      "Your display name isn't allowed and @ana was just taken, so you're Film fan (@ana4821). You can change them in your profile.",
    );
  });

  it("a social sign-in: the username made from its name, which the word filter refuses", () => {
    const made = generatedUsername({ displayName: "Dick Smith", email: "dick@example.com" });
    expect(made).toBe("Dick_Smith");
    expect(setupFallbackNotice(made, { username: "member1234", displayName: "Dick Smith" }, { usernameRefused: true })).toBe(
      "@Dick_Smith isn't allowed, so you're @member1234. You can change it in your profile.",
    );
    // Without a name, it's made from the email address.
    expect(generatedUsername({ displayName: "", email: "dickhead@example.com" })).toBe("dickhead");
  });

  it("both names refused", () => {
    expect(setupFallbackNotice("dickhead", { username: "member1234", displayName: "Film fan" }, { usernameRefused: true, displayNameRefused: true })).toBe(
      "@dickhead and your display name aren't allowed, so you're Film fan (@member1234). You can change them in your profile.",
    );
  });
});
