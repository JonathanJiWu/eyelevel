/**
 * One spacing scale (the declutter's shared parts, src/theme/colors.ts): every
 * gap, padding and margin written as a number in a .tsx file under app/ and
 * src/ is 0, 4, 8, 12, 16, 24, 32 or 48, written as spacing.* or as the
 * number. One that's off the scale snaps to the nearest step, upwards
 * between two (2→4, 6→8, 10→12, 14→16).
 *
 * Left out: the frozen files (e2e/audit/frozenFiles.ts) and legacyLook.ts (the
 * frozen regions' old looks, verbatim), and a line marked
 * `// spacing-ok: <why>`. A component a frozen region draws keeps its values
 * ("drawn in a frozen region") unless it reads useFrozenLook(), and so does a
 * measure that isn't a step between things (an overlap, room for a bar).
 */
import fs from "fs";
import path from "path";
import { FROZEN_FILES } from "../../e2e/audit/frozenFiles";

const ROOT = path.join(__dirname, "..", "..");
const SCALE = [0, 4, 8, 12, 16, 24, 32, 48];
const LEFT_OUT = new Set([...FROZEN_FILES, "src/components/ui/legacyLook.ts"]);
const MARKED = /\/\/ spacing-ok: \S/;
/** A spacing property and where its value starts. */
const PROPERTY = /\b(gap|rowGap|columnGap|padding[A-Za-z]*|margin[A-Za-z]*)\s*:\s*/g;
/** A number in a value (not part of a name, such as spacing.xl or h2). */
const NUMBER = /(?<![\w.$-])-?\d+(?:\.\d+)?(?![\w.])/g;
/** Quoted text: "auto", "50%". */
const QUOTED = /(["'`])(?:\\.|(?!\1).)*\1/g;

function tsxFiles(dir: string): string[] {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return tsxFiles(rel);
    return entry.name.endsWith(".tsx") ? [rel] : [];
  });
}

/** The value after a property, up to the comma, brace or bracket that ends it. */
function valueAt(line: string, from: number): string {
  let depth = 0;
  for (let i = from; i < line.length; i++) {
    const c = line[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      if (depth === 0) return line.slice(from, i);
      depth--;
    } else if (c === "," && depth === 0) return line.slice(from, i);
  }
  return line.slice(from);
}

/** The step an off-scale value snaps to: the nearest, the upper one between two. */
function snap(value: number): number {
  return SCALE.reduce((best, step) => (Math.abs(step - value) < Math.abs(best - value) || (Math.abs(step - value) === Math.abs(best - value) && step > best) ? step : best));
}

/** A call's arguments, an array or an object inside a value: `Math.min(140, h)`, `interpolate({ inputRange: [0, 1] })`. */
const NESTED = /\([^()[\]{}]*\)|\[[^()[\]{}]*\]|\{[^()[\]{}]*\}/g;

/**
 * The numbers a value is written with: on its own, either side of `? :`, or
 * added on. Not a factor (`cell * 4`, `size / 2`), anything in quotes, or a
 * number inside a call, array or object (computed geometry, not a step).
 */
function numbersIn(value: string): string[] {
  let plain = value.replace(QUOTED, (quoted) => " ".repeat(quoted.length));
  for (let before = ""; before !== plain; ) {
    before = plain;
    plain = plain.replace(NESTED, (nested) => " ".repeat(nested.length));
  }
  return Array.from(plain.matchAll(NUMBER))
    .filter((number) => {
      const before = plain.slice(0, number.index).trimEnd().slice(-1);
      const after = plain.slice(number.index + number[0].length).trimStart()[0];
      return before !== "*" && before !== "/" && after !== "*" && after !== "/";
    })
    .map((number) => number[0]);
}

/** Every spacing number in a file that's off the scale: "file:line prop: value (snap to n)". */
function offScale(file: string, text: string): string[] {
  const found: string[] = [];
  text.split("\n").forEach((line, i) => {
    if (MARKED.test(line)) return;
    for (const property of line.matchAll(PROPERTY)) {
      for (const number of numbersIn(valueAt(line, property.index + property[0].length))) {
        const n = Math.abs(Number(number));
        if (!SCALE.includes(n)) found.push(`${file}:${i + 1} ${property[1]}: ${number} (snap to ${snap(n)})`);
      }
    }
  });
  return found;
}

describe("the spacing scale", () => {
  it("reads the values a style can be written with", () => {
    expect(offScale("x.tsx", "const s = { gap: 6, paddingHorizontal: 14, marginTop: -10 };")).toEqual([
      "x.tsx:1 gap: 6 (snap to 8)",
      "x.tsx:1 paddingHorizontal: 14 (snap to 16)",
      "x.tsx:1 marginTop: -10 (snap to 12)",
    ]);
    expect(offScale("x.tsx", "<View style={{ marginLeft: i ? -18 : 0, rowGap: 2 }} />")).toEqual(["x.tsx:1 marginLeft: -18 (snap to 16)", "x.tsx:1 rowGap: 2 (snap to 4)"]);
    // Added on, it counts; a factor, a token or a string doesn't.
    expect(offScale("x.tsx", "const s = { paddingTop: insets.top + 6, marginLeft: -size * 0.3, padding: cell * 4 };")).toEqual(["x.tsx:1 paddingTop: 6 (snap to 8)"]);
    expect(offScale("x.tsx", "const s = { gap: spacing.sm, margin: 0, paddingTop: insets.top + 16, marginLeft: \"auto\", columnGap: 48, padding: size / 2 };")).toEqual([]);
    // Computed inside a call: geometry, not a step.
    expect(offScale("x.tsx", "<View style={{ marginTop: -Math.min(140, h * 0.45), marginBottom: p.interpolate({ inputRange: [0, 1], outputRange: [0, -h] }) }} />")).toEqual([]);
    // A marked line says why it keeps its value.
    expect(offScale("x.tsx", "  notice: { gap: 10, padding: 12 }, // spacing-ok: drawn in a frozen region")).toEqual([]);
    expect(offScale("x.tsx", "  notice: { gap: 10 }, // spacing-ok:")).toEqual(["x.tsx:1 gap: 10 (snap to 12)"]);
  });

  it("snaps to the nearest step, upwards between two", () => {
    expect([1, 2, 3, 5, 6, 9, 10, 14, 20, 56, 80].map(snap)).toEqual([0, 4, 4, 4, 8, 8, 12, 16, 24, 48, 48]);
  });

  it("is the only scale in app/ and src/ (outside the frozen files)", () => {
    const files = [...tsxFiles("app"), ...tsxFiles("src")].filter((file) => !LEFT_OUT.has(file));
    expect(files.length).toBeGreaterThan(100);
    const found = files.flatMap((file) => offScale(file, fs.readFileSync(path.join(ROOT, file), "utf8")));
    expect(found).toEqual([]);
  });
});
