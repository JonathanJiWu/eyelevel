#!/usr/bin/env node
/**
 * The font files in assets/fonts:
 *
 *  - eyelevel-icons.ttf (apps) and eyelevel-icons.woff2 (website): Material
 *    Icons cut down to the icons the code uses. Their names and code points
 *    are in src/components/ui/iconGlyphs.json, which is also the list of icon
 *    names TypeScript accepts.
 *  - The five text fonts as WOFF2, for the website. The apps use the TTFs
 *    from @expo-google-fonts directly.
 *
 *   npm run fonts             rebuild (after using a new icon: tsc names it)
 *   npm run fonts -- --check  fail if an icon the code uses is missing
 *
 * Icon names are found as string literals in app/ and src/. A name built at
 * run time can't be found that way: add it to EXTRA_ICONS. A quoted word
 * that's an icon's name but isn't an icon ("menu" as an ARIA role, "event" as
 * a kind): end its line with `// icon-scan-ignore`, and the scan skips the
 * whole line (so keep real icon names off it).
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(ROOT, "assets", "fonts");
const GLYPHS_FILE = path.join(ROOT, "src", "components", "ui", "iconGlyphs.json");
const VECTOR_ICONS = path.join(ROOT, "node_modules", "@expo", "vector-icons", "build", "vendor", "react-native-vector-icons");
const MATERIAL_TTF = path.join(VECTOR_ICONS, "Fonts", "MaterialIcons.ttf");
const MATERIAL_GLYPHS = path.join(VECTOR_ICONS, "glyphmaps", "MaterialIcons.json");

/** Icons used under names the source scan can't see. */
const EXTRA_ICONS = [];

const TEXT_FONTS = [
  "@expo-google-fonts/instrument-serif/400Regular/InstrumentSerif_400Regular.ttf",
  "@expo-google-fonts/instrument-serif/400Regular_Italic/InstrumentSerif_400Regular_Italic.ttf",
  "@expo-google-fonts/instrument-sans/400Regular/InstrumentSans_400Regular.ttf",
  "@expo-google-fonts/instrument-sans/600SemiBold/InstrumentSans_600SemiBold.ttf",
  "@expo-google-fonts/courier-prime/400Regular/CourierPrime_400Regular.ttf",
];

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sourceFiles(full);
    return /\.(tsx?|jsx?)$/.test(entry.name) ? [full] : [];
  });
}

function materialGlyphs() {
  return JSON.parse(fs.readFileSync(MATERIAL_GLYPHS, "utf8"));
}

/** A line with this on it is left out of the scan. */
const IGNORE = "icon-scan-ignore";

/** Material icon names that appear as string literals in `text`, except on a line marked icon-scan-ignore. */
function iconNamesIn(text, glyphs) {
  const names = new Set();
  for (const line of text.split("\n")) {
    if (line.includes(IGNORE)) continue;
    for (const match of line.matchAll(/["'`]([a-z0-9-]+)["'`]/g)) {
      if (Object.prototype.hasOwnProperty.call(glyphs, match[1])) names.add(match[1]);
    }
  }
  return [...names];
}

/** Material icon names that appear as string literals in the app's code. */
function usedIconNames(glyphs = materialGlyphs()) {
  const names = new Set(EXTRA_ICONS);
  for (const file of [...sourceFiles(path.join(ROOT, "app")), ...sourceFiles(path.join(ROOT, "src"))]) {
    for (const name of iconNamesIn(fs.readFileSync(file, "utf8"), glyphs)) names.add(name);
  }
  for (const name of names) {
    if (!Object.prototype.hasOwnProperty.call(glyphs, name)) throw new Error(`"${name}" in EXTRA_ICONS isn't a Material icon.`);
  }
  return [...names].sort();
}

function committedGlyphs() {
  return fs.existsSync(GLYPHS_FILE) ? JSON.parse(fs.readFileSync(GLYPHS_FILE, "utf8")) : {};
}

async function build() {
  const subsetFont = require("subset-font");
  const { convert } = require("fontverter");
  const glyphs = materialGlyphs();
  const names = usedIconNames(glyphs);
  const text = names.map((name) => String.fromCodePoint(glyphs[name])).join("");
  const material = fs.readFileSync(MATERIAL_TTF);
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const outputs = [
    ["eyelevel-icons.ttf", await subsetFont(material, text, { targetFormat: "sfnt" })],
    ["eyelevel-icons.woff2", await subsetFont(material, text, { targetFormat: "woff2" })],
  ];
  for (const font of TEXT_FONTS) {
    const ttf = fs.readFileSync(path.join(ROOT, "node_modules", font));
    outputs.push([`${path.basename(font, ".ttf")}.woff2`, await convert(ttf, "woff2")]);
  }
  for (const [name, data] of outputs) {
    fs.writeFileSync(path.join(OUT_DIR, name), data);
    console.log(`${String(data.length).padStart(7)} bytes  assets/fonts/${name}`);
  }
  const map = Object.fromEntries(names.map((name) => [name, glyphs[name]]));
  fs.writeFileSync(GLYPHS_FILE, `${JSON.stringify(map, null, 2)}\n`);
  console.log(`${names.length} icons (of ${Object.keys(glyphs).length}) in src/components/ui/iconGlyphs.json`);
}

function check() {
  const have = committedGlyphs();
  const used = usedIconNames();
  const missing = used.filter((name) => !(name in have));
  const unused = Object.keys(have).filter((name) => !used.includes(name));
  if (unused.length) console.warn(`Not used any more (harmless; npm run fonts drops them): ${unused.join(", ")}`);
  if (missing.length) {
    console.error(`Icons used but missing from the icon font: ${missing.join(", ")}. Run npm run fonts.`);
    return false;
  }
  console.log(`All ${used.length} icons the code uses are in the icon font.`);
  return true;
}

module.exports = { usedIconNames, iconNamesIn, committedGlyphs, materialGlyphs, GLYPHS_FILE, OUT_DIR, TEXT_FONTS };

if (require.main === module) {
  if (process.argv.includes("--check")) {
    process.exitCode = check() ? 0 : 1;
  } else {
    build().catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
  }
}
