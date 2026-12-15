/**
 * Lookup keys for finding friends you already know.
 *
 * Members who turn on "Let friends find me" get an entry in Firestore's
 * findBy collection for each way they can be found: a SHA-256 hash of their
 * verified email address ("email:<hex>") and their GitHub user id
 * ("github:<id>"). Someone looking for friends computes the same keys from
 * their contacts' email addresses, or from the GitHub accounts they follow, and
 * reads those entries one by one; the collection can't be listed. Contacts
 * never leave the device as addresses, and nothing about them is stored.
 */
import { sha256Hex } from "@/src/lib/sha256";

export type FindKey = `email:${string}` | `github:${string}`;

/** At most this many contact email addresses are looked up at a time. */
export const MAX_CONTACT_EMAILS = 1000;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GITHUB_ID = /^[A-Za-z0-9_.-]{1,64}$/;

/** A contact's email address in the form accounts use (trimmed, lowercase), or null if it isn't one. */
export function normalizeEmail(raw: string): string | null {
  const email = raw
    .trim()
    .replace(/^mailto:/i, "")
    .toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}

/** The key for an email address. The rules hash the account's email lowercased, so this must too. */
export const emailFindKey = (email: string): FindKey => `email:${sha256Hex(email.toLowerCase())}`;

export const githubFindKey = (id: string | number): FindKey => `github:${id}`;

/** Keys for contacts' email addresses: valid ones, each once, not your own, at most MAX_CONTACT_EMAILS. */
export function contactFindKeys(emails: Iterable<string>, ownEmail: string | null): FindKey[] {
  const own = ownEmail ? normalizeEmail(ownEmail) : null;
  const seen = new Set<string>();
  for (const raw of emails) {
    if (seen.size >= MAX_CONTACT_EMAILS) break;
    const email = normalizeEmail(raw);
    if (email && email !== own) seen.add(email);
  }
  return [...seen].map(emailFindKey);
}

/** Keys for GitHub user ids (as GitHub's API returns them), each once. */
export function githubFindKeys(ids: Iterable<string | number>): FindKey[] {
  const seen = new Set<string>();
  for (const id of ids) {
    const value = String(id);
    if (GITHUB_ID.test(value)) seen.add(value);
  }
  return [...seen].map(githubFindKey);
}

/**
 * The keys someone can be found by, from their ID token's claims: their email
 * address once it's verified, and any GitHub account connected to them. These
 * are exactly what firestore.rules checks before an entry can be written.
 */
export function ownFindKeys(claims: Record<string, unknown>): FindKey[] {
  const keys: FindKey[] = [];
  if (claims.email_verified === true && typeof claims.email === "string" && claims.email) keys.push(emailFindKey(claims.email));
  const identities = (claims.firebase as { identities?: Record<string, unknown> } | undefined)?.identities;
  const github = identities?.["github.com"];
  if (Array.isArray(github)) keys.push(...githubFindKeys(github.filter((id): id is string => typeof id === "string")));
  return keys;
}
