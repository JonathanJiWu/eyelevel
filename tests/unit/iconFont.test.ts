/**
 * The trimmed icon font (scripts/build-fonts.js): every icon the code uses is
 * in the glyph list, and in both font files, at Material Icons' code points.
 */
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const fonts = require("../../scripts/build-fonts.js") as {
  usedIconNames: () => string[];
  iconNamesIn: (text: string, glyphs: Record<string, number>) => string[];
  committedGlyphs: () => Record<string, number>;
  materialGlyphs: () => Record<string, number>;
  OUT_DIR: string;
  TEXT_FONTS: string[];
};

/**
 * Unpacks a WOFF2 font. In a child process: the WebAssembly decoder keeps a
 * Jest worker from exiting.
 */
function unpackWoff2(file: string): Buffer {
  const script = "require('fontverter').convert(require('fs').readFileSync(process.argv[1]), 'sfnt').then((b) => process.stdout.write(b.toString('base64')))";
  return Buffer.from(execFileSync(process.execPath, ["-e", script, file], { encoding: "utf8" }), "base64");
}

/** The code points a TrueType font maps (cmap subtables of format 4 and 12). */
function codePoints(font: Buffer): Set<number> {
  const tables = font.readUInt16BE(4);
  let cmap = -1;
  for (let i = 0; i < tables; i++) {
    const record = 12 + i * 16;
    if (font.toString("latin1", record, record + 4) === "cmap") cmap = font.readUInt32BE(record + 8);
  }
  if (cmap < 0) throw new Error("No cmap table");
  const points = new Set<number>();
  const subtables = font.readUInt16BE(cmap + 2);
  for (let i = 0; i < subtables; i++) {
    const at = cmap + font.readUInt32BE(cmap + 4 + i * 8 + 4);
    const format = font.readUInt16BE(at);
    if (format === 4) {
      const segments = font.readUInt16BE(at + 6) / 2;
      const ends = at + 14;
      const starts = ends + segments * 2 + 2;
      for (let s = 0; s < segments; s++) {
        const end = font.readUInt16BE(ends + s * 2);
        const start = font.readUInt16BE(starts + s * 2);
        for (let c = start; c <= end && c !== 0xffff; c++) points.add(c);
      }
    } else if (format === 12) {
      const groups = font.readUInt32BE(at + 12);
      for (let g = 0; g < groups; g++) {
        const start = font.readUInt32BE(at + 16 + g * 12);
        const end = font.readUInt32BE(at + 20 + g * 12);
        for (let c = start; c <= end; c++) points.add(c);
      }
    }
  }
  return points;
}

describe("icon font", () => {
  const glyphs = fonts.committedGlyphs();

  it("has every icon the code uses", () => {
    const missing = fonts.usedIconNames().filter((name) => !(name in glyphs));
    expect(missing).toEqual([]);
  });

  it("leaves out a line marked icon-scan-ignore: a quoted word on it that's an icon's name isn't an icon", () => {
    const material = fonts.materialGlyphs();
    expect(fonts.iconNamesIn('const role = "menu";', material)).toEqual(["menu"]);
    expect(fonts.iconNamesIn('const role = "menu"; // icon-scan-ignore: the ARIA role', material)).toEqual([]);
    // Only that line: an icon on the next one still counts.
    expect(fonts.iconNamesIn('const kind = "event"; // icon-scan-ignore\n<Icon name="close" />', material)).toEqual(["close"]);
  });

  it("keeps Material Icons' code points", () => {
    const material = fonts.materialGlyphs();
    for (const [name, point] of Object.entries(glyphs)) expect([name, point]).toEqual([name, material[name]]);
  });

  it.each(["eyelevel-icons.ttf", "eyelevel-icons.woff2"])("%s holds every listed icon", (file) => {
    const full = path.join(fonts.OUT_DIR, file);
    const points = codePoints(file.endsWith(".woff2") ? unpackWoff2(full) : fs.readFileSync(full));
    const absent = Object.entries(glyphs).filter(([, point]) => !points.has(point)).map(([name]) => name);
    expect(absent).toEqual([]);
    // And not the other 2,000-odd icons.
    expect(points.size).toBeLessThan(Object.keys(glyphs).length + 10);
  });

  it("has a WOFF2 copy of each text font", () => {
    for (const font of fonts.TEXT_FONTS) {
      expect(fs.existsSync(path.join(fonts.OUT_DIR, `${path.basename(font, ".ttf")}.woff2`))).toBe(true);
    }
  });
});
