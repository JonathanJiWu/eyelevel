/**
 * Invite links: eyelevel's address plus /invite/<uid>. The page there welcomes
 * someone who has no account yet, and once they're signed in shows the
 * profile of whoever invited them, to add them as a friend
 * (app/invite/[uid].tsx). Nothing is stored for an invitation.
 */
import { Platform } from "react-native";
import { apiBaseUrl } from "@/src/config/env";

/** The site's address: this page's on the web, the configured site in the app. */
export function siteOrigin(): string | null {
  if (Platform.OS === "web" && typeof window !== "undefined" && window.location?.origin) return window.location.origin;
  return apiBaseUrl || null;
}

export const inviteLink = (origin: string, uid: string) => `${origin.replace(/\/+$/, "")}/invite/${encodeURIComponent(uid)}`;

export const inviteMessage = (link: string) => `Join me on eyelevel, so we can share watchlists and see what each other is watching: ${link}`;

/** Firebase user ids: letters and digits (the Auth emulator adds no others). */
export const isUserId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9]{1,128}$/.test(value);
