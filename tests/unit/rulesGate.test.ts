import { createRulesGate } from "@/src/lib/rulesGate";

/** A Firestore refusal, as the published database rules give before they accept the agreement. */
const permissionDenied = () => Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" });

/**
 * A gate whose rules, when shown, are answered with `answers` in turn; whose
 * recording fails with `recordErrors` in turn (then succeeds); and whose
 * reading of an account that hasn't loaded yet gives `stored` in turn (an
 * Error fails the read). `reads` is who was read.
 */
function setup({ answers = [] as boolean[], recordErrors = [] as Error[], stored = [] as (number | null | Error)[] } = {}) {
  const calls = { asked: 0, recorded: [] as string[] };
  const reads: string[] = [];
  const gate = createRulesGate({
    record: async (uid) => {
      const error = recordErrors.shift();
      if (error) throw error;
      calls.recorded.push(uid);
    },
    read: async (uid) => {
      reads.push(uid);
      const value = stored.shift() ?? null;
      if (value instanceof Error) throw value;
      return value;
    },
  });
  const ask = async () => {
    calls.asked++;
    return answers.shift() ?? false;
  };
  const ensureAgreed = (uid: string, rulesAccepted: number | null | undefined) => gate(uid, rulesAccepted, ask);
  return { gate, ensureAgreed, calls, reads };
}

describe("agreeing to the community rules before posting", () => {
  test("someone who agreed to the current rules posts at once, without being asked", async () => {
    const { ensureAgreed, calls } = setup();
    expect(await ensureAgreed("alice", 1)).toBe(true);
    expect(calls.asked).toBe(0);
  });

  test("an account that hasn't agreed is asked; declining stops the post, records nothing, and asks again next time", async () => {
    const { ensureAgreed, calls } = setup({ answers: [false, false] });
    expect(await ensureAgreed("alice", null)).toBe(false);
    expect(await ensureAgreed("alice", null)).toBe(false);
    expect(calls).toEqual({ asked: 2, recorded: [] });
  });

  test("agreeing records it and the post goes ahead; the next post isn't asked about, even before the account's data catches up", async () => {
    const { ensureAgreed, calls } = setup({ answers: [true] });
    expect(await ensureAgreed("alice", null)).toBe(true);
    expect(await ensureAgreed("alice", null)).toBe(true);
    expect(calls).toEqual({ asked: 1, recorded: ["alice"] });
  });

  test("where the database rules don't accept the agreement yet (permission-denied), the post still goes ahead, and nobody asks again until the app restarts", async () => {
    const { ensureAgreed, calls } = setup({ answers: [true], recordErrors: [permissionDenied()] });
    expect(await ensureAgreed("alice", null)).toBe(true);
    expect(await ensureAgreed("alice", null)).toBe(true);
    expect(calls).toEqual({ asked: 1, recorded: [] });

    // The app starts again: asked again, and recorded once the rules accept it.
    const restarted = setup({ answers: [true] });
    expect(await restarted.ensureAgreed("alice", null)).toBe(true);
    expect(restarted.calls).toEqual({ asked: 1, recorded: ["alice"] });
  });

  test("any other failure to record goes to the caller to show, and the post waits; the next post asks again", async () => {
    const offline = Object.assign(new Error("Could not reach Cloud Firestore backend."), { code: "unavailable" });
    const { ensureAgreed, calls } = setup({ answers: [true, true], recordErrors: [offline] });
    await expect(ensureAgreed("alice", null)).rejects.toBe(offline);
    expect(calls).toEqual({ asked: 1, recorded: [] });
    expect(await ensureAgreed("alice", null)).toBe(true);
    expect(calls).toEqual({ asked: 2, recorded: ["alice"] });
  });

  test("each post asks where it is (the log sheet in place of its form, a comment in a sheet of its own)", async () => {
    const { gate, calls } = setup();
    const inLogSheet = jest.fn(async () => false);
    const inOwnSheet = jest.fn(async () => true);
    expect(await gate("alice", null, inLogSheet)).toBe(false);
    expect(await gate("alice", null, inOwnSheet)).toBe(true);
    expect([inLogSheet.mock.calls.length, inOwnSheet.mock.calls.length]).toEqual([1, 1]);
    expect(calls.recorded).toEqual(["alice"]);
  });

  test("posting before the account has loaded reads what it agreed to instead of asking: someone who agreed when signing up posts at once", async () => {
    const { ensureAgreed, calls, reads } = setup({ stored: [1] });
    expect(await ensureAgreed("alice", undefined)).toBe(true);
    expect(calls).toEqual({ asked: 0, recorded: [] });
    expect(reads).toEqual(["alice"]);
  });

  test("before the account has loaded, an account that hasn't agreed is still asked, and so is anyone whose account can't be read", async () => {
    const offline = Object.assign(new Error("Failed to get document because the client is offline."), { code: "unavailable" });
    const { ensureAgreed, calls, reads } = setup({ answers: [false, false], stored: [null, offline] });
    expect(await ensureAgreed("alice", undefined)).toBe(false);
    expect(await ensureAgreed("bob", undefined)).toBe(false);
    expect(calls).toEqual({ asked: 2, recorded: [] });
    expect(reads).toEqual(["alice", "bob"]);
  });

  test("once the account has loaded, what it agreed to isn't read", async () => {
    const { ensureAgreed, reads } = setup({ answers: [false] });
    expect(await ensureAgreed("alice", 1)).toBe(true);
    expect(await ensureAgreed("bob", null)).toBe(false);
    expect(reads).toEqual([]);
  });

  test("agreeing on a device doesn't count for someone else who signs in on it", async () => {
    const { ensureAgreed, calls } = setup({ answers: [true, false], recordErrors: [permissionDenied()] });
    expect(await ensureAgreed("alice", null)).toBe(true);
    expect(await ensureAgreed("bob", null)).toBe(false);
    expect(calls.asked).toBe(2);
  });
});
