/**
 * The contrast the declutter's shared parts rely on, in both themes, by WCAG
 * 2.1's measure: 3:1 for a control's edge, 4.5:1 for text.
 */
import { over } from "@/src/theme/blend";
import { palettes } from "@/src/theme/colors";

/** WCAG's relative luminance of a #RRGGBB colour. */
function luminance(hex: string): number {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) throw new Error(`Not a #RRGGBB colour: ${hex}`);
  const [r, g, b] = match.slice(1).map((pair) => {
    const c = parseInt(pair, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG's contrast ratio of two #RRGGBB colours, from 1 to 21. */
function contrast(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

test("the ratio is WCAG's: white on black is 21:1, a colour on itself 1:1", () => {
  expect(contrast("#FFFFFF", "#000000")).toBeCloseTo(21, 5);
  expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
  expect(contrast("#6C6356", "#6C6356")).toBe(1);
});

describe.each(["dark", "light"] as const)("the %s theme", (scheme) => {
  const colors = palettes[scheme];

  test("a control's edge (borderStrong) has 3:1 on the page and on a surface", () => {
    expect(contrast(colors.borderStrong, colors.background)).toBeGreaterThanOrEqual(3);
    expect(contrast(colors.borderStrong, colors.surface)).toBeGreaterThanOrEqual(3);
  });

  test("white on the danger button (dangerStrong) has 4.5:1", () => {
    expect(contrast("#FFFFFF", colors.dangerStrong)).toBeGreaterThanOrEqual(4.5);
  });

  test("a selected chip's text (primary) has 4.5:1 on its fill: primarySoft over surface", () => {
    expect(contrast(colors.primary, over(colors.primarySoft, colors.surface))).toBeGreaterThanOrEqual(4.5);
  });

  test("an inactive tab's label has 4.5:1 on the tab bar", () => {
    expect(contrast(colors.tabInactive, colors.tabBar)).toBeGreaterThanOrEqual(4.5);
  });

  test("muted text has 4.5:1 on the page and on a surface", () => {
    expect(contrast(colors.textMuted, colors.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.textMuted, colors.surface)).toBeGreaterThanOrEqual(4.5);
  });

  test("Main's text (primaryText) has 4.5:1 on its fill (primary)", () => {
    expect(contrast(colors.primaryText, colors.primary)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("over(top, bottom)", () => {
  test("composites a colour with alpha over an opaque one", () => {
    expect(over("rgba(255,255,255,0.5)", "#000000")).toBe("#808080");
    // primarySoft over surface, in the light theme, worked out by hand: 0.1 × 168 + 0.9 × 250 = 241.8, …
    expect(over("rgba(168, 67, 31, 0.10)", "#FAF6EF")).toBe("#F2E4DA");
  });

  test("an opaque top colour hides the one under it", () => {
    expect(over("#A8431F", "#FAF6EF")).toBe("#A8431F");
  });
});
