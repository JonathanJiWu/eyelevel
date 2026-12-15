/**
 * Looks each id up, `concurrency` lookups at a time. Ids whose lookup failed
 * are left out and `complete` is false; if every lookup failed, the first
 * error is thrown (so the route answers with that error).
 */
export async function lookupEach<T>(
  ids: number[],
  lookup: (id: number) => Promise<T>,
  concurrency: number,
): Promise<{ results: Record<string, T>; complete: boolean }> {
  const results: Record<string, T> = {};
  const errors: unknown[] = [];
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      try {
        results[id] = await lookup(id);
      } catch (error) {
        errors.push(error);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, worker));
  if (ids.length && errors.length === ids.length) throw errors[0];
  return { results, complete: errors.length === 0 };
}
