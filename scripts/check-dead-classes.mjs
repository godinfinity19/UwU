#!/usr/bin/env node
/**
 * ══════════════════════════════════════════════════════════════════════════════
 *  Dead-class detector  →  copy to  scripts/check-dead-classes.mjs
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
 * The legacy project has ZERO tests. This script is the only automated gate that
 * can catch the migration's primary failure mode. Run it at every phase gate.
 *
 * ── usage ───────────────────────────────────────────────────────────────────
 *     node scripts/check-dead-classes.mjs              # builds, then checks
 *     node scripts/check-dead-classes.mjs --no-build   # reuse the last build
 *
 * Exit 0 = no dead classes. Exit 1 = dead classes, listed with their files.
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
import { join, extname } from 'node:path';
import { execSync } from 'node:child_process';

/* Adjust these two only if the repo layout moves. Defaults match the legacy
   monorepo: the Next project at <repo>/app, sources under <repo>/app/src. */
const SRC = process.env.DC_SRC ?? 'app/src';
const CSS_DIR = process.env.DC_CSS ?? 'app/.next/static/css';
const BUILD_CMD = process.env.DC_BUILD ?? 'npm --prefix app run build';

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

if (!process.argv.includes('--no-build')) {
  console.log(`building — ${BUILD_CMD}`);
  execSync(BUILD_CMD, { stdio: 'inherit' });
}

const cssFiles = walk(CSS_DIR).filter((f) => f.endsWith('.css'));
if (cssFiles.length === 0) {
  console.error(`✖ no stylesheet found under ${CSS_DIR} — did the build run?`);
  process.exit(1);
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
for (const file of walk(SRC).filter((f) => ['.ts', '.tsx'].includes(extname(f)) && !isTestFile(f))) {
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
