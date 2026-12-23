import { useNavigationContainerRef, useRouter } from "expo-router";
import { useMemo } from "react";

/** The tabs, by path. */
export type TabPath = "/" | "/together" | "/lists" | "/friends";

/** Every tab's path, in the tab bar's order. */
export const TAB_PATHS: readonly TabPath[] = ["/", "/together", "/lists", "/friends"];

/** Whether a path is one of the tabs, the pages with the tab bar. Your profile isn't: it's a page opened from the top bar. */
export function isTabPath(pathname: string): pathname is TabPath {
  return (TAB_PATHS as readonly string[]).includes(pathname);
}

/** The route of the tab navigator in the app's root stack. */
const TABS = "(tabs)";

/** The parts of a navigation state read here. */
export interface NavState {
  index?: number;
  routeNames?: string[];
  routes: { name: string; state?: NavState }[];
}

/**
 * Where the tabs are, seen from the page on screen: it is a tab ("current"),
 * a page opened over the tabs ("below"), or a page opened straight from a link
 * with no tabs under it ("none").
 */
export function tabsPlacement(root: NavState | undefined): "current" | "below" | "none" {
  // The root stack is the navigator that has the tabs among its screens.
  let stack = root;
  while (stack && !stack.routeNames?.includes(TABS)) stack = stack.routes[stack.index ?? 0]?.state;
  if (!stack) return "current";
  const index = stack.index ?? stack.routes.length - 1;
  if (stack.routes[index]?.name === TABS) return "current";
  return stack.routes.slice(0, index).some((route) => route.name === TABS) ? "below" : "none";
}

/**
 * Showing a tab from anywhere. From a page opened over the tabs, closes it
 * (and any others) back down to the tab. On a tab, switches tabs. On a page
 * opened straight from a link, opens the tabs on top, so Back returns to it.
 */
export function useTabNavigation() {
  const router = useRouter();
  const navigation = useNavigationContainerRef();
  return useMemo(() => {
    const showTab = (path: TabPath, params?: Record<string, string>) => {
      const href = params ? { pathname: path, params } : path;
      const root = navigation.isReady() ? (navigation.getRootState() as unknown as NavState) : undefined;
      if (tabsPlacement(root) === "below") router.dismissTo(href);
      else router.navigate(href);
    };
    /** Discover with one set of filters (a genre, a director, a year…), as a grid to browse. */
    const openDiscover = (params: Record<string, string>) => showTab("/", { ...params, view: "grid" });
    return { showTab, openDiscover };
  }, [router, navigation]);
}

/**
 * The address of Discover with these filters, as a grid to browse
 * ("/?genres=35&view=grid"), for links.
 */
export function discoverHref(params: Record<string, string>): string {
  return `/?${new URLSearchParams({ ...params, view: "grid" })}`;
}

const discoverResetListeners = new Set<() => void>();

/**
 * Asks Discover to start over: no search, no filters, scrolled to the top.
 * The logo does this, so it always leads to the same front page.
 */
export function requestDiscoverReset() {
  discoverResetListeners.forEach((listener) => listener());
}

/** Subscribes Discover to reset requests; returns the unsubscribe function. */
export function onDiscoverReset(listener: () => void): () => void {
  discoverResetListeners.add(listener);
  return () => {
    discoverResetListeners.delete(listener);
  };
}

/** A part of Discover's Filters to open at. */
type FiltersSection = "streaming";

const discoverFiltersListeners = new Set<(section: FiltersSection) => void>();
/** A request made while Discover wasn't listening, kept for when it does. */
let pendingDiscoverFilters: FiltersSection | null = null;

/**
 * Asks Discover to open its Filters at a section ("Add my services" on a film
 * page, signed out, opens them at Streaming). Discover may not be on screen
 * yet, for example after a film page opened straight from a link: then the
 * request waits, and Discover takes it once, when it subscribes.
 */
export function requestDiscoverFilters(section: FiltersSection) {
  if (discoverFiltersListeners.size) discoverFiltersListeners.forEach((listener) => listener(section));
  else pendingDiscoverFilters = section;
}

/** Subscribes Discover to filters requests, delivering one that waited; returns the unsubscribe function. */
export function onDiscoverFilters(listener: (section: FiltersSection) => void): () => void {
  discoverFiltersListeners.add(listener);
  const pending = pendingDiscoverFilters;
  pendingDiscoverFilters = null;
  if (pending) listener(pending);
  return () => {
    discoverFiltersListeners.delete(listener);
  };
}
