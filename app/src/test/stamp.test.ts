import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * The stamp's corners (ADR-122): one corner per kind, wherever it is drawn.
 *
 * The owner found corners that differed between parts of one area: a 14 beside a 16 on two tiles of one size, an 18
 * on a bubble, a 28 on one sheet and a 20 on the next. A corner is a named step of the scale in
 * `tailwind.config.ts`, and each step has its kind (`globals.css`, "the stamp"): a band of a page 24, a window, a
 * card, a bar and a sheet 20, a block on one of them 12, a part that hugs a block's corner the block's radius less
 * the padding between them (8, 14), an icon's tile about a third of its side (12, 16, 20), a control and a badge a
 * capsule, an inline mark 6. So a corner typed as a number where it is used (`rounded-[18px]`), a step the scale
 * retired (`rounded-canvas`, `rounded-2xl`) and a bare `rounded` are how the drift comes back, and this fails on
 * each.
 *
 * Read with TypeScript from every string of every `.tsx` in the app, so a class kept in a constant is seen and a
 * comment never counts. Which step a part should wear is the stamp's to say and a reviewer's to check; that it is a
 * step at all is checked here.
 */

const SRC = fileURLToPath(new URL('..', import.meta.url))

/** The steps a corner may be. */
const STEPS: ReadonlySet<string> = new Set(['none', 'sm', 'md', 'in', 'lg', 'xl', 'card', 'shell', 'full'])
/** The sides and corners a radius can be given to alone, the longer names first. */
const SIDES = ['tl', 'tr', 'br', 'bl', 'ss', 'se', 'ee', 'es', 't', 'r', 'b', 'l', 's', 'e'] as const

/** A class without its variants: what follows the last colon that is not inside a bracket (`min-[1400px]:rounded-[18px]`). */
function utilityOf(name: string): string {
  let depth = 0
  let start = 0
  for (let i = 0; i < name.length; i += 1) {
    const char = name[i]
    if (char === '[') depth += 1
    else if (char === ']') depth -= 1
    else if (char === ':' && depth === 0) start = i + 1
  }
  return name.slice(start)
}

/** Why a class is not a corner of the stamp; null for one that is, and for a class that is no radius at all. */
function cornerProblem(name: string): string | null {
  const match = /^rounded(?:-(.+))?$/.exec(utilityOf(name))
  if (!match) return null
  const all = match[1]
  if (all === undefined) return 'a bare `rounded`: name the step'
  const side = SIDES.find((candidate) => all === candidate || all.startsWith(`${candidate}-`))
  // `rounded-sm` is a step, never the side `s`: a side is followed by a dash or stands alone
  const step = side === undefined ? all : all === side ? undefined : all.slice(side.length + 1)
  if (step === undefined) return 'a side with no step: name the step'
  if (step.startsWith('[')) return 'a corner typed as a number: use a step of the scale'
  return STEPS.has(step) ? null : `\`${step}\` is not a step of the stamp`
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) sourceFiles(path, out)
    else if (name.endsWith('.tsx') && !name.includes('.test.')) out.push(path)
  }
  return out
}

type Found = { readonly where: string; readonly name: string; readonly why: string }

function cornersIn(file: string): readonly Found[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: Found[] = []
  const visit = (node: ts.Node): void => {
    const text =
      ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)
        ? node.text
        : null
    if (text !== null) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
      const where = `${relative(SRC, file).split(sep).join('/')}:${line}`
      for (const name of text.split(/\s+/).filter(Boolean)) {
        const why = cornerProblem(name)
        if (why) found.push({ where, name, why })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

describe('the stamp: a corner is a step of the scale', () => {
  it('lets the steps through, on every side and under every variant', () => {
    for (const name of ['rounded-in', 'rounded-card', 'rounded-full', 'rounded-sm', 'rounded-shell', 'rounded-ss-md', 'rounded-t-lg', 'rounded-e-full', 'sm:rounded-card', 'focus:rounded-in', 'rounded-none']) {
      expect(cornerProblem(name), name).toBeNull()
    }
  })

  it('stops a number typed in place, a retired step, and a corner with no step', () => {
    for (const name of ['rounded-[18px]', 'rounded-[14px]', 'lg:rounded-[calc(1rem-2px)]', 'min-[1400px]:rounded-[18px]', 'rounded-canvas', 'rounded-2xl', 'rounded-3xl', 'rounded-pill', 'rounded', 'rounded-t', 'hover:rounded']) {
      expect(cornerProblem(name), name).not.toBeNull()
    }
  })

  it('leaves alone a class that is no radius', () => {
    for (const name of ['surrounded', 'border-ink-150', 'ring-2', 'data-[rounded=true]:p-2', 'rounded,']) {
      expect(cornerProblem(name), name).toBeNull()
    }
  })

  // it reads every file of the tree, so its time grows with it: under the whole suite it once took 7.3 s (W-198)
  it('holds for every class in the app', { timeout: 20_000 }, () => {
    const found = sourceFiles(SRC).flatMap(cornersIn)
    expect(found.map(({ where, name, why }) => `${where}: ${name} — ${why}`)).toEqual([])
  })
})
