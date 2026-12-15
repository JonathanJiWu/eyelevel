/**
 * Email addresses from the phone's contacts, in the app. The app asks for
 * permission first (Android shows its own prompt) and reads only the email
 * addresses. They stay on the phone: only hashes of them are looked up
 * (src/lib/findKeys.ts). The web version is contacts.ts.
 */
import { Contact, ContactField, requestPermissionsAsync } from "expo-contacts";

export type ContactsSupport = "all" | "picker" | "none";

export class ContactsPermissionError extends Error {
  constructor() {
    super("eyelevel needs permission to read your contacts. You can allow it in your phone's settings.");
    this.name = "ContactsPermissionError";
  }
}

export function contactsSupport(): ContactsSupport {
  return "all";
}

/** Every email address in the phone's contacts (null if there are none). */
export async function readContactEmails(): Promise<string[] | null> {
  const { granted } = await requestPermissionsAsync();
  if (!granted) throw new ContactsPermissionError();
  const contacts = await Contact.getAllDetails([ContactField.EMAILS] as const);
  const emails = contacts.flatMap((contact) => (contact.emails ?? []).map((email) => email.address ?? "").filter(Boolean));
  return emails.length ? emails : null;
}
