/**
 * The one filter every list uses to hide people the signed-in member has
 * blocked. Blocks are applied in the UI (their old likes stay stored on
 * entries but never show), so any list that can show another person passes
 * through here.
 */
export function withoutBlocked<T>(items: readonly T[], uidOf: (item: T) => string, blocked: ReadonlySet<string>): T[] {
  return blocked.size ? items.filter((item) => !blocked.has(uidOf(item))) : [...items];
}
