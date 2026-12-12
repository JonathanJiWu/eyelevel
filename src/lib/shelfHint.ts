/**
 * Whether Editor's Choice had lists the last time this device loaded it.
 *
 * Discover holds space for the shelf while it loads only when it did. Holding
 * it on every visit made the page jump up a few hundred pixels whenever the
 * shelf turned out to be empty, moving the films and lenses people were about
 * to click (a click pressed on one film and released on another does
 * nothing). On a device's first visit the shelf, if there is one, appears
 * once it has loaded.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "eyelevel.editorsChoice.hadLists";

// Read through globalThis rather than `typeof window`, which the Expo Babel
// preset replaces with a constant per platform. There is no window while the
// static HTML is rendered; on native, window has no localStorage.
const scope = globalThis as { window?: { localStorage?: Storage } };
const hasWindow = () => scope.window !== undefined;

/** The browser's localStorage, or null on native, on the server or when blocked. */
function webStorage(): Storage | null {
  try {
    return scope.window?.localStorage ?? null;
  } catch {
    // Some private modes and privacy settings block storage: the hint is only a nicety.
    return null;
  }
}

function readWeb(storage: Storage | null): boolean {
  try {
    return storage?.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

let hadLists = readWeb(webStorage());
if (!webStorage() && hasWindow()) {
  // Native: AsyncStorage answers long before the shelf comes back from the database.
  AsyncStorage.getItem(KEY).then(
    (value) => {
      hadLists = value === "1";
    },
    () => undefined,
  );
}

/** Whether to hold space for Editor's Choice while it loads. */
export function shelfHadLists(): boolean {
  return hadLists;
}

/** Remember whether the shelf has lists, for the next visit. */
export function rememberShelf(hasLists: boolean): void {
  if (hasLists === hadLists) return;
  hadLists = hasLists;
  const value = hasLists ? "1" : "0";
  const storage = webStorage();
  if (storage) {
    try {
      storage.setItem(KEY, value);
    } catch {
      // Full or blocked: the next visit just won't hold the space.
    }
  } else if (hasWindow()) {
    AsyncStorage.setItem(KEY, value).catch(() => undefined);
  }
}
