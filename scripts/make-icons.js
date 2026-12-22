#!/usr/bin/env node
/**
 * Writes every size of eyelevel's icon that the app, the website, the README
 * and the store listings use, from the artist's files in assets/icon-source:
 *
 *   node scripts/make-icons.js
 *
 * The icon: a vintage medium-format camera, its viewfinder hood open, a sepia
 * portrait on the focusing screen. The sources, as the artist delivered them
 * (the second set, for app 1.2.2):
 *
 *   app-icon.png              the square icon: iPhone, the App Store, and everywhere else
 *   adaptive-foreground.png   Android: the camera on a transparent layer, inside the safe zone
 *   adaptive-background.png   Android: the backdrop behind it
 *   themed.png                Android 13+ themed icons: the camera in white, drawn over the foreground's camera
 *   launch.png                the launch screen: the camera on a transparent background
 *   apple-touch-icon.png      the website on an iPhone's home screen, drawn at 180 px
 *   favicon-16.png, -32, -48  browser tabs, drawn at each size with more contrast
 *   play-icon.png             the Google Play listing's icon
 *   play-feature-graphic.png  the Google Play listing's banner
 *
 * Writes the files in OUTPUTS below, and public/favicon.ico from the three
 * favicons (Expo leaves a favicon.ico in public/ as it is). Images are decoded,
 * resized and composited in the Playwright Chromium the end-to-end tests use;
 * the PNGs are encoded here, so the ones Apple and Google want without an
 * alpha channel (the App Store icon, the Play feature graphic) have none.
 */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const SOURCES = path.join(ROOT, "assets/icon-source");
// The app's dark background (src/theme/colors.ts), under anything without an alpha channel.
const INK = "#0E0D0B";

/** file, width × height, source, whether it keeps an alpha channel, and optionally rounded corners (a share of the width). */
const OUTPUTS = [
  { file: "assets/images/icon.png", size: [1024, 1024], source: "app-icon.png", alpha: false },
  { file: "assets/images/adaptive-icon.png", size: [1024, 1024], source: "adaptive-foreground.png", alpha: true },
  { file: "assets/images/adaptive-icon-background.png", size: [1024, 1024], source: "adaptive-background.png", alpha: false },
  { file: "assets/images/adaptive-icon-monochrome.png", size: [1024, 1024], source: "themed.png", alpha: true },
  { file: "assets/images/splash-icon.png", size: [1024, 1024], source: "launch.png", alpha: true },
  { file: "public/apple-touch-icon.png", size: [180, 180], source: "apple-touch-icon.png", alpha: false },
  { file: "docs/icon.png", size: [192, 192], source: "app-icon.png", alpha: true, corners: 0.2237 },
  { file: "store/google-play/icon.png", size: [512, 512], source: "play-icon.png", alpha: true },
  { file: "store/google-play/feature-graphic.png", size: [1024, 500], source: "play-feature-graphic.png", alpha: false },
];

/** public/favicon.ico: the artist's favicons, each at the size it was drawn for. */
const FAVICONS = [16, 32, 48].map((size) => ({ size, source: `favicon-${size}.png` }));

/**
 * Runs in the page: draws `source` (a data URL) onto a width × height canvas
 * and returns its pixels (RGBA, base64). Large reductions go in halves, which
 * keeps detail a single step loses.
 */
async function draw({ source, width, height, corners, background }) {
  const img = new Image();
  img.src = source;
  await img.decode();
  let [sx, sy, sw, sh] = [0, 0, img.naturalWidth, img.naturalHeight];
  let pic = img;
  while (sw / 2 >= width && sh / 2 >= height) {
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
  ctx.drawImage(pic, sx, sy, sw, sh, 0, 0, width, height);
  const bytes = ctx.getImageData(0, 0, width, height).data;
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(binary);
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

/** An .ico of PNG images (32 bits per pixel, up to 256 px), as browsers and Windows read them. */
function encodeIco(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2); // an icon (the first two bytes stay 0)
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, i) => {
    const entry = 6 + 16 * i;
    header[entry] = size % 256; // 0 means 256
    header[entry + 1] = size % 256;
    header.writeUInt16LE(1, entry + 4); // colour planes
    header.writeUInt16LE(32, entry + 6); // bits per pixel
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

const dataUrl = (name) => `data:image/${path.extname(name).slice(1)};base64,${fs.readFileSync(path.join(SOURCES, name)).toString("base64")}`;

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const render = async (options) => Buffer.from(await page.evaluate(draw, options), "base64");
    for (const out of OUTPUTS) {
      const [width, height] = out.size;
      const pixels = await render({ source: dataUrl(out.source), width, height, corners: out.corners, background: out.alpha ? null : INK });
      const file = path.join(ROOT, out.file);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, encodePng(width, height, pixels, out.alpha));
      console.log(`wrote ${out.file} (${width} × ${height}${out.alpha ? "" : ", no alpha channel"})`);
    }
    const icons = [];
    for (const { size, source } of FAVICONS) {
      icons.push({ size, png: encodePng(size, size, await render({ source: dataUrl(source), width: size, height: size }), true) });
    }
    fs.writeFileSync(path.join(ROOT, "public/favicon.ico"), encodeIco(icons));
    console.log(`wrote public/favicon.ico (${FAVICONS.map(({ size }) => `${size} × ${size}`).join(", ")})`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
