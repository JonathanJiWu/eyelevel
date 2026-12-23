/**
 * Color tokens: a warm "projection booth" dark mode (near-black with bone
 * text and a tungsten-amber accent) and a "matinee paper" light mode (cream
 * stock, ink text, rust accent).
 */
export interface Palette {
  background: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  /** A control's edge (fields, chips, Secondary buttons, a switch that's off): 3:1 on the page and on a surface. */
  borderStrong: string;
  text: string;
  textStrong: string;
  textMuted: string;
  primary: string;
  primaryText: string;
  primarySoft: string;
  danger: string;
  /** The fill of a destructive Main button (inside a confirmation): white on it has 4.5:1. */
  dangerStrong: string;
  dangerSoft: string;
  success: string;
  successSoft: string;
  warning: string;
  star: string;
  overlay: string;
  tabBar: string;
  tabActive: string;
  tabInactive: string;
  input: string;
  skeleton: string;
  posterFallback: string;
}

export const palettes: Record<"light" | "dark", Palette> = {
  dark: {
    background: "#0E0D0B",
    surface: "#171512",
    surfaceAlt: "#201D19",
    border: "#2F2A24",
    borderStrong: "#6B6257",
    text: "#E6DED0",
    textStrong: "#F6F0E4",
    textMuted: "#9C9285",
    primary: "#E3A53C",
    primaryText: "#1A1307",
    primarySoft: "rgba(227,165,60,0.14)",
    danger: "#D5604A",
    dangerStrong: "#B4442F",
    dangerSoft: "rgba(213,96,74,0.15)",
    success: "#93B283",
    successSoft: "rgba(147,178,131,0.15)",
    warning: "#E3A53C",
    star: "#E3A53C",
    overlay: "rgba(8,7,6,0.72)",
    tabBar: "#0E0D0B",
    tabActive: "#E3A53C",
    tabInactive: "#857C70",
    input: "#141210",
    skeleton: "#221F1B",
    posterFallback: "#23201B",
  },
  light: {
    background: "#F2ECE1",
    surface: "#FAF6EF",
    surfaceAlt: "#E8E0D2",
    border: "#D6CBB8",
    borderStrong: "#8C8172",
    text: "#2A2621",
    textStrong: "#15130F",
    textMuted: "#6C6356",
    primary: "#A8431F",
    primaryText: "#FFF8EE",
    primarySoft: "rgba(168,67,31,0.10)",
    danger: "#B3261E",
    dangerStrong: "#B3261E",
    dangerSoft: "rgba(179,38,30,0.10)",
    success: "#4D6B3C",
    successSoft: "rgba(77,107,60,0.12)",
    warning: "#8A5A00",
    star: "#B5761C",
    overlay: "rgba(20,17,13,0.45)",
    tabBar: "#F2ECE1",
    tabActive: "#A8431F",
    tabInactive: "#6C6356",
    input: "#FBF8F2",
    skeleton: "#E3DACB",
    posterFallback: "#DCD2C0",
  },
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
export const radius = { sm: 3, md: 5, lg: 8, pill: 999 } as const;
export const MAX_CONTENT_WIDTH = 1200;
