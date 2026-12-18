/**
 * The built-ins src/lib/polyfills.ts fills in for older browsers behave like
 * the real ones, and the real ones are left alone where they exist.
 */
const NAMES = ["findLast", "findLastIndex", "toSpliced", "toSorted", "toReversed", "with"] as const;
type Loose = Record<string, (...args: unknown[]) => unknown>;
const array = Array.prototype as unknown as Loose;

describe("filling in for older browsers", () => {
  const saved: Partial<Loose> = {};
  let savedUuid: unknown;
  beforeAll(() => {
    for (const name of NAMES) {
      saved[name] = array[name];
      delete array[name];
    }
    savedUuid = (crypto as unknown as Loose).randomUUID;
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true, writable: true });
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require("@/src/lib/polyfills");
    });
  });
  afterAll(() => {
    // Put the real ones back for the other tests.
    // eslint-disable-next-line no-extend-native
    for (const name of NAMES) Object.defineProperty(Array.prototype, name, { value: saved[name], writable: true, configurable: true, enumerable: false });
    Object.defineProperty(crypto, "randomUUID", { value: savedUuid, configurable: true, writable: true });
  });

  const list = () => [3, 1, 4, 1, 5] as unknown as Loose & number[];

  it("finds from the end", () => {
    expect(list().findLast((n: unknown) => (n as number) < 4)).toBe(1);
    expect(list().findLastIndex((n: unknown) => (n as number) < 4)).toBe(3);
    expect(list().findLast(() => false)).toBeUndefined();
    expect(list().findLastIndex(() => false)).toBe(-1);
    expect(([] as unknown as Loose).findLast(() => true)).toBeUndefined();
  });

  it("copies instead of changing the array", () => {
    const original = list();
    expect(original.toSpliced(1, 2)).toEqual([3, 1, 5]);
    expect(original.toSpliced(1, 0, 9, 9)).toEqual([3, 9, 9, 1, 4, 1, 5]);
    expect(original.toSpliced(2)).toEqual([3, 1]);
    expect((original as unknown as Loose).toSpliced()).toEqual([3, 1, 4, 1, 5]);
    expect(original.toSorted()).toEqual([1, 1, 3, 4, 5]);
    expect(original.toSorted(((a: number, b: number) => b - a) as never)).toEqual([5, 4, 3, 1, 1]);
    expect(original.toReversed()).toEqual([5, 1, 4, 1, 3]);
    expect(original.with(0, 7)).toEqual([7, 1, 4, 1, 5]);
    expect(original.with(-1, 7)).toEqual([3, 1, 4, 1, 7]);
    expect(() => original.with(5, 7)).toThrow(RangeError);
    // ...and the original stays as it was.
    expect(original).toEqual([3, 1, 4, 1, 5]);
  });

  it("the router's own use: moving a route to just after the focused one", () => {
    const routes = ["a", "b", "c", "d"] as unknown as Loose;
    const moved = (routes.toSpliced(3, 1) as unknown as Loose).toSpliced(1, 0, "d");
    expect(moved).toEqual(["a", "d", "b", "c"]);
  });

  it("makes version 4 UUIDs", () => {
    const ids = new Set(Array.from({ length: 50 }, () => (crypto as unknown as Loose).randomUUID() as string));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("are hidden from for...in, like the real ones", () => {
    const keys: string[] = [];
    for (const key in [1]) keys.push(key);
    expect(keys).toEqual(["0"]);
  });
});
