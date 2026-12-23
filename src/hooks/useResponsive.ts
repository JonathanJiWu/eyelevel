import { useWindowDimensions } from "react-native";
import { useTheme } from "@/src/context/ThemeContext";
import { MAX_CONTENT_WIDTH } from "@/src/theme/colors";

/**
 * The server has no window, so static HTML is rendered for a fixed default
 * size and the real size is used only after hydration. Rendering the same
 * layout on the server and in the first client render avoids React
 * hydration mismatches.
 */
const SSR_SIZE = { width: 1024, height: 768 };

export function useResponsive() {
  const window = useWindowDimensions();
  const { hydrated } = useTheme();
  const { width, height } = hydrated && window.width > 0 ? window : SSR_SIZE;
  const isDesktop = width >= 1024;
  /** The window's width, up to 1200, less a 16 px edge each side: Discover, the round and the pick page size from it. */
  const contentWidth = Math.min(width, MAX_CONTENT_WIDTH) - 32;
  /** The width inside a Container, whose edge is 24 on a computer: the pages inside one size from it. */
  const pageWidth = contentWidth - (isDesktop ? 16 : 0);
  return {
    width,
    height,
    contentWidth,
    pageWidth,
    isPhone: width < 600,
    isTablet: width >= 600 && width < 1024,
    isDesktop,
    isWide: width >= 900,
    /** Number of grid columns, 12 apart, so each tile is at least `minTile` wide in `within` (contentWidth unless given). */
    columns: (minTile: number, max = 8, within = contentWidth) => Math.max(2, Math.min(max, Math.floor((within + 12) / (minTile + 12)))),
  };
}
