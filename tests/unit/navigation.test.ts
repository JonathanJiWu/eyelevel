import { discoverHref, isTabPath, onDiscoverFilters, requestDiscoverFilters, tabsPlacement, type NavState } from "@/src/lib/navigation";

// Only the pure helpers are under test; the router itself isn't loaded.
jest.mock("expo-router", () => ({}));

const tabs = (focused = "index"): NavState["routes"][number] => ({
  name: "(tabs)",
  state: { index: 0, routeNames: ["index", "together", "lists", "friends"], routes: [{ name: focused }] },
});
const page = (name: string): NavState["routes"][number] => ({ name });
const ROOT_SCREENS = ["(tabs)", "profile", "movie/[id]", "list/[id]", "privacy"];
const stack = (...routes: NavState["routes"]): NavState => ({ index: routes.length - 1, routeNames: ROOT_SCREENS, routes });
/** expo-router keeps the app's root stack inside its own root navigator. */
const wrapped = (inner: NavState): NavState => ({ index: 0, routeNames: ["__root"], routes: [{ name: "__root", state: inner }] });

describe("tabsPlacement", () => {
  it("is 'current' on a tab", () => {
    expect(tabsPlacement(wrapped(stack(tabs("lists"))))).toBe("current");
  });

  it("is 'current' on a tab opened over a page from a link", () => {
    // /privacy opened from a link, then the avatar opened the tabs on top.
    expect(tabsPlacement(wrapped(stack(page("privacy"), tabs("lists"))))).toBe("current");
  });

  it("is 'below' on a page opened over the tabs, however deep", () => {
    expect(tabsPlacement(wrapped(stack(tabs(), page("movie/[id]"))))).toBe("below");
    expect(tabsPlacement(wrapped(stack(tabs(), page("movie/[id]"), page("list/[id]"))))).toBe("below");
    expect(tabsPlacement(stack(page("privacy"), tabs(), page("movie/[id]")))).toBe("below");
  });

  it("is 'below' on the profile page opened over a tab", () => {
    expect(tabsPlacement(wrapped(stack(tabs("lists"), page("profile"))))).toBe("below");
  });

  it("is 'none' on a page opened straight from a link", () => {
    expect(tabsPlacement(wrapped(stack(page("movie/[id]"))))).toBe("none");
    expect(tabsPlacement(wrapped(stack(page("movie/[id]"), page("movie/[id]"))))).toBe("none");
  });

  it("is 'none' on the profile page opened straight from a link", () => {
    expect(tabsPlacement(wrapped(stack(page("profile"))))).toBe("none");
  });

  it("falls back to switching tabs when the state is unknown", () => {
    expect(tabsPlacement(undefined)).toBe("current");
    expect(tabsPlacement({ routes: [{ name: "__root" }] })).toBe("current");
  });

  it("reads a partial state (no index) as its last route", () => {
    expect(tabsPlacement({ routeNames: ROOT_SCREENS, routes: [tabs(), page("movie/[id]")] })).toBe("below");
  });
});

describe("isTabPath", () => {
  it("is true for the four tabs", () => {
    for (const path of ["/", "/together", "/lists", "/friends"]) expect(isTabPath(path)).toBe(true);
  });

  it("is false for pages, the profile among them", () => {
    for (const path of ["/profile", "/movie/1", "/list/x"]) expect(isTabPath(path)).toBe(false);
  });
});

describe("discoverHref", () => {
  it("builds Discover addresses with filters, as a grid to browse", () => {
    expect(discoverHref({})).toBe("/?view=grid");
    expect(discoverHref({ genres: "35" })).toBe("/?genres=35&view=grid");
    expect(discoverHref({ yearFrom: "2010", yearTo: "2010" })).toBe("/?yearFrom=2010&yearTo=2010&view=grid");
    expect(discoverHref({ people: "525-director" })).toBe("/?people=525-director&view=grid");
    expect(discoverHref({ certification: "PG-13" })).toBe("/?certification=PG-13&view=grid");
  });
});

describe("Discover's filters requests", () => {
  it("a filters request made before Discover listens is delivered once when it subscribes, later ones live, and unsubscribing stops them", () => {
    // Asked for before Discover is on screen (a film page opened from a link).
    requestDiscoverFilters("streaming");
    const discover = jest.fn();
    const stop = onDiscoverFilters(discover);
    expect(discover).toHaveBeenCalledTimes(1);
    expect(discover).toHaveBeenLastCalledWith("streaming");

    // Delivered once: it isn't kept for whoever subscribes next.
    const later = jest.fn();
    const stopLater = onDiscoverFilters(later);
    expect(later).not.toHaveBeenCalled();
    stopLater();

    // Once Discover listens, requests arrive straight away.
    requestDiscoverFilters("streaming");
    expect(discover).toHaveBeenCalledTimes(2);
    expect(later).not.toHaveBeenCalled();

    // Unsubscribed, it hears no more: the next request waits for the next Discover.
    stop();
    requestDiscoverFilters("streaming");
    expect(discover).toHaveBeenCalledTimes(2);
    const next = jest.fn();
    onDiscoverFilters(next)();
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenLastCalledWith("streaming");
  });
});
