#!/usr/bin/env node
/**
 * ui-check — what a type check, a lint and a build cannot see, looked at in a
 * real browser over the running app.
 *
 * All three stay green while a dialog leaves focus behind its backdrop
 * (`CL-71`), while a portalled header adds a second banner landmark (`CL-68`),
 * or while a sentence pushes a phone page wider than the phone. So:
 *
 *   pages    every design-preview page (active, empty, and as a viewer), the landing, every
 *            public page, the sign-in pages and the 404 — in English and
 *            Arabic, at 1440, 1024, 768 and 390 px: axe-core finds nothing,
 *            nothing is wider than the viewport, no two controls cover each
 *            other, nothing is logged as an error.
 *   dialogs  every dialog the preview can open, in both languages: focus is
 *            inside it once it shows, axe finds nothing with it open, and
 *            Escape closes it and hands focus back to what opened it.
 *   menus    the account and organization menus by keyboard: Enter puts focus
 *            on the first item, ArrowUp wraps to the last, Escape gives focus
 *            back to the button.
 *   sheets   the phone sheets (the site's links, the dashboard's menu) at 390 px:
 *            Enter puts focus inside, axe finds nothing open, Escape gives focus
 *            back to the button.
 *   and on every page at rest, and with every dialog, menu and sheet open: no
 *   pane of glass hangs outside the blurred pane that is its backdrop root.
 *
 * It needs the app served with the preview switched on:
 *   UWU_DESIGN_PREVIEW=1 npx next start -p 3100 &
 *   npm run ui:check
 *
 * Environment:
 *   UI_CHECK_URL     where the app answers (default http://localhost:3100)
 *   UI_CHECK_CHROME  a Chrome/Chromium executable; without it the installed
 *                    Google Chrome is used (`channel: 'chrome'`, as on GitHub's runners)
 *   UI_CHECK_ONLY    pages | dialogs | menus | sheets — run one group
 *   UI_CHECK_WIDTHS  the page widths, comma-separated (default 1440,1024,768,390);
 *                    dialogs and menus use the first
 *   UI_CHECK_BUILD   the build id the fake server-action answers carry
 *                    (default: `.next/BUILD_ID`)
 *
 * The axe rule set is the one the register's audits use (WCAG 2.0–2.2 A/AA and
 * best practice), and "zero" is the bar — not a WCAG claim.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

import { PREVIEW_PAGE_IDS } from '../src/app/design-preview/[page]/pages.ts';
import { MESSAGES } from '../src/lib/messages.ts';
import { SITE_PAGES } from '../src/lib/site-paths.ts';

const APP_DIR = fileURLToPath(new URL('..', import.meta.url));
const BASE = (process.env.UI_CHECK_URL ?? 'http://localhost:3100').replace(/\/+$/, '');
const ONLY = process.env.UI_CHECK_ONLY ?? '';
const LOCALES = /** @type {const} */ (['en', 'ar']);
/** A desktop, the two tablet breakpoints (`lg` 1024, `md` 768 — where the site's links collided) and a phone; the first is the dialogs' and menus' width. */
const WIDTHS = widthsFrom(process.env.UI_CHECK_WIDTHS) ?? [1440, 1024, 768, 390];
const HEIGHT = 900;
const PAGE_CONCURRENCY = 4;
const NAVIGATION_TIMEOUT_MS = 90_000;
const FOCUS_TIMEOUT_MS = 3_000;
const SETTLE_MS = 400;
const SETTLE_TIMEOUT_MS = 4_000;
const SECOND_LOOK_MS = 1_200;
/** Two controls may touch; past this many pixels in both directions one covers the other. */
const COLLISION_TOLERANCE_PX = 2;
const LOCALE_COOKIE = 'rf_locale_v2';
/** The organization the design preview shows (`design-preview/[page]/page.tsx`). */
const PREVIEW_ORG = 'Acme Trading';
const MENU_ITEM = '[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"]';
/** A path no page answers: the 404 page is checked like any other, and its own 404 status is not an error. */
const NOT_FOUND_PATH = '/ui-check-no-such-page';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

const AXE_SOURCE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const BUILD_ID = process.env.UI_CHECK_BUILD ?? readFileSync(`${APP_DIR}/.next/BUILD_ID`, 'utf8').trim();

/** @param {'en' | 'ar'} locale @param {keyof typeof MESSAGES.en} key */
const label = (locale, key) => MESSAGES[locale][key];

/** `"1024,768"` → `[1024, 768]`; anything else is refused aloud rather than ignored. @param {string | undefined} raw */
function widthsFrom(raw) {
  if (!raw) return null;
  const widths = raw.split(',').map((part) => Number(part.trim()));
  if (widths.length === 0 || widths.some((width) => !Number.isInteger(width) || width < 280 || width > 3840)) {
    throw new Error(`UI_CHECK_WIDTHS must be whole pixel widths between 280 and 3840, comma-separated — got "${raw}"`);
  }
  return widths;
}

// ── what to look at ─────────────────────────────────────────────────────────

/** The sign-in pages are the folders under `app/(auth)/`, as the public pages are the ones under `app/(site)/`. */
function authPages() {
  const dir = `${APP_DIR}/src/app/(auth)`;
  return readdirSync(dir)
    .filter((name) => !name.startsWith('_') && statSync(`${dir}/${name}`).isDirectory())
    .map((name) => `/${name}`);
}

/** @param {'en' | 'ar'} locale */
function pageUrls(locale) {
  const preview = PREVIEW_PAGE_IDS.flatMap((id) => [
    `/design-preview/${id}?state=active&locale=${locale}`,
    `/design-preview/${id}?state=empty&locale=${locale}`,
    // the most restricted role: what a viewer may not use is not offered, and what is offered must pass too
    `/design-preview/${id}?state=active&locale=${locale}&role=viewer`,
  ]);
  return [...preview, '/', ...SITE_PAGES, ...authPages(), NOT_FOUND_PATH];
}

/**
 * Each dialog: the page it opens on, an optional disclosure to open first, and
 * the control that opens it. Labels come from the message table, so a copy edit
 * does not break the check — a renamed key does, loudly.
 *
 * `returnsTo` names where focus belongs after Escape when that is not the
 * trigger — a dialog opened from a menu item gives focus to the menu's button.
 *
 * @typedef {{ name: string, page: string, before?: (l: 'en' | 'ar') => Locate, trigger: (l: 'en' | 'ar') => Locate, returnsTo?: (l: 'en' | 'ar') => Locate }} DialogCheck
 * @typedef {{ role?: 'button' | 'menuitem', name?: string, exact?: boolean, expanded?: boolean, css?: string }} Locate
 */

/** @param {'en' | 'ar'} l */
const orgButton = (l) => ({ name: label(l, 'org.current').replace('{name}', PREVIEW_ORG), exact: true });
/** @type {DialogCheck[]} */
const DIALOGS = [
  { name: 'connect an engine', page: 'engines', trigger: (l) => ({ name: label(l, 'action.connectEngine'), exact: true }) },
  { name: 'replace key', page: 'engines', trigger: (l) => ({ name: label(l, 'eng.key.replace'), exact: true }) },
  {
    name: 'workflow steps, from a connection',
    page: 'engines',
    before: (l) => ({ name: label(l, 'wf.engine.show'), expanded: false }),
    trigger: (l) => ({ name: label(l, 'wf.view.open') }),
  },
  {
    name: 'turn a workflow off (confirmation)',
    page: 'engines',
    before: (l) => ({ name: label(l, 'wf.engine.show'), expanded: false }),
    trigger: (l) => ({ name: label(l, 'wf.engine.turnOff') }),
  },
  { name: 'workflow steps, from an install', page: 'workflows', trigger: (l) => ({ name: label(l, 'wf.view.open') }) },
  { name: 'workflow steps, from a run', page: 'runs', trigger: () => ({ css: 'table button' }) },
  { name: 'command palette', page: 'overview', trigger: (l) => ({ name: label(l, 'action.search') }) },
  { name: 'activity panel', page: 'overview', trigger: (l) => ({ name: label(l, 'a11y.activity') }) },
  {
    name: 'new organization, from the organization menu',
    page: 'overview',
    before: orgButton,
    trigger: (l) => ({ role: 'menuitem', name: label(l, 'org.create') }),
    returnsTo: orgButton,
  },
];

/**
 * Each menu button: how to find it. Both menus are portalled to the end of
 * `<body>`, so axe runs on them open without its `region` rule only
 * (`OPEN_MENU_SKIPS`) — the account menu used to skip axe altogether for that
 * one rule (`W-29`).
 *
 * @typedef {{ name: string, find: (page: import('playwright-core').Page, l: 'en' | 'ar') => import('playwright-core').Locator }} MenuCheck
 */
/** @type {MenuCheck[]} */
const MENUS = [
  { name: 'account menu', find: (page, l) => page.locator('button[aria-haspopup="menu"]').filter({ hasText: label(l, 'nav.account') }).first() },
  { name: 'organization menu', find: (page, l) => locate(page, orgButton(l)) },
];

/**
 * The sheets a phone opens from its bar: a button that shows links under it (a
 * disclosure, not a menu — no arrows). Opened from the keyboard, focus is on a
 * link inside; with it open axe finds nothing; Escape closes it with focus back
 * on the button.
 */
const SHEETS = [
  { name: 'site links sheet', path: () => '/' },
  { name: 'dashboard menu sheet', path: (/** @type {'en' | 'ar'} */ l) => `/design-preview/overview?state=active&locale=${l}` },
];
/** A phone's width, where both sheets have their button. */
const SHEET_WIDTH = 390;

// ── answers for the server actions a dialog calls ───────────────────────────

/** A connection's workflow list (one argument) or one workflow's steps (two) — what the preview's fixtures cannot answer. */
function actionAnswer(args) {
  if (args.length === 1) {
    return { ok: true, readAt: '2026-10-23T08:15:00.000Z', workflows: [{ id: 'Xy12', name: 'Orders → invoices', active: true, updatedAt: '2026-10-23T07:40:00.000Z' }] };
  }
  const steps = [
    { id: '0', name: 'Every morning', type: 'Schedule Trigger', starts: true, disabled: false },
    { id: '1', name: 'Low stock?', type: 'If', starts: false, disabled: false },
    { id: '2', name: 'Email the supplier', type: 'Gmail', starts: false, disabled: false },
  ];
  const links = [
    { from: '0', to: '1', kind: 'next', way: null, condition: null },
    { from: '1', to: '2', kind: 'next', way: { kind: 'yes' }, condition: null },
  ];
  return { ok: true, graph: { steps, links, truncated: false }, readAt: '2026-10-23T08:15:00.000Z' };
}

/** @param {import('playwright-core').Page} page */
async function answerServerActions(page) {
  await page.route(`${BASE}/design-preview/**`, async (route) => {
    const request = route.request();
    if (request.method() !== 'POST' || !request.headers()['next-action']) return route.continue();
    let args = [];
    try {
      args = JSON.parse(request.postData() ?? '[]');
    } catch {
      args = [];
    }
    const body = `0:{"a":"$@1","f":"","b":"${BUILD_ID}"}\n1:${JSON.stringify(actionAnswer(args))}\n`;
    return route.fulfill({ status: 200, contentType: 'text/x-component', body });
  });
}

// ── browser plumbing ────────────────────────────────────────────────────────

async function launch() {
  const executablePath = process.env.UI_CHECK_CHROME;
  return chromium.launch({
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
    args: ['--no-sandbox', '--disable-gpu'],
  });
}

/** @param {import('playwright-core').Browser} browser @param {'en' | 'ar'} locale @param {number} width */
async function newContext(browser, locale, width) {
  const context = await browser.newContext({ viewport: { width, height: HEIGHT }, reducedMotion: 'reduce' });
  await context.addCookies([{ name: LOCALE_COOKIE, value: locale, url: BASE }]);
  // An init script is injected by the browser itself, so the page's CSP — a nonce per request — does not apply to it.
  await context.addInitScript({ content: AXE_SOURCE });
  return context;
}

/** Errors the page logged or threw while it was open. @param {import('playwright-core').Page} page */
function collectErrors(page) {
  /** @type {string[]} */
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text().slice(0, 200));
  });
  page.on('pageerror', (error) => errors.push(`uncaught: ${String(error).slice(0, 200)}`));
  return errors;
}

/** Waits until no finite animation is running — an entrance half-faded reads as low contrast. @param {import('playwright-core').Page} page */
async function settle(page) {
  await within(
    page,
    () => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity),
    undefined,
    SETTLE_TIMEOUT_MS,
  );
  await page.waitForTimeout(SETTLE_MS);
}

/** Scroll through once so every entrance has run, then come back up. @param {import('playwright-core').Page} page */
async function revealAll(page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    window.scrollTo(0, 0);
  });
  await settle(page);
}

/** @param {import('playwright-core').Page} page @returns {Promise<string[]>} */
function runAxe(page, skip = /** @type {readonly string[]} */ ([])) {
  return page.evaluate(async ({ tags, off }) => {
    const axe = /** @type {any} */ (window).axe;
    const rules = Object.fromEntries(off.map((id) => [id, { enabled: false }]));
    const result = await axe.run(document, { runOnly: { type: 'tag', values: tags }, rules, resultTypes: ['violations'] });
    return result.violations.map(
      (v) => `axe ${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`,
    );
  }, { tags: AXE_TAGS, off: [...skip] });
}

/**
 * axe's findings that are still there on a second look. Something still moving
 * when the first run sampled it — a fade the clock had not finished — is gone a
 * moment later; a real defect is not.
 *
 * @param {import('playwright-core').Page} page
 */
async function axeFindings(page, skip = /** @type {readonly string[]} */ ([])) {
  const first = await runAxe(page, skip);
  if (first.length === 0) return first;
  await page.waitForTimeout(SECOND_LOOK_MS);
  return runAxe(page, skip);
}

/**
 * An open menu is portalled to the end of `<body>` — out of the blurred bar
 * that would otherwise be its backdrop root (`CL-80`) — so it sits outside
 * every landmark, which axe's best-practice `region` rule reports. A popup a
 * keyboard reaches by focus and `aria-controls` is not page content left out
 * of a landmark; every other rule still runs on it.
 */
const OPEN_MENU_SKIPS = ['region'];

/** The page is no wider than the window; if it is, name the outermost elements past the edge. @param {import('playwright-core').Page} page */
async function overflow(page) {
  return page.evaluate(() => {
    const width = window.innerWidth;
    if (document.documentElement.scrollWidth <= width) return [];
    const past = Array.from(document.body.querySelectorAll('*')).filter((el) => el.getBoundingClientRect().right > width + 1);
    const outermost = past.filter((el) => !past.includes(/** @type {Element} */ (el.parentElement)));
    return [
      `page is ${document.documentElement.scrollWidth}px wide in a ${width}px window: ` +
        outermost.slice(0, 3).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 3).join('.')}`).join(', '),
    ];
  });
}

/**
 * No control's words spill out of it, and no two controls cover each other. A
 * bar with more links than room does not make the page wider — the links
 * shrink and their words run over the next link — so neither axe nor the width
 * check saw the site's links colliding at 768px.
 *
 * Spilling is measured on the control itself (content wider than its box, with
 * nothing clipping it). Covering is measured per line — a link that wraps is
 * one box per line, not the rectangle around both — on the part of each box
 * its scrolling ancestors leave visible, and only between controls in the same
 * layer (the page, or one fixed or sticky bar: a bar floating over the content
 * is meant to). A control lying wholly inside another is layered on purpose (a
 * dialog's backdrop under its buttons, a "show password" button in its field).
 *
 * @param {import('playwright-core').Page} page
 */
async function collisions(page) {
  return page.evaluate((tolerance) => {
    const CONTROLS =
      'a[href],button,input:not([type="hidden"]),select,textarea,[role="button"],[role="link"],[role="tab"],[role="switch"],[role="menuitem"],[tabindex]:not([tabindex="-1"])';
    /** The ancestors that clip this element, as one visible window. */
    const clipOf = (el) => {
      let window_ = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
      for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
        const style = getComputedStyle(n);
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
        const box = n.getBoundingClientRect();
        window_ = {
          left: Math.max(window_.left, box.left),
          top: Math.max(window_.top, box.top),
          right: Math.min(window_.right, box.right),
          bottom: Math.min(window_.bottom, box.bottom),
        };
      }
      return window_;
    };
    const cut = (r, w) => {
      const box = { left: Math.max(r.left, w.left), top: Math.max(r.top, w.top), right: Math.min(r.right, w.right), bottom: Math.min(r.bottom, w.bottom) };
      return box.right - box.left >= 1 && box.bottom - box.top >= 1 ? box : null;
    };
    const layerOf = (el) => {
      for (let n = el.parentElement; n; n = n.parentElement) {
        const { position } = getComputedStyle(n);
        if (position === 'fixed' || position === 'sticky') return n;
      }
      return document.documentElement;
    };
    const name = (el) => {
      const words = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 24);
      return `${el.tagName.toLowerCase()} "${words}"`;
    };
    const within = (inner, outer) =>
      inner.left >= outer.left - 1 && inner.right <= outer.right + 1 && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;

    const controls = Array.from(document.querySelectorAll(CONTROLS))
      .filter((el) => !el.closest('[aria-hidden="true"],[inert]') && getComputedStyle(el).visibility !== 'hidden')
      .map((el) => {
        const clip = clipOf(el);
        const parts = Array.from(el.getClientRects()).map((r) => cut(r, clip)).filter((r) => r !== null);
        return { el, parts, box: el.getBoundingClientRect(), layer: layerOf(el) };
      })
      .filter((c) => c.parts.length > 0);

    const found = [];
    const FIELDS = new Set(['INPUT', 'TEXTAREA', 'SELECT']); // a field scrolls its own value
    for (const { el } of controls) {
      const style = getComputedStyle(el);
      const spill = el.scrollWidth - el.clientWidth;
      if (!FIELDS.has(el.tagName) && style.display !== 'inline' && style.overflowX === 'visible' && el.clientWidth > 0 && spill > tolerance) {
        found.push(`the words of ${name(el)} spill ${spill}px out of it`);
      }
    }
    for (const [i, a] of controls.entries()) {
      for (const b of controls.slice(i + 1)) {
        if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el)) continue;
        if (within(a.box, b.box) || within(b.box, a.box)) continue;
        const hit = a.parts.some((p) =>
          b.parts.some((q) => {
            const across = Math.min(p.right, q.right) - Math.max(p.left, q.left);
            const down = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
            return across > tolerance && down > tolerance;
          }),
        );
        if (hit) found.push(`${name(a.el)} overlaps ${name(b.el)}`);
      }
    }
    return found.slice(0, 5);
  }, COLLISION_TOLERANCE_PX);
}

/**
 * No pane of glass hangs outside the pane that blurs for it. An element with
 * `backdrop-filter` is the backdrop root of everything inside it, so a blurred
 * panel nested in a blurred bar blurs only the bar's own paint — where it hangs
 * below the bar, the page's words show through it sharp (the activity panel and
 * both phone sheets did, ADR-060's "a pane inside a pane"). Checked with every
 * dialog, menu and sheet open, and on every page at rest.
 *
 * @param {import('playwright-core').Page} page
 */
async function strandedGlass(page) {
  return page.evaluate((tolerance) => {
    const blurred = (n) => {
      const style = getComputedStyle(n);
      const filter = style.backdropFilter || style.getPropertyValue('-webkit-backdrop-filter');
      return Boolean(filter) && filter !== 'none';
    };
    const describe = (el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').filter(Boolean).slice(0, 2).join('.')}`;
    const found = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (!blurred(el)) continue;
      let root = el.parentElement;
      while (root && !blurred(root)) root = root.parentElement;
      if (!root) continue;
      const pane = el.getBoundingClientRect();
      if (pane.width < 1 || pane.height < 1) continue;
      const box = root.getBoundingClientRect();
      const outside = Math.max(box.left - pane.left, pane.right - box.right, box.top - pane.top, pane.bottom - box.bottom);
      if (outside > tolerance) found.push(`${describe(el)} hangs ${Math.round(outside)}px outside ${describe(root)}, the only thing it can blur`);
    }
    return found.slice(0, 5);
  }, COLLISION_TOLERANCE_PX);
}

/** @param {import('playwright-core').Page} page @param {Locate} spec */
function locate(page, spec) {
  if (spec.css) return page.locator(spec.css).filter({ visible: true }).first();
  const named = page.getByRole(spec.role ?? 'button', { name: spec.name, exact: spec.exact ?? false });
  const narrowed = spec.expanded === undefined ? named : named.and(page.locator(`[aria-expanded="${spec.expanded}"]`));
  return narrowed.filter({ visible: true }).first();
}

/** Polls until `predicate` holds in the page, or the time runs out. @returns {Promise<boolean>} */
async function within(page, predicate, arg, timeout = FOCUS_TIMEOUT_MS) {
  try {
    await page.waitForFunction(predicate, arg, { timeout, polling: 50 });
    return true;
  } catch {
    return false;
  }
}

/** Where focus is, in words, for a failure message. @param {import('playwright-core').Page} page */
function focusNow(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return '<body>';
    const words = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${el.tagName.toLowerCase()} "${words}"`;
  });
}

// ── the checks ──────────────────────────────────────────────────────────────

/** @param {import('playwright-core').Browser} browser */
async function checkPages(browser) {
  /** @type {string[]} */
  const failures = [];
  let count = 0;
  for (const locale of LOCALES) {
    for (const width of WIDTHS) {
      const context = await newContext(browser, locale, width);
      const queue = pageUrls(locale);
      const worker = async () => {
        for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
          const page = await context.newPage();
          const errors = collectErrors(page);
          try {
            await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
            await revealAll(page);
            const logged = path === NOT_FOUND_PATH ? errors.filter((e) => !/status of 404/.test(e)) : errors;
            const findings = [...(await axeFindings(page)), ...(await overflow(page)), ...(await collisions(page)), ...(await strandedGlass(page)), ...logged];
            for (const finding of findings) failures.push(`${path} [${locale} ${width}] ${finding}`);
          } catch (error) {
            failures.push(`${path} [${locale} ${width}] did not load: ${String(error).split('\n')[0]}`);
          } finally {
            count += 1;
            await page.close();
          }
        }
      };
      await Promise.all(Array.from({ length: PAGE_CONCURRENCY }, worker));
      await context.close();
    }
  }
  return { name: 'pages', count, failures };
}

/** @param {import('playwright-core').Browser} browser */
async function checkDialogs(browser) {
  /** @type {string[]} */
  const failures = [];
  let count = 0;
  for (const locale of LOCALES) {
    for (const dialog of DIALOGS) {
      const where = `${dialog.name} [${locale}]`;
      const context = await newContext(browser, locale, WIDTHS[0]);
      const page = await context.newPage();
      const errors = collectErrors(page);
      await answerServerActions(page);
      try {
        await page.goto(`${BASE}/design-preview/${dialog.page}?state=active&locale=${locale}`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
        if (dialog.before) await locate(page, dialog.before(locale)).click();
        const trigger = locate(page, dialog.trigger(locale));
        await trigger.click();
        const focusedInside = await within(page, () => Boolean(document.activeElement?.closest('[role="dialog"]')));
        if (!focusedInside) failures.push(`${where}: focus is not inside the dialog after it opened — it is on ${await focusNow(page)}`);
        await settle(page);
        for (const finding of [...(await axeFindings(page)), ...(await strandedGlass(page))]) failures.push(`${where}, open: ${finding}`);
        const owner = dialog.returnsTo ? locate(page, dialog.returnsTo(locale)) : trigger;
        const handle = await owner.elementHandle();
        await page.keyboard.press('Escape');
        const closed = await within(page, () => !document.querySelector('[role="dialog"]'));
        if (!closed) failures.push(`${where}: Escape did not close it`);
        const returned = handle ? await within(page, (el) => document.activeElement === el, handle) : false;
        if (closed && !returned) failures.push(`${where}: focus did not come back to what opened it — it is on ${await focusNow(page)}`);
        for (const error of errors) failures.push(`${where}: ${error}`);
      } catch (error) {
        failures.push(`${where}: ${String(error).split('\n')[0]}`);
      } finally {
        count += 1;
        await context.close();
      }
    }
  }
  return { name: 'dialogs', count, failures };
}

/** Each menu button by keyboard, in both languages. @param {import('playwright-core').Browser} browser */
async function checkMenus(browser) {
  /** @type {string[]} */
  const failures = [];
  let count = 0;
  for (const locale of LOCALES) {
    for (const menu of MENUS) {
      const where = `${menu.name} [${locale}]`;
      const context = await newContext(browser, locale, WIDTHS[0]);
      const page = await context.newPage();
      const errors = collectErrors(page);
      try {
        await page.goto(`${BASE}/design-preview/overview?state=active&locale=${locale}`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
        const trigger = menu.find(page, locale);
        await trigger.focus();
        await page.keyboard.press('Enter');
        const onFirst = await within(page, (items) => document.activeElement === document.querySelector('[role="menu"]')?.querySelector(items), MENU_ITEM);
        if (!onFirst) failures.push(`${where}: Enter did not put focus on the first item — it is on ${await focusNow(page)}`);
        await settle(page);
        for (const finding of [...(await axeFindings(page, OPEN_MENU_SKIPS)), ...(await strandedGlass(page))]) failures.push(`${where}, open: ${finding}`);
        await page.keyboard.press('ArrowUp');
        const onLast = await within(page, (items) => {
          const all = document.querySelector('[role="menu"]')?.querySelectorAll(items) ?? [];
          return all.length > 0 && document.activeElement === all[all.length - 1];
        }, MENU_ITEM);
        if (!onLast) failures.push(`${where}: ArrowUp from the first item did not wrap to the last`);
        await page.keyboard.press('Escape');
        const handle = await trigger.elementHandle();
        const back = handle ? await within(page, (el) => !document.querySelector('[role="menu"]') && document.activeElement === el, handle) : false;
        if (!back) failures.push(`${where}: Escape did not close it with focus on its button — focus is on ${await focusNow(page)}`);
        for (const error of errors) failures.push(`${where}: ${error}`);
      } catch (error) {
        failures.push(`${where}: ${String(error).split('\n')[0]}`);
      } finally {
        count += 1;
        await context.close();
      }
    }
  }
  return { name: 'menus', count, failures };
}

/** @param {import('playwright-core').Browser} browser */
async function checkSheets(browser) {
  /** @type {string[]} */
  const failures = [];
  let count = 0;
  for (const locale of LOCALES) {
    for (const sheet of SHEETS) {
      const where = `${sheet.name} [${locale}]`;
      const context = await newContext(browser, locale, SHEET_WIDTH);
      const page = await context.newPage();
      const errors = collectErrors(page);
      try {
        await page.goto(`${BASE}${sheet.path(locale)}`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
        const trigger = page.locator(`button[aria-expanded][aria-label="${label(locale, 'a11y.menu')}"]`).filter({ visible: true }).first();
        const handle = await trigger.elementHandle();
        if (!handle) throw new Error('its button is not on the page');
        await trigger.focus();
        await page.keyboard.press('Enter');
        const inside = await within(page, (el) => {
          const id = el.getAttribute('aria-controls');
          const panel = id ? document.getElementById(id) : null;
          return Boolean(panel && panel !== document.activeElement && panel.contains(document.activeElement));
        }, handle);
        if (!inside) failures.push(`${where}: Enter opened it, but focus is on ${await focusNow(page)}, not inside it`);
        await settle(page);
        for (const finding of [...(await axeFindings(page)), ...(await strandedGlass(page))]) failures.push(`${where}, open: ${finding}`);
        await page.keyboard.press('Escape');
        const back = await within(page, (el) => el.getAttribute('aria-expanded') === 'false' && document.activeElement === el, handle);
        if (!back) failures.push(`${where}: Escape did not close it with focus on its button — focus is on ${await focusNow(page)}`);
        for (const error of errors) failures.push(`${where}: ${error}`);
      } catch (error) {
        failures.push(`${where}: ${String(error).split('\n')[0]}`);
      } finally {
        count += 1;
        await context.close();
      }
    }
  }
  return { name: 'sheets', count, failures };
}

// ── run ─────────────────────────────────────────────────────────────────────

const GROUPS = { pages: checkPages, dialogs: checkDialogs, menus: checkMenus, sheets: checkSheets };

async function main() {
  const chosen = ONLY ? Object.entries(GROUPS).filter(([name]) => name === ONLY) : Object.entries(GROUPS);
  if (chosen.length === 0) throw new Error(`UI_CHECK_ONLY must be one of ${Object.keys(GROUPS).join(', ')}`);
  const browser = await launch();
  let failed = 0;
  try {
    for (const [, run] of chosen) {
      const started = Date.now();
      const { name, count, failures } = await run(browser);
      const seconds = ((Date.now() - started) / 1000).toFixed(0);
      console.log(`${failures.length === 0 ? '✔' : '✘'} ${name}: ${count} checked in ${seconds}s, ${failures.length} finding(s)`);
      for (const failure of failures) console.log(`    ${failure}`);
      failed += failures.length;
    }
  } finally {
    await browser.close();
  }
  if (failed > 0) process.exitCode = 1;
}

await main();
