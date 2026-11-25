#!/usr/bin/env node
/**
 * ══════════════════════════════════════════════════════════════════════════════
 *  Dead-class detector
 * ══════════════════════════════════════════════════════════════════════════════
 *
 * Fails if any Tailwind class used in the source emits no CSS.
 *
 * ── why this exists ─────────────────────────────────────────────────────────
 * The incoming `tailwind.config.ts` REPLACES `spacing`, `fontSize`, `colors`,
 * `borderRadius` and `letterSpacing`. A class referencing a step outside those
 * scales emits **zero CSS** — and that failure is silent in every direction:
 *
 *     tsc --noEmit    → clean
 *     next lint       → clean
 *     next build      → succeeds
 *     the element     → renders unstyled
 *
 * Nothing else sees it: this script is the only automated gate that does. Run it
 * after every UI change, on a build of that change.
 *
 * ── usage ───────────────────────────────────────────────────────────────────
 *     npm --prefix app run build             # or cf:build, or the UI gate's build
 *     node scripts/check-dead-classes.mjs    # from the repo root, no arguments
 *
 * It reads the last build and never makes one (ISSUES W-110, ADR-137). It used to
 * run `next build` unless told `--no-build`, into the `app/.next` that `next start`
 * serves for the owner's preview and the UI gate; four times a session ran it bare
 * and the build changed under a running server (ME-93, ME-101, ME-137, ME-184),
 * while CI and Deploy always passed `--no-build`. A build it is handed can be
 * stale, so it refuses one older than anything the stylesheet is made from.
 *
 * Exit 0 = no dead classes. Exit 1 = dead classes, listed with their files.
 * Exit 2 = nothing was checked: an argument, no sources, no finished build, or a
 *          build older than its sources, settings or lockfile. It says which.
 *
 * ── what it CANNOT catch ────────────────────────────────────────────────────
 * State these limits out loud rather than trusting the green tick:
 *
 *  1. A class assembled at runtime from a variable. The survey found
 *     `STAT_TILE_TONES[tone]` in `ideas/page.tsx` and `tools/page.tsx` — a
 *     tone→class map keyed by a variable. The map's *values* are literals so they
 *     are scanned, but a computed value would be invisible.
 *  2. A class that is WRONG but still emits CSS. `text-ink` is the case: the old
 *     `--ink` means hairline, the new `ink` means text, and both scales define it,
 *     so it renders a near-black hairline instead of nothing. Phase 3b of the
 *     install brief exists because this script cannot replace it.
 *  3. Classes inside `globals.css`'s own `@layer components` block. Those are not
 *     utilities; they are checked by looking at the page.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';

/* Adjust these two only if the repo layout moves, or to check a build made in a copy
   (ISSUES §3). Defaults: the Next project at <repo>/app, sources under <repo>/app/src. */
const SRC = process.env.DC_SRC ?? 'app/src';
const CSS_DIR = process.env.DC_CSS ?? 'app/.next/static/css';
const PROJECT = dirname(SRC);
/* Next writes the stylesheets to `<distDir>/static/css` and `BUILD_ID` to `<distDir>` last of all;
   `next build` and `next dev` both empty `<distDir>` first, so a folder without a BUILD_ID holds a
   dev server's output or a build that stopped. */
const BUILD_DIR = join(CSS_DIR, '..', '..');
/* What the stylesheet is made from besides the sources: Tailwind's settings, PostCSS's, and the
   lockfile that pins Tailwind's version. */
const SETTINGS = ['tailwind.config.ts', 'postcss.config.mjs', 'package-lock.json']
  .map((f) => join(PROJECT, f));

/** Nothing was checked: say why, and exit 2 so no one reads it as a pass or as a finding. */
const refuse = (...why) => {
  console.error(['', ...why, ''].join('\n'));
  process.exit(2);
};
const quote = (path) => (/\s/.test(path) ? `"${path}"` : path);
const BUILD_FIRST = ['', 'Build, then run this again:',
  `    npm --prefix ${quote(PROJECT)} run build`, '    node scripts/check-dead-classes.mjs'];

/* Only prefixes that read from a REPLACED scale can die. `flex`, `grid`,
   `items-center` and friends are core utilities and are never at risk, so
   including them would only add noise. */
const PREFIXES = new Set([
  'p','px','py','pt','pr','pb','pl','ps','pe',
  'm','mx','my','mt','mr','mb','ml','ms','me',
  'gap','space','w','h','size','min','max',
  'inset','top','right','bottom','left','start','end',
  'text','rounded','tracking','leading','bg','border','ring','divide','outline',
  'shadow','from','via','to','fill','stroke','decoration','placeholder','caret',
  'accent','indent','basis','translate','scale','opacity','z',
]);

const walk = (dir, out = []) => {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};

/**
 * Tailwind escapes selector characters, and one of them is genuinely awkward: a
 * comma becomes the CSS unicode escape `\2c ` **with a significant trailing
 * space**. That defeats both a plain `includes` of the raw class and a
 * whitespace-stripped comparison. Building the escaped selector the way Tailwind
 * does is the only comparison that holds.
 */
const escapeSelector = (cls) =>
  '.' +
  cls
    .replace(/([:./[\]()%!#,+*>~'"&$])/g, '\\$1')
    // a class may not begin with a digit, so Tailwind writes `2xl:` as a hex escape, `\32xl\:` once minified: the
    // space that ends an escape is kept only where the next character could be read as part of it
    .replace(/^(\d)(.)/, (_, digit, next) => `\\3${digit}${/[0-9a-f]/i.test(next) ? ' ' : ''}${next}`);

if (process.argv.length > 2) {
  const given = process.argv.slice(2).join(' ');
  refuse(`✖ check-dead-classes takes no arguments (given: ${given}) — nothing was checked.`,
    '  It never builds (ISSUES W-110): it reads the last build and refuses one older than',
    '  what it is made from, so `--no-build` has nothing left to turn off.', ...BUILD_FIRST);
}

/* Sources first: from the wrong folder every path below is missing too, and "no build" would send
   whoever ran it to build for nothing. */
const sources = walk(SRC);
if (sources.length === 0) {
  refuse(`✖ no source file under ${SRC} — nothing was checked.`,
    '  Run this from the repository root, or point DC_SRC at the sources of the build in DC_CSS.');
}
const missing = SETTINGS.filter((f) => !existsSync(f));
if (missing.length > 0) {
  refuse(`✖ ${missing.join(', ')} not found — nothing was checked.`,
    '  The stylesheet is made from it, so the build has to be newer than it.',
    '  If it moved, update SETTINGS above.');
}

if (!existsSync(join(BUILD_DIR, 'BUILD_ID'))) {
  refuse(`✖ no finished production build in ${BUILD_DIR} — nothing was checked.`,
    '  This check reads a build and never makes one (ISSUES W-110): a build made here would',
    '  change under any server running from that folder. `next dev` and a build that stopped',
    '  leave no BUILD_ID.', ...BUILD_FIRST);
}
const cssFiles = walk(CSS_DIR).filter((f) => f.endsWith('.css'));
if (cssFiles.length === 0) {
  refuse(`✖ no stylesheet under ${CSS_DIR} — nothing was checked.`, ...BUILD_FIRST);
}

const readTime = (file) => ({ file, at: statSync(file).mtimeMs });
/* The build is as old as the oldest stylesheet it wrote. Whatever changed after that, it never saw,
   and a class it never saw can pass: the false green this check exists to prevent. */
const built = cssFiles.map(readTime).reduce((a, b) => (b.at < a.at ? b : a));
const changed = [...sources, ...SETTINGS].map(readTime).reduce((a, b) => (b.at > a.at ? b : a));
if (changed.at > built.at) {
  refuse(`✖ the build in ${BUILD_DIR} is older than what it is made from — nothing was checked.`,
    '  A stale build can pass a class it never saw (ISSUES W-110).',
    `    built          ${new Date(built.at).toISOString()}  ${built.file}`,
    `    changed since  ${new Date(changed.at).toISOString()}  ${changed.file}`,
    ...BUILD_FIRST);
}

const css = cssFiles.map((f) => readFileSync(f, 'utf8')).join('');

/**
 * Comments are stripped before scanning. Both this codebase and the transplanted
 * design system document themselves by quoting class names in backtick spans
 * (`pt-*`, `-translate-1/2`, `z-index`, and any class a comment says was
 * RETIRED). Those spans are not markup, emit no CSS, and were reported as dead —
 * five of them on the first run after the components landed. A gate that cries
 * wolf gets ignored, which costs more than the gate is worth.
 *
 * `//` is only treated as a comment when it is not preceded by `:` — otherwise
 * every `https://…` in the file would swallow the rest of its line.
 */
const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

/* Test files never render: a fixture such as `encryptSecret('from-before')` is a
   string the scanner would otherwise read as the `from-*` gradient scale. */
const isTestFile = (f) => /\.test\.tsx?$/.test(f);

const found = new Map();
for (const file of sources.filter((f) => ['.ts', '.tsx'].includes(extname(f)) && !isTestFile(f))) {
  const src = stripComments(readFileSync(file, 'utf8'));
  /* every string literal, not just `className="…"` — this is what catches cn(),
     clsx(), template literals, ternaries and module-level class constants */
  for (const lit of src.matchAll(/['"`]([^'"`\n]{2,500})['"`]/g)) {
    for (const raw of lit[1].split(/\s+/)) {
      if (!raw || raw.length > 60) continue;
      if (/[{}$<>=;]/.test(raw)) continue;          // not a class
      if (/[[\]]/.test(raw)) continue;              // arbitrary values survive a replacement
      const bare = raw.replace(/^!/, '').replace(/^-/, '');
      const base = bare.includes(':') ? bare.slice(bare.lastIndexOf(':') + 1) : bare;
      if (!base.includes('-')) continue;            // single-word utilities are core
      const root = base.slice(0, base.indexOf('-'));
      if (!PREFIXES.has(root)) continue;
      if (!found.has(raw)) found.set(raw, []);
      const hits = found.get(raw);
      if (hits.length < 3) hits.push(file);
    }
  }
}

const dead = [...found].filter(([cls]) => !css.includes(escapeSelector(cls)));

console.log(`\nstylesheet   ${css.length.toLocaleString()} bytes across ${cssFiles.length} file(s)`);
console.log(`scanned      ${found.size} scale-bearing classes in ${SRC}`);

if (dead.length === 0) {
  console.log('\n✔ 0 dead classes');
  console.log('  (this does NOT cover runtime-built classes or wrong-but-live ones — see the header)');
  process.exit(0);
}

console.error(`\n✖ ${dead.length} DEAD CLASSES — each of these emits no CSS and renders unstyled:\n`);
for (const [cls, files] of dead.sort((a, b) => a[0].localeCompare(b[0]))) {
  console.error(`  ${cls.padEnd(30)} ${files.join(' · ')}`);
}
console.error('\nFix by adding the step to the LEGACY BRIDGE block in app/tailwind.config.ts,');
console.error('or by changing the call site to a canonical token. Do not ship past this.');
process.exit(1);
