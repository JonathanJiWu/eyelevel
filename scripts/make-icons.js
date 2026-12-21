#!/usr/bin/env node
/**
 * Writes every size of eyelevel's icon that the app, the website, the README
 * and the store listings use, from the artist's files in assets/icon-source:
 *
 *   node scripts/make-icons.js
 *
 * The icon: a medium-format camera seen from above, its viewfinder hood open,
 * a portrait on the focusing screen. The sources, as the artist delivered them:
 *
 *   app-icon.webp              the square icon: iPhone, the App Store, and everywhere else
 *   adaptive-foreground.webp   Android: the camera on a transparent layer, inside the safe zone
 *   adaptive-background.webp   Android: the backdrop behind it
 *   themed.webp                Android 13+ themed icons: the camera's outline in white
 *   launch.webp                the launch screen: the camera on a transparent background
 *   small.webp                 browser tabs: more contrast, for 16 to 48 px
 *   play-icon.webp             the Google Play listing's icon
 *   play-feature-graphic.webp  the Google Play listing's banner
 *
 * Writes the files in OUTPUTS below. Images are decoded, resized and
 * composited in the Playwright Chromium the end-to-end tests use; the PNGs are
 * encoded here, so the ones Apple and Google want without an alpha channel
 * (the App Store icon, the Play feature graphic) have none.
 */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const SOURCES = path.join(ROOT, "assets/icon-source");
// The app's dark background (src/theme/colors.ts), under anything without an alpha channel.
const INK = "#0E0D0B";

/**
 * file, width × height, source, whether it keeps an alpha channel, and
 * optionally rounded corners (a share of the width) or another source whose
 * drawing this one is scaled and centred to match.
 */
const OUTPUTS = [
  { file: "assets/images/icon.png", size: [1024, 1024], source: "app-icon.webp", alpha: false },
  { file: "assets/images/adaptive-icon.png", size: [1024, 1024], source: "adaptive-foreground.webp", alpha: true },
  { file: "assets/images/adaptive-icon-background.png", size: [1024, 1024], source: "adaptive-background.webp", alpha: false },
  // The artist drew the outline at the launch screen's size: Android shows only
  // the middle of the layer, so it's scaled to sit exactly where the camera does.
  { file: "assets/images/adaptive-icon-monochrome.png", size: [1024, 1024], source: "themed.webp", alpha: true, matchTo: "adaptive-foreground.webp" },
  { file: "assets/images/splash-icon.png", size: [1024, 1024], source: "launch.webp", alpha: true },
  { file: "assets/images/favicon.png", size: [196, 196], source: "small.webp", alpha: true, corners: 0.22 },
  { file: "public/apple-touch-icon.png", size: [180, 180], source: "app-icon.webp", alpha: false },
  { file: "docs/icon.png", size: [192, 192], source: "app-icon.webp", alpha: true, corners: 0.2237 },
  { file: "store/google-play/icon.png", size: [512, 512], source: "play-icon.webp", alpha: true },
  { file: "store/google-play/feature-graphic.png", size: [1024, 500], source: "play-feature-graphic.webp", alpha: false },
];

/**
 * Runs in the page: draws `source` (a data URL) onto a width × height canvas
 * and returns its pixels (RGBA, base64). `from` and `to` are boxes
 * [x, y, w, h] in the source and on the canvas (default: all of each).
 * Large reductions go in halves, which keeps detail a single step loses.
 */
async function draw({ source, width, height, from, to, corners, background }) {
  const img = new Image();
  img.src = source;
  await img.decode();
  let [sx, sy, sw, sh] = from || [0, 0, img.naturalWidth, img.naturalHeight];
  const [dx, dy, dw, dh] = to || [0, 0, width, height];
  let pic = img;
  while (sw / 2 >= dw && sh / 2 >= dh) {
    const half = document.createElement("canvas");
    half.width = Math.ceil(sw / 2);
    half.height = Math.ceil(sh / 2);
    const h = half.getContext("2d");
    h.imageSmoothingQuality = "high";
    h.drawImage(pic, sx, sy, sw, sh, 0, 0, half.width, half.height);
    [pic, sx, sy, sw, sh] = [half, 0, 0, half.width, half.height];
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  if (corners) {
    ctx.beginPath();
    ctx.roundRect(0, 0, width, height, width * corners);
    ctx.clip();
  }
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(pic, sx, sy, sw, sh, dx, dy, dw, dh);
  const bytes = ctx.getImageData(0, 0, width, height).data;
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** The box [x, y, w, h] around a picture's visible pixels. */
function visibleBox(rgba, width, height) {
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] > 24) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    }
  }
  if (x1 < 0) throw new Error("The picture has no visible pixels.");
  return [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}

/** A PNG of RGBA pixels: truecolour with alpha, or without it (the alpha dropped). */
function encodePng(width, height, rgba, alpha) {
  const channels = alpha ? 4 : 3;
  const stride = width * channels;
  const rows = Buffer.alloc((stride + 1) * height);
  let previous = Buffer.alloc(stride);
  const candidates = [0, 1, 2, 3, 4].map(() => Buffer.alloc(stride));
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(stride);
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < channels; c++) row[x * channels + c] = rgba[(y * width + x) * 4 + c];
    }
    // Each row takes the filter that leaves the smallest numbers, which deflate best.
    let best = 0;
    let bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      const out = candidates[f];
      let sum = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= channels ? row[i - channels] : 0;
        const b = previous[i];
        const c = i >= channels ? previous[i - channels] : 0;
        let predicted = 0;
        if (f === 1) predicted = a;
        else if (f === 2) predicted = b;
        else if (f === 3) predicted = (a + b) >> 1;
        else if (f === 4) {
          const p = a + b - c;
          const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
          predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        const value = (row[i] - predicted) & 0xff;
        out[i] = value;
        sum += value < 128 ? value : 256 - value;
      }
      if (sum < bestSum) [best, bestSum] = [f, sum];
    }
    rows[y * (stride + 1)] = best;
    candidates[best].copy(rows, y * (stride + 1) + 1);
    previous = row;
  }
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits per channel
  header[9] = alpha ? 6 : 2; // RGBA or RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const dataUrl = (name) => `data:image/webp;base64,${fs.readFileSync(path.join(SOURCES, name)).toString("base64")}`;

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const render = async (options) => Buffer.from(await page.evaluate(draw, options), "base64");
    for (const out of OUTPUTS) {
      const [width, height] = out.size;
      const options = { source: dataUrl(out.source), width, height, corners: out.corners, background: out.alpha ? null : INK };
      if (out.matchTo) {
        // Scale the drawing to the other picture's width and centre it on the same point.
        const target = visibleBox(await render({ source: dataUrl(out.matchTo), width, height }), width, height);
        const own = visibleBox(await render({ source: options.source, width, height }), width, height);
        const scale = target[2] / own[2];
        const [w, h] = [own[2] * scale, own[3] * scale];
        const [cx, cy] = [target[0] + target[2] / 2, target[1] + target[3] / 2];
        // Boxes measured on a width × height render map back to the source's own pixels.
        const natural = await page.evaluate(async (src) => {
          const img = new Image();
          img.src = src;
          await img.decode();
          return [img.naturalWidth, img.naturalHeight];
        }, options.source);
        const [kx, ky] = [natural[0] / width, natural[1] / height];
        options.from = [own[0] * kx, own[1] * ky, own[2] * kx, own[3] * ky];
        options.to = [cx - w / 2, cy - h / 2, w, h];
      }
      const pixels = await render(options);
      const file = path.join(ROOT, out.file);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, encodePng(width, height, pixels, out.alpha));
      console.log(`wrote ${out.file} (${width} × ${height}${out.alpha ? "" : ", no alpha channel"})`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
