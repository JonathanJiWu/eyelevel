/**
 * Agreeing to the community rules before posting a review or comment, for
 * accounts from before the rules (new accounts agree as they sign up). What
 * asks is src/components/safety/RulesAgreement.tsx.
 */
import { errorCode } from "./errors";
import { COMMUNITY_RULES_VERSION } from "./links";

/** Shows the rules; resolves true on "Agree and post", false if they're closed. */
export type AskToAgree = () => Promise<boolean>;

export interface RulesGateOptions {
  /** Records the agreement on the account (acceptCommunityRules). */
  record: (uid: string) => Promise<void>;
  /** Reads the version of the rules the account agreed to, null if none (readRulesAccepted). */
  read: (uid: string) => Promise<number | null>;
}

/**
 * Returns `ensureAgreed(uid, rulesAccepted, ask)`, which resolves whether the
 * post can go ahead: at once for someone who agreed to the current rules
 * (`rulesAccepted`, from their account), otherwise once they agree when `ask`
 * shows the rules (where the post is: in place of an open sheet's form, or in
 * a sheet of their own) and it's recorded.
 *
 * `rulesAccepted` is undefined until their account's document has loaded (or
 * when there isn't one): then it's read instead, so someone who agreed isn't
 * asked again for posting straight after a page loads. If it can't be read,
 * they're asked, as for an account without it.
 *
 * If recording fails, it rejects with the error for the caller to show where
 * the person is (a toast would be hidden under an open sheet); the post waits,
 * and they're asked again next time.
 *
 * Where the database rules that accept the agreement aren't published yet (the
 * website goes live first), recording it is refused with permission-denied:
 * they did agree, so the post goes ahead, and they aren't asked again until
 * the app starts again. Their agreement is recorded the next time they agree
 * after the publish.
 */
export function createRulesGate({ record, read }: RulesGateOptions) {
  // Who agreed since the app started, recorded or not.
  const agreed = new Set<string>();
  return async function ensureAgreed(uid: string, rulesAccepted: number | null | undefined, ask: AskToAgree): Promise<boolean> {
    if (agreed.has(uid)) return true;
    const version = rulesAccepted === undefined ? await read(uid).catch(() => null) : rulesAccepted;
    if ((version ?? 0) >= COMMUNITY_RULES_VERSION) return true;
    if (!(await ask())) return false;
    try {
      await record(uid);
    } catch (error) {
      if (errorCode(error) !== "permission-denied") throw error;
    }
    agreed.add(uid);
    return true;
  };
}
