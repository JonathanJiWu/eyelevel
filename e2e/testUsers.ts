/**
 * Test users, with names that are new on every call. Apart from helpers.ts
 * (no Playwright here), so tests/unit/testUsers.test.ts can check them.
 */
import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from "obscenity";

export const PASSWORD = "movies2024";

/**
 * Usernames are checked against the word filter's whole English list
 * (src/lib/moderation.ts), and the letters of a test name sometimes spell a
 * word on it ("ivan_mxxnfckd13331"): that account would never finish setting
 * up. Test users are made from names the whole list allows (display names too,
 * though the app checks those for slurs only).
 */
let wordList: RegExpMatcher | undefined;
const onWordList = (text: string) => (wordList ??= new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers })).hasMatch(text);

let counter = 0;
export function uniqueUser(prefix: string) {
  for (let attempt = 0; attempt < 20; attempt++) {
    counter += 1;
    // The time keeps names apart between runs. A word in it stays for at least
    // 36 ms, far longer than all the tries take, so retries use random letters.
    const letters = attempt === 0 ? Date.now().toString(36) : Math.random().toString(36).slice(2, 10);
    const stamp = `${letters}${counter}${Math.floor(Math.random() * 1000)}`;
    const username = `${prefix}_${stamp}`.slice(0, 20);
    const displayName = `${prefix[0].toUpperCase()}${prefix.slice(1)} ${stamp.slice(-4)}`;
    if (!onWordList(username) && !onWordList(displayName)) return { username, displayName, email: `${username}@example.com`, password: PASSWORD };
  }
  throw new Error(`No test username starting "${prefix}_" gets past the word filter.`);
}
export type TestUser = ReturnType<typeof uniqueUser>;
