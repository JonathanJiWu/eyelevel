#!/usr/bin/env node
/**
 * Draws eyelevel's icon and writes every size the app, the website and the
 * README use:
 *
 *   node scripts/make-icons.js
 *
 * The icon: two overlapping rings, two friends' watchlists, and where they
 * overlap, the films you both want, an eye. It's drawn once, as SVG below, and
 * rendered with the Playwright Chromium the end-to-end tests use.
 *
 * Writes:
 *   assets/images/icon.svg                      the drawing, to edit elsewhere
 *   assets/images/icon.png                      1024 px: iOS, and the app icon everywhere else
 *   assets/images/adaptive-icon.png             Android: the rings on a transparent layer, inside the safe zone
 *   assets/images/adaptive-icon-monochrome.png  Android 13+ themed icons, in one colour
 *   assets/images/splash-icon.png               the launch screen (shown on #0E0D0B)
 *   assets/images/favicon.png                   browser tabs: bolder lines for 16–48 px
 *   public/apple-touch-icon.png                 the website on an iPhone home screen
 *   docs/icon.png                               the top of the README
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
// The app's own colours (src/theme/colors.ts): the dark background, cream text, amber accent.
const INK = "#0E0D0B";
const CREAM = "#F2ECE1";
const AMBER = "#E3A53C";
const GLOW = "#2A231A";

/** The lens two circles of radius r share when their centres sit d either side of (512, 512). */
function lens(r, d) {
  const h = Math.sqrt(r * r - d * d);
  return `M 512 ${512 - h} A ${r} ${r} 0 0 1 512 ${512 + h} A ${r} ${r} 0 0 1 512 ${512 - h} Z`;
}

/** The rings, the amber overlap and the eye, on a 1024 × 1024 canvas. */
function mark({ r = 236, d = 128, stroke = 46, pupil = 62, catchlight = true, ringColor = CREAM, lensColor = AMBER } = {}) {
  return [
    `<path d="${lens(r, d)}" fill="${lensColor}"/>`,
    `<circle cx="${512 - d}" cy="512" r="${r}" fill="none" stroke="${ringColor}" stroke-width="${stroke}"/>`,
    `<circle cx="${512 + d}" cy="512" r="${r}" fill="none" stroke="${ringColor}" stroke-width="${stroke}"/>`,
    `<circle cx="512" cy="512" r="${pupil}" fill="${INK}"/>`,
    catchlight ? `<circle cx="${512 + pupil * 0.36}" cy="${512 - pupil * 0.4}" r="${pupil * 0.26}" fill="${CREAM}"/>` : "",
  ].join("\n  ");
}

/** A warm glow behind the rings, fading to the app's background at the edges. */
const BACKGROUND = `<defs><radialGradient id="glow" cx="50%" cy="42%" r="70%"><stop offset="0" stop-color="${GLOW}"/><stop offset="1" stop-color="${INK}"/></radialGradient></defs>
  <rect width="1024" height="1024" fill="url(#glow)"/>`;
// Bolder, larger rings for tiny sizes, where thin lines blur away.
const BOLD = { r: 290, d: 160, stroke: 80, pupil: 80, catchlight: false };
// Android shows the middle of the adaptive icon through a circle, squircle or other mask: keep the rings
// well inside its 66 dp safe zone (of 108 dp), with room to breathe.
const SAFE = "translate(512 512) scale(0.68) translate(-512 -512)";

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">\n  ${body}\n</svg>\n`;

const ICON = svg(`${BACKGROUND}\n  ${mark()}`);
const OUTPUTS = [
  // file, size, svg, corner radius (share of the size) or null for square, transparent background?
  ["assets/images/icon.png", 1024, ICON, null, false],
  ["assets/images/adaptive-icon.png", 1024, svg(`<g transform="${SAFE}">\n  ${mark()}\n  </g>`), null, true],
  [
    "assets/images/adaptive-icon-monochrome.png",
    1024,
    // One colour: the rings and the overlap solid, the eye cut out of it.
    svg(`<defs><mask id="eye"><rect width="1024" height="1024" fill="#fff"/><circle cx="512" cy="512" r="62" fill="#000"/></mask></defs>
  <g transform="${SAFE}" mask="url(#eye)">\n  ${mark({ ringColor: "#fff", lensColor: "#fff", catchlight: false })}\n  </g>`),
    null,
    true,
  ],
  ["assets/images/splash-icon.png", 1024, svg(mark()), null, true],
  ["assets/images/favicon.png", 196, svg(`${BACKGROUND}\n  ${mark(BOLD)}`), 0.22, true],
  ["public/apple-touch-icon.png", 180, ICON, null, false],
  ["docs/icon.png", 192, ICON, 0.2237, true],
];

async function main() {
  fs.writeFileSync(path.join(ROOT, "assets/images/icon.svg"), ICON);
  console.log("wrote assets/images/icon.svg");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    for (const [file, size, drawing, corners, transparent] of OUTPUTS) {
      await page.setViewportSize({ width: size, height: size });
      const radius = corners ? `${Math.round(size * corners)}px` : "0";
      await page.setContent(
        `<!doctype html><style>html,body{margin:0;background:transparent}#icon{width:${size}px;height:${size}px;overflow:hidden;border-radius:${radius}}#icon svg{display:block;width:100%;height:100%}</style><div id="icon">${drawing}</div>`,
      );
      fs.mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true });
      await page.locator("#icon").screenshot({ path: path.join(ROOT, file), omitBackground: transparent });
      console.log(`wrote ${file} (${size} px)`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
