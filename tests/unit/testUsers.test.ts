/**
 * The e2e suite's test users (e2e/testUsers.ts): new names on every call, and
 * names the word filter's whole list allows, even while the time they're built
 * from spells a word on it.
 */
import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from "obscenity";
import { uniqueUser } from "../../e2e/testUsers";

const wordList = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });

describe("e2e test users", () => {
  afterEach(() => jest.restoreAllMocks());

  // The two sign-ups that never finished in a full run: the word was in the time
  // ("ivan_mxxnfckd13331", "nearben_mxxngg4b6446"), which spells it for 36 ms.
  it.each([
    ["ivan", "mxxnfck"],
    ["nearben", "mxxngg4"],
  ])("%s_: allowed names for each of the 36 ms the time spells a word (%s…)", (prefix, time) => {
    const now = jest.spyOn(Date, "now");
    const names = new Set<string>();
    const first = parseInt(`${time}0`, 36);
    for (let ms = first; ms < first + 36; ms++) {
      now.mockReturnValue(ms);
      expect(wordList.hasMatch(`${prefix}_${ms.toString(36)}`)).toBe(true);
      const user = uniqueUser(prefix);
      expect(user.username).toMatch(new RegExp(`^${prefix}_[a-z0-9]{3,}$`));
      expect(user.username.length).toBeLessThanOrEqual(20);
      expect(wordList.hasMatch(user.username)).toBe(false);
      expect(wordList.hasMatch(user.displayName)).toBe(false);
      names.add(user.username);
    }
    expect(names.size).toBe(36);
  });
});
