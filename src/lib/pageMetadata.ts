/**
 * What a page says about itself in its HTML: its title, its description, and
 * what a link to it shows when it's shared in a chat app (Open Graph tags).
 * Chat apps read those from the HTML the server sends, without running the
 * app, so they're written into the pages when the site is built:
 *
 *  - every page has the site's name and description (app/+html.tsx);
 *  - a page that exports generateMetadata has its own instead.
 *
 * generateMetadata runs once per page while the site is built, not once per
 * link: with no request, and with a dynamic segment's name for its value
 * (`[code]` for /swipe/[code]). So it can't name a round or who started it.
 */
import type { Metadata } from "expo-server";

export const SITE_NAME = "eyelevel";
export const SITE_DESCRIPTION =
  "Find the film you and your friends all want to watch: match your watchlists, narrow them down, pick one, and discover new films together.";

/** A page's own title and description, for the browser, search engines and link previews. */
export function pageMetadata(title: string, description: string): Metadata {
  return {
    title,
    description,
    openGraph: { title, description, type: "website", siteName: SITE_NAME },
    // X takes the card's type from here (Open Graph has no such tag), and the rest from Open Graph.
    twitter: { card: "summary" },
  };
}

const SWIPE_TITLE = "Pick a film together on eyelevel";

/** Swipe together: a round's link (/swipe/<code>), and the page that starts one (/swipe). */
export const SWIPE_METADATA = pageMetadata(
  SWIPE_TITLE,
  "Swipe through the same ten films on your phone, and see the ones you all want to watch. No account or app needed.",
);

const PICK_TITLE = "Pick films together on eyelevel";

/** A sent list's link (/pick/<code>): one page for every send, never naming the list or who sent it. */
export const PICK_METADATA = pageMetadata(PICK_TITLE, "Someone sent you a list of films on eyelevel. Keep the ones you'd watch and skip the rest.");

/**
 * The title in a page's HTML, by its path. The browser tab keeps the title of
 * the page that was loaded while the app moves between pages without loading
 * new HTML, so the app names the tab with this (app/_layout.tsx). A page with
 * its own title needs its path here too.
 */
export function pageTitle(pathname: string): string {
  if (/^\/swipe(\/|$)/.test(pathname)) return SWIPE_TITLE;
  return /^\/pick(\/|$)/.test(pathname) ? PICK_TITLE : SITE_NAME;
}
