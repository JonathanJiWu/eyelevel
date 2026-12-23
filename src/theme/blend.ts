/**
 * Colour arithmetic for the palette: a see-through colour (`rgba()`) as it
 * shows over an opaque one. A selected chip is filled with primarySoft as it
 * shows over a surface, so its amber text keeps its contrast on any page.
 */

/** [red, green, blue, alpha] of `#RRGGBB` or `rgba(r, g, b, a)`. */
function channels(color: string): [number, number, number, number] {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (hex) return [parseInt(hex[1], 16), parseInt(hex[2], 16), parseInt(hex[3], 16), 1];
  const rgba = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)$/i.exec(color);
  if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), Number(rgba[4])];
  throw new Error(`Not a #RRGGBB or rgba() colour: ${color}`);
}

/** `top` (#RRGGBB or rgba()) composited over the opaque `bottom` (#RRGGBB), as #RRGGBB. */
export function over(top: string, bottom: string): string {
  const [r, g, b, a] = channels(top);
  const under = channels(bottom);
  if (under[3] !== 1) throw new Error(`The colour underneath must be opaque: ${bottom}`);
  const mix = (value: number, i: number) => Math.round(value * a + under[i] * (1 - a));
  return `#${[r, g, b].map((value, i) => mix(value, i).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}
