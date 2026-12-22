/**
 * The word filter. Film talk (comments, reviews) refuses only slurs, since
 * films are about rape, porn and war; names refuse profanity too. The
 * `obscenity` library loads on first use so it stays out of the main bundle.
 */
import type { BlacklistedTerm } from "obscenity";

export type TextKind = "talk" | "name";

export const MODERATION_MESSAGE = "Please reword this: it includes words eyelevel doesn't allow.";

export class ModerationError extends Error {
  constructor() {
    super(MODERATION_MESSAGE);
    this.name = "ModerationError";
  }
}

const SLURS = ["abeed", "abo", "africoon", "arabush", "boonga", "chingchong", "chink", "fag", "kike", "nigger", "retard", "spastic", "tranny"];
// The library's "fag" matches the start of any word and "retard" anywhere, so
// names (Joe Fagan, Fagerström, Fagundes) and words (pasta e fagioli, flame
// retardant) that only begin like them are let through.
const WHITELIST = ["chink in the armour", "chink in the armor", "fagin", "fagan", "fager", "fagund", "fagiol", "retardant", "dickens", "scunthorpe"];

type Matcher = { hasMatch(input: string): boolean };

let matchers: Promise<Record<TextKind, Matcher>> | null = null;

function loadMatchers() {
  matchers ??= import("obscenity")
    .then(({ RegExpMatcher, DataSet, englishDataset, englishRecommendedTransformers }) => {
      const build = (dataset: { build(): { blacklistedTerms: BlacklistedTerm[]; whitelistedTerms?: string[] } }): Matcher => {
        const built = dataset.build();
        return new RegExpMatcher({
          blacklistedTerms: built.blacklistedTerms,
          whitelistedTerms: [...(built.whitelistedTerms ?? []), ...WHITELIST],
          ...englishRecommendedTransformers,
        });
      };
      const slursOnly = new DataSet<{ originalWord: string }>()
        .addAll(englishDataset)
        .removePhrasesIf((phrase) => !SLURS.includes(phrase.metadata?.originalWord ?? ""));
      return { name: build(englishDataset), talk: build(slursOnly) };
    })
    .catch((error: unknown) => {
      matchers = null; // Try again next time (e.g. after a network error).
      throw error;
    });
  return matchers;
}

export async function isAllowed(text: string, kind: TextKind): Promise<boolean> {
  if (!text) return true;
  const all = await loadMatchers();
  return !all[kind].hasMatch(text);
}

/** Throws a ModerationError if any of the texts isn't allowed; empty values are skipped. */
export async function assertAllowed(texts: readonly (string | null | undefined)[], kind: TextKind): Promise<void> {
  for (const text of texts) {
    if (text && !(await isAllowed(text, kind))) throw new ModerationError();
  }
}
