#!/usr/bin/env node
/**
 * check-bloom — two gates that exist because the same defect shipped four times.
 *
 * ## Gate 1 · no warm bloom
 *
 * "The orange glow" survived three rounds of fixing because there was no orange
 * to grep for. `shadow-pop` was neutral in the config, and the emitted CSS
 * painted it persimmon anyway. Source review cannot catch that class of bug —
 * only the BUILT stylesheet can — so this reads the build.
 *
 * It fails on any `box-shadow`/`filter` carrying a warm colour with a spread
 * large enough to read as a halo. A crisp coloured RING (blur 0) is allowed: a
 * focus ring and a selected state are legitimate and are not blooms.
 *
 * ## Gate 2 · no name in two scales
 *
 * The root cause was `pop` living in BOTH `colors` and `boxShadow`. Tailwind
 * generates a utility from each, they collide on one class name, and the plugin
 * that runs later silently wins. It has bitten this project on `card`, `tile`,
 * `ink` and `pop`. This checks the config's own key sets against each other so
 * the next one is caught at build time rather than in a screenshot.
 *
 * Run: node scripts/check-bloom.mjs   (expects `.next` to exist — build first)
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CSS_DIR = join(ROOT, 'app', '.next', 'static', 'css')

/** Warm = clearly more red than blue, and bright enough to be seen. */
function warmHits(text) {
  const out = []
  let m
  const rgba = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/g
  while ((m = rgba.exec(text))) {
    const [r, g, b] = [+m[1], +m[2], +m[3]]
    if (r - b >= 30 && r > 110) out.push(`rgb(${r},${g},${b})`)
  }
  const hex = /#([0-9a-f]{6})\b/gi
  while ((m = hex.exec(text))) {
    const n = Number.parseInt(m[1], 16)
    const r = (n >> 16) & 255
    const g = (n >> 8) & 255
    const b = n & 255
    if (r - b >= 30 && r > 110) out.push(`#${m[1]}`)
  }
  return [...new Set(out)]
}

/** A halo needs spread: any length past the offsets that is >= 4px. */
function hasSpread(decl) {
  return [...decl.matchAll(/(\d+(?:\.\d+)?)px/g)].some((x) => Number(x[1]) >= 4)
}

function rules(css) {
  const out = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m
  while ((m = re.exec(css))) out.push({ sel: m[1].trim(), body: m[2] })
  return out
}

const failures = []

// ── Gate 1 ──────────────────────────────────────────────────────────────────
if (!existsSync(CSS_DIR)) {
  console.error('✖ no built stylesheet — run `npm --prefix app run build` first')
  process.exit(2)
}

let scanned = 0
for (const file of readdirSync(CSS_DIR).filter((f) => f.endsWith('.css'))) {
  const css = readFileSync(join(CSS_DIR, file), 'utf8')
  for (const { sel, body } of rules(css)) {
    for (const decl of body.split(';')) {
      if (!/^\s*(box-shadow|filter|text-shadow)\s*:/.test(decl)) continue
      scanned += 1
      const hits = warmHits(decl)
      if (hits.length && hasSpread(decl)) {
        failures.push(`  warm bloom · ${sel.slice(0, 80)}\n      ${decl.trim().slice(0, 150)}\n      ${hits.join(' ')}`)
      }
    }
  }
}

// ── Gate 2 ──────────────────────────────────────────────────────────────────
/* Read the config as TEXT rather than importing it: this script runs in plain
   node with no TS loader, and a regex over the key blocks is enough to answer
   "does this name appear in two scales". */
const config = readFileSync(join(ROOT, 'app', 'tailwind.config.ts'), 'utf8')

/** Strip `//` and block comments so a commented-out key cannot raise an alarm. */
function decomment(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[^\n'"`]*?\/\/.*$/gm, '')
}

/**
 * Every utility suffix a scale block generates, FLATTENED.
 *
 * Nesting matters and a flat regex gets it wrong: `colors.brand.lift` generates
 * `brand-lift`, not `lift`, so treating every indented key as a top-level name
 * reports collisions that cannot happen (this exact false positive fired on
 * `lift` the first time this gate ran). A `DEFAULT` child contributes its
 * parent's name, which is how Tailwind resolves it.
 */
function suffixesOf(blockName) {
  const src = decomment(config)
  const start = src.indexOf(`${blockName}: {`)
  if (start < 0) return new Set()

  const from = src.indexOf('{', start)
  const out = new Set()
  const path = []
  let depth = 0
  let pendingKey = null
  let token = ''

  for (let i = from; i < src.length; i += 1) {
    const ch = src[i]
    if (ch === '{') {
      depth += 1
      if (depth > 1 && pendingKey) path.push(pendingKey)
      pendingKey = null
      token = ''
      continue
    }
    if (ch === '}') {
      depth -= 1
      if (depth === 0) break
      if (path.length) path.pop()
      token = ''
      continue
    }
    if (ch === ':') {
      const key = token.trim().replace(/^['"]|['"]$/g, '')
      token = ''
      if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(key)) continue
      pendingKey = key
      const full = key === 'DEFAULT' ? path.join('-') : [...path, key].join('-')
      if (full) out.add(full)
      continue
    }
    if (ch === ',' || ch === '\n') token = ''
    else token += ch
  }
  return out
}

const colors = suffixesOf('colors')
const collisions = [
  ['fontSize', 'text-'],
  ['boxShadow', 'shadow-'],
]
for (const [scale, prefix] of collisions) {
  for (const key of suffixesOf(scale)) {
    if (colors.has(key)) {
      failures.push(
        `  name in two scales · "${key}" is in BOTH colors and ${scale}\n` +
          `      → .${prefix}${key} is generated twice; the later plugin wins silently.\n` +
          `      → remove it from one of them (see the ⛔ note on \`pop\` in tailwind.config.ts).`,
      )
    }
  }
}

// ── report ──────────────────────────────────────────────────────────────────
if (failures.length) {
  console.error(`\n✖ ${failures.length} problem(s):\n`)
  console.error(failures.join('\n\n'))
  console.error('')
  process.exit(1)
}

/* The counts are printed on purpose. A gate that silently parses nothing passes
   just as loudly as one that parses everything, and this one reads a TypeScript
   file with a hand-written walker — so it says how much it actually saw. */
console.log(`✔ no warm bloom (${scanned} shadow/filter declarations scanned)`)
console.log(
  `✔ no shared name across scales ` +
    `(${colors.size} colours × ${suffixesOf('fontSize').size} sizes × ${suffixesOf('boxShadow').size} shadows)`,
)
