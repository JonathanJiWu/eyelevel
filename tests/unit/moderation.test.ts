import { friendlyError } from "@/src/lib/errors";
import { assertAllowed, isAllowed } from "@/src/lib/moderation";

describe("the word filter", () => {
  it.each(["you n1gger", "f4gg0t", "a k1ke", "what a retard", "tranny"])("talk: refuses slurs, even disguised (%s)", async (t) => {
    expect(await isAllowed(t, "talk")).toBe(false);
  });
  it.each(["Moby Dick", "Dick Tracy", "Bad Ass Mama", "Shithouse", "this film is fucking great", "a harrowing film about rape and incest",
    "Boogie Nights is about porn", "I Am Not Your Negro", "the Dyke March", "a chink in the armour", "Fagin in Oliver Twist", "Scunthorpe",
    "what is this film about", ""])(
    "talk: lets film talk through (%s)", async (t) => expect(await isAllowed(t, "talk")).toBe(true));
  it.each(["Joe Fagan", "Fagerström", "Fagundes", "pasta e fagioli", "flame retardant"])("talk: lets real names and words that start like a slur through (%s)", async (t) => {
    expect(await isAllowed(t, "talk")).toBe(true);
  });
  it.each(["fag", "fags", "you fag", "retard", "retards", "kike", "abo"])("talk: still refuses the slurs themselves (%s)", async (t) => {
    expect(await isAllowed(t, "talk")).toBe(false);
  });
  it.each(["fuck", "sh1thead", "cunt", "dickhead", "n1gger"])("name: refuses profanity and slurs (%s)", async (t) => {
    expect(await isAllowed(t, "name")).toBe(false);
  });
  it.each(["Moby", "Charles Dickens", "Scunthorpe", "Jo"])("name: lets ordinary names through (%s)", async (t) => expect(await isAllowed(t, "name")).toBe(true));
  it("assertAllowed throws the message people see, and skips empty values", async () => {
    await expect(assertAllowed([null, "fine", "you n1gger"], "talk")).rejects.toThrow("Please reword this: it includes words eyelevel doesn't allow.");
    await expect(assertAllowed([undefined, ""], "name")).resolves.toBeUndefined();
    const error = await assertAllowed(["f4gg0t"], "talk").catch((e) => e);
    expect(friendlyError(error)).toBe("Please reword this: it includes words eyelevel doesn't allow.");
  });
  it("checks a 6000-character review quickly", async () => {
    const started = Date.now();
    expect(await isAllowed("A slow, beautiful film. ".repeat(250), "talk")).toBe(true);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it("loads the word list again after a load fails (offline, or a chunk gone after a deploy)", async () => {
    let fail = true;
    jest.doMock("obscenity", () => {
      if (fail) throw new Error("Loading chunk failed");
      return jest.requireActual("obscenity");
    });
    try {
      let fresh!: typeof import("@/src/lib/moderation");
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        fresh = require("@/src/lib/moderation");
      });
      await expect(fresh.isAllowed("hello", "name")).rejects.toThrow("Loading chunk failed");
      fail = false;
      expect(await fresh.isAllowed("hello", "name")).toBe(true);
      expect(await fresh.isAllowed("dickhead", "name")).toBe(false);
    } finally {
      jest.dontMock("obscenity");
    }
  });
});
