#!/usr/bin/env node
/**
 * How the genie plays, measured: the frames a browser drew while the publish window came out of its button and went
 * back into it, on the design preview's clips page.
 *
 *   UWU_DESIGN_PREVIEW=1 next dev -p 3000      (or `next start` on a build)
 *   node scripts/genie-measure.mjs [url]
 *
 * It answers one question a screenshot cannot: whether the motion was smooth. For each direction it prints how long
 * the picture stayed on screen, how many frames were drawn in that time, the usual gap between two frames and the
 * longest one, and how many gaps were longer than two frames of a 60 Hz screen. A browser of its own is opened,
 * because a window behind another is drawn about once a second and says nothing about motion.
 */
import { chromium } from 'playwright-core';

const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/+$/, '');
const RUNS = 5;
const LATE_MS = 34;

const browser = await chromium.launch({
  ...(process.env.UI_CHECK_CHROME ? { executablePath: process.env.UI_CHECK_CHROME } : { channel: 'chrome' }),
  args: ['--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

/** Watches the genie's layer come and go, and every frame drawn meanwhile. */
const WATCH = () => {
  const seen = { added: [], removed: [], frames: [] };
  let watching = false;
  const loop = (now) => {
    if (watching) seen.frames.push(now);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType === 1 && node.classList.contains('genie-layer')) {
          seen.added.push(performance.now());
          watching = true;
        }
      }
      for (const node of record.removedNodes) {
        if (node.nodeType === 1 && node.classList.contains('genie-layer')) seen.removed.push(performance.now());
      }
    }
  }).observe(document.body, { childList: true });
  window.__genie = seen;
};

const TAKE = (lateMs) => {
  const seen = window.__genie;
  const first = seen.added[0];
  const last = seen.removed[seen.removed.length - 1];
  const frames = seen.frames.filter((at) => at >= first && at <= last);
  const gaps = frames.slice(1).map((at, i) => at - frames[i]).sort((a, b) => a - b);
  seen.added = [];
  seen.removed = [];
  seen.frames = [];
  return { ms: Math.round(last - first), frames: frames.length, usual: Math.round((gaps[Math.floor(gaps.length / 2)] ?? 0) * 10) / 10, longest: Math.round(gaps[gaps.length - 1] ?? 0), late: gaps.filter((gap) => gap > lateMs).length };
};

// the design preview's clips page, with its fixtures active (a page of the app, not a query to the database)
const PREVIEW = new URL('/design-preview/clips', BASE);
PREVIEW.searchParams.set('state', 'active');
PREVIEW.searchParams.set('locale', 'en');
await page.goto(PREVIEW.href, { waitUntil: 'networkidle', timeout: 120_000 });
await page.locator('[role="tab"][id$="-history"]').click();
await page.getByRole('button', { name: 'View clips' }).first().click();
await page.waitForTimeout(2_000);
await page.evaluate(WATCH);

const rows = [];
for (let run = 0; run < RUNS; run++) {
  await page.locator('[role="dialog"]').first().getByRole('button', { name: /^Publish/ }).first().click();
  await page.waitForTimeout(1_600);
  const open = await page.evaluate(TAKE, LATE_MS);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1_400);
  const close = await page.evaluate(TAKE, LATE_MS);
  rows.push({ run: run + 1, open, close });
}
await browser.close();

for (const { run, open, close } of rows) {
  console.log(`run ${run}  open: ${open.ms} ms, ${open.frames} frames, usual gap ${open.usual} ms, longest ${open.longest} ms, late ${open.late}   close: ${close.ms} ms, ${close.frames} frames, usual gap ${close.usual} ms, longest ${close.longest} ms, late ${close.late}`);
}
