/**
 * The developer's own pages, linked from About, at the bottom of your profile page and of
 * the sign-in pages (and checked by the end-to-end tests).
 */
export const DEVELOPER_LINKS = {
  website: "https://jonathanjiwu.github.io/jon.dev/",
  linkedin: "https://www.linkedin.com/in/jonathanjiwu",
  github: "https://github.com/JonathanJiWu",
};

/**
 * Where "Buy me a coffee" goes: the developer's Ko-fi page
 * (https://ko-fi.com/<name>), where anyone can tip without an account, by
 * card, Apple Pay, Google Pay, PayPal or Venmo. The button stays hidden while
 * this is empty, and in the iPhone app, where tips must go through Apple.
 */
export const TIP_URL = "https://ko-fi.com/jonathanwubrave";

/**
 * eyelevel's support address: the Contact sections of the privacy page and the
 * community rules, and About (the app stores ask for published
 * contact details). Each shows nothing while this is empty.
 */
export const SUPPORT_EMAIL: string = "jonathanwubrave@gmail.com";

/**
 * The version of the community rules (app/rules.tsx) that people agree to,
 * stored as users/{uid}.rulesAccepted. Raising it asks everyone to agree
 * again, the next time they post a review or comment.
 */
export const COMMUNITY_RULES_VERSION = 1;
