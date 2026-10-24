/**
 * og-card — draws the share card, `scripts/og-card/card.html`, into
 * `public/brand/og.jpg`: the picture a link to uwumat9.com unfurls into
 * (ADR-078; English only since ADR-079).
 *
 *   npm run og:card
 *
 * The card is set in IBM Plex Sans Arabic, which nothing else installs as a
 * file (the app loads it through next/font). Once, without saving it to
 * package.json:
 *   npm i --no-save @fontsource/ibm-plex-sans-arabic@5.3.0
 *
 * Environment:
 *   UI_CHECK_CHROME  a Chrome/Chromium executable — the one the UI checks use;
 *                    without it the installed Google Chrome (`channel: 'chrome'`)
 */

import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { chromium } from 'playwright-core';

const CARD = new URL('./card.html', import.meta.url);
const OUT = fileURLToPath(new URL('../../public/brand/og.jpg', import.meta.url));
const FONT = fileURLToPath(
  new URL('../../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-latin-600-normal.woff2', import.meta.url),
);

const WIDTH = 1200;
const HEIGHT = 630;
/** Sharp enough for the small persimmon line; the card lands near 80 kB. */
const JPEG_QUALITY = 90;
/** Past about 300 kB WhatsApp shows the link with no picture. */
const SIZE_LIMIT = 300 * 1024;

function fail(message) {
  console.error(`og-card: ${message}`);
  process.exit(1);
}

if (!existsSync(FONT)) {
  fail('the card is set in IBM Plex Sans Arabic — install it once:\n  npm i --no-save @fontsource/ibm-plex-sans-arabic@5.3.0');
}

const executablePath = process.env.UI_CHECK_CHROME;
// file:// pages are opaque origins; without this flag Chromium refuses the fonts the card loads beside it
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : { channel: 'chrome' }),
  args: ['--allow-file-access-from-files'],
});

try {
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(fileURLToPath(CARD)).href);
  await page.evaluate(() => document.fonts.ready);
  // A missing face or picture would still draw — in a fallback font, with a hole — so it fails here instead.
  const missing = await page.evaluate(() => [
    ...[...document.fonts].filter((face) => face.status !== 'loaded').map((face) => `font ${face.family} ${face.weight}`),
    ...[...document.images].filter((image) => !image.complete || image.naturalWidth === 0).map((image) => `image ${image.src}`),
  ]);
  if (missing.length > 0) fail(`not loaded: ${missing.join(', ')}`);
  await page.screenshot({ path: OUT, type: 'jpeg', quality: JPEG_QUALITY });
} finally {
  await browser.close();
}

const size = statSync(OUT).size;
if (size >= SIZE_LIMIT) fail(`public/brand/og.jpg is ${Math.round(size / 1024)} kB — over the ${SIZE_LIMIT / 1024} kB WhatsApp shows`);
console.log(`public/brand/og.jpg — ${WIDTH}×${HEIGHT}, ${Math.round(size / 1024)} kB`);
