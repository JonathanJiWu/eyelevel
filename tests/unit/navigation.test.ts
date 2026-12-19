import { discoverHref, tabsPlacement, type NavState } from "@/src/lib/navigation";

// Only the pure helpers are under test; the router itself isn't loaded.
jest.mock("expo-router", () => ({}));

const tabs = (focused = "index"): NavState["routes"][number] => ({
  name: "(tabs)",
  state: { index: 0, routeNames: ["index", "lists", "profile"], routes: [{ name: focused }] },
});
const page = (name: string): NavState["routes"][number] => ({ name });
const ROOT_SCREENS = ["(tabs)", "movie/[id]", "list/[id]", "privacy"];
const stack = (...routes: NavState["routes"]): NavState => ({ index: routes.length - 1, routeNames: ROOT_SCREENS, routes });
/** expo-router keeps the app's root stack inside its own root navigator. */
const wrapped = (inner: NavState): NavState => ({ index: 0, routeNames: ["__root"], routes: [{ name: "__root", state: inner }] });

describe("tabsPlacement", () => {
  it("is 'current' on a tab", () => {
    expect(tabsPlacement(wrapped(stack(tabs("profile"))))).toBe("current");
  });

  it("is 'current' on a tab opened over a page from a link", () => {
    // /privacy opened from a link, then the avatar opened the tabs on top.
    expect(tabsPlacement(wrapped(stack(page("privacy"), tabs("profile"))))).toBe("current");
  });

  it("is 'below' on a page opened over the tabs, however deep", () => {
    expect(tabsPlacement(wrapped(stack(tabs(), page("movie/[id]"))))).toBe("below");
    expect(tabsPlacement(wrapped(stack(tabs(), page("movie/[id]"), page("list/[id]"))))).toBe("below");
    expect(tabsPlacement(stack(page("privacy"), tabs(), page("movie/[id]")))).toBe("below");
  });

  it("is 'none' on a page opened straight from a link", () => {
    expect(tabsPlacement(wrapped(stack(page("movie/[id]"))))).toBe("none");
    expect(tabsPlacement(wrapped(stack(page("movie/[id]"), page("movie/[id]"))))).toBe("none");
  });

  it("falls back to switching tabs when the state is unknown", () => {
    expect(tabsPlacement(undefined)).toBe("current");
    expect(tabsPlacement({ routes: [{ name: "__root" }] })).toBe("current");
  });

  it("reads a partial state (no index) as its last route", () => {
    expect(tabsPlacement({ routeNames: ROOT_SCREENS, routes: [tabs(), page("movie/[id]")] })).toBe("below");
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
