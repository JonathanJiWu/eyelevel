/**
 * Email addresses from someone's contacts, on the web. Chrome on Android has a
 * contact picker, where people choose which contacts to share; other browsers
 * have no way to reach contacts. (The Android app reads them all, after asking:
 * contacts.native.ts.) Addresses stay on the device: only hashes of them are
 * looked up (src/lib/findKeys.ts).
 */

/** "all": the whole address book, after permission. "picker": contacts the person picks. "none": not available. */
export type ContactsSupport = "all" | "picker" | "none";

interface ContactsManager {
  select(properties: string[], options?: { multiple?: boolean }): Promise<{ email?: string[] }[]>;
}

function contactsManager(): ContactsManager | null {
  if (typeof navigator === "undefined") return null;
  const contacts = (navigator as Navigator & { contacts?: Partial<ContactsManager> }).contacts;
  return contacts && typeof contacts.select === "function" ? (contacts as ContactsManager) : null;
}

export function contactsSupport(): ContactsSupport {
  return contactsManager() ? "picker" : "none";
}

/**
 * The email addresses of the contacts someone picks, or null if they picked
 * none. Call it straight from a tap: browsers open the picker only then.
 */
export async function readContactEmails(): Promise<string[] | null> {
  const contacts = contactsManager();
  if (!contacts) return null;
  const picked = await contacts.select(["email"], { multiple: true });
  if (!picked?.length) return null;
  return picked.flatMap((contact) => (Array.isArray(contact.email) ? contact.email.filter((e): e is string => typeof e === "string") : []));
}
