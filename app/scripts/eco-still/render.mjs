#!/usr/bin/env node
/**
 * `npm run eco:still` — the hero's still, rendered by the hero's own scene.
 *
 * Phones, slow GPUs and the reduced-motion setting never load the live scene
 * (`app/_site/eco/HeroVisual.tsx`); they keep this picture of it. So the still
 * is not drawn by hand: this opens the design-preview page that draws the scene
 * once at a fixed moment (`/design-preview/eco-still`), takes the canvas as a
 * transparent WebP, and writes it at two widths.
 *
 * Needs the app running with the preview on:
 *   UWU_DESIGN_PREVIEW=1 npx next dev -p 3100 &
 *   npm run eco:still
 *
 * Environment: UI_CHECK_URL (default http://localhost:3100), UI_CHECK_CHROME (a
 * Chromium executable; without it the installed Google Chrome).
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

const BASE = (process.env.UI_CHECK_URL ?? 'http://localhost:3100').replace(/\/+$/, '');
const OUT = fileURLToPath(new URL('../../public/brand/', import.meta.url));
/** What the stills are rendered from; their hashes are stamped beside this script, and `still.test.ts` holds the stamp to them. */
const SOURCES = { scene: '../../src/app/_site/eco/scene.ts', still: '../../src/app/_site/eco/still.ts' };
const STAMP = fileURLToPath(new URL('./stamp.json', import.meta.url));
const sourceHash = (relative) =>
  createHash('sha256').update(readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8').replace(/\r\n/g, '\n')).digest('hex');
/** The page's still is shown at 560 px on a desktop (two device pixels each) and 300 px on a phone. */
const SIZES = [
  { width: 1120, quality: 0.76, file: 'eco-hero.webp', budget: 220 * 1024 },
  { width: 640, quality: 0.7, file: 'eco-hero-640.webp', budget: 100 * 1024 },
];

const executablePath = process.env.UI_CHECK_CHROME;
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : { channel: 'chrome' }),
  // a headless browser has no GPU: draw with the software renderer, for a picture that does not move
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
try {
  for (const { width, quality, file, budget } of SIZES) {
    const page = await browser.newPage({ viewport: { width, height: width }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    await page.goto(`${BASE}/design-preview/eco-still?size=${width}&quality=${quality}`, { waitUntil: 'networkidle', timeout: 120_000 });
    await page.waitForFunction(() => typeof window.__ecoStill === 'string', undefined, { timeout: 90_000 });
    if (errors.length > 0) throw new Error(`the scene logged errors:\n${errors.join('\n')}`);
    const url = await page.evaluate(() => window.__ecoStill ?? '');
    if (!url.startsWith('data:image/webp;base64,')) throw new Error(`the canvas did not give a WebP (${url.slice(0, 32)}…)`);
    const bytes = Buffer.from(url.slice('data:image/webp;base64,'.length), 'base64');
    if (bytes.length > budget) throw new Error(`${file} is ${Math.round(bytes.length / 1024)} kB, over its ${budget / 1024} kB budget`);
    writeFileSync(`${OUT}${file}`, bytes);
    console.log(`${file}: ${width}×${width}, ${Math.round(bytes.length / 1024)} kB`);
    await page.close();
  }
  // only once both stills are written: a run that stopped half-way leaves the stamp, and the test, as they were
  writeFileSync(STAMP, `${JSON.stringify(Object.fromEntries(Object.entries(SOURCES).map(([name, path]) => [name, sourceHash(path)])), null, 2)}\n`);
  console.log(`stamp: ${STAMP}`);
} finally {
  await browser.close();
}
