// The device hint that decides whether Discover holds space for Editor's
// Choice while it loads.
const mockAsyncStorage = { getItem: jest.fn(() => Promise.resolve<string | null>(null)), setItem: jest.fn(() => Promise.resolve()) };
jest.mock("@react-native-async-storage/async-storage", () => ({ __esModule: true, default: mockAsyncStorage }));

type Hint = typeof import("@/src/lib/shelfHint");
const KEY = "eyelevel.editorsChoice.hadLists";
const g = globalThis as { window?: unknown };

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    data,
  };
}

/** Load the module fresh, as a page load would, with `window` set up as given. */
function load(window?: unknown): Hint {
  if (window !== undefined) g.window = window;
  let hint!: Hint;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    hint = require("@/src/lib/shelfHint");
  });
  return hint;
}

beforeEach(() => jest.clearAllMocks());
afterEach(() => delete g.window);

describe("shelf hint", () => {
  it("holds no space on a device's first visit, and remembers a shelf with lists", () => {
    const storage = memoryStorage();
    const hint = load({ localStorage: storage });
    expect(hint.shelfHadLists()).toBe(false);
    hint.rememberShelf(true);
    expect(hint.shelfHadLists()).toBe(true);
    expect(storage.data.get(KEY)).toBe("1");
  });

  it("holds the space when the shelf had lists last time, until it turns out empty", () => {
    const storage = memoryStorage({ [KEY]: "1" });
    const hint = load({ localStorage: storage });
    expect(hint.shelfHadLists()).toBe(true);
    hint.rememberShelf(false);
    expect(hint.shelfHadLists()).toBe(false);
    expect(storage.data.get(KEY)).toBe("0");
  });

  it("copes with blocked storage", () => {
    const blocked = {
      get localStorage(): Storage {
        throw new Error("SecurityError");
      },
    };
    const hint = load(blocked);
    expect(hint.shelfHadLists()).toBe(false);
    expect(() => hint.rememberShelf(true)).not.toThrow();
    expect(hint.shelfHadLists()).toBe(true);
  });

  it("does nothing on the server, where there is no window", () => {
    const hint = load();
    expect(hint.shelfHadLists()).toBe(false);
    hint.rememberShelf(true);
    expect(mockAsyncStorage.getItem).not.toHaveBeenCalled();
    expect(mockAsyncStorage.setItem).not.toHaveBeenCalled();
  });

  it("uses AsyncStorage on native, where there is no localStorage", async () => {
    mockAsyncStorage.getItem.mockResolvedValueOnce("1");
    const hint = load({});
    expect(mockAsyncStorage.getItem).toHaveBeenCalledWith(KEY);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(hint.shelfHadLists()).toBe(true);
    hint.rememberShelf(false);
    expect(mockAsyncStorage.setItem).toHaveBeenCalledWith(KEY, "0");
  });
});
