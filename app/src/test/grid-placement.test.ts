import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * A grid item keeps its start at every width it spans (ISSUES `CL-121`).
 *
 * Tailwind 3 writes `col-span-N` as `grid-column: span N / span N` and `row-span-N` as the same on `grid-row`: a
 * shorthand, so it resets the start a narrower width gave the item. `lg:col-start-2 min-[1400px]:col-span-2` puts
 * the item in column 2 below 1400 px and wherever the grid has room above it; that is how Long to Shorts' picture
 * fell under its five steps on a wide window (2026-11-17). The rule: a span at a width wider than the item's start
 * comes with a start of its own at that same width (`col-start-auto` when auto-placement is meant). Only the same
 * width restores it: Tailwind writes a screen's starts after its spans, and a start at a wider screen leaves the
 * widths in between reset.
 *
 * Read with TypeScript from every `className` in the app, so a comment never counts. A class kept in a constant is
 * not seen; a placement belongs in the element's own `className`.
 */

const SRC = fileURLToPath(new URL('..', import.meta.url))

/** Tailwind's default screens (`tailwind.config.ts` keeps them) and the arbitrary `min-[Npx]` ones, by their width. */
const SCREENS: Readonly<Record<string, number>> = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 }

type Axis = 'col' | 'row'
type Placement = { readonly width: number; readonly variant: string; readonly kind: 'start' | 'span'; readonly axis: Axis }
type Conflict = { readonly axis: Axis; readonly start: string; readonly span: string }

/** The width a class's variant applies from, or null for a variant that is not one responsive screen. */
function widthOf(variant: string): number | null {
  if (variant === '') return 0
  const arbitrary = /^min-\[(\d+)px\]$/.exec(variant)
  if (arbitrary) return Number(arbitrary[1])
  return SCREENS[variant] ?? null
}

/** A class as a placement: `lg:col-start-2` is a start at 1024, `col-span-full` a span at 0, `hover:col-span-2` nothing. */
function placementOf(name: string): Placement | null {
  const cut = name.lastIndexOf(':')
  const variant = cut === -1 ? '' : name.slice(0, cut)
  const utility = cut === -1 ? name : name.slice(cut + 1)
  const width = widthOf(variant)
  if (width === null) return null
  const match = /^(col|row)-(start-\S+|span-\S+|auto|\[.+\])$/.exec(utility)
  if (!match) return null
  const axis = match[1] as Axis
  const rest = match[2] ?? ''
  // `col-[2/4]` names both lines, so it is a start; `col-auto` and `col-span-*` are the shorthand that resets it
  const kind = rest.startsWith('start-') || rest.startsWith('[') ? 'start' : 'span'
  return { width, variant: variant || 'base', kind, axis }
}

/** Every span that resets a start a narrower width set, with no start of its own at its own width. */
function placementConflicts(classes: string): readonly Conflict[] {
  const placements = classes
    .split(/\s+/)
    .filter(Boolean)
    .map(placementOf)
    .filter((placement): placement is Placement => placement !== null)
  const conflicts: Conflict[] = []
  for (const span of placements.filter((placement) => placement.kind === 'span')) {
    const starts = placements.filter((placement) => placement.kind === 'start' && placement.axis === span.axis)
    const narrower = starts.find((start) => start.width < span.width)
    const kept = starts.some((start) => start.width === span.width)
    if (narrower && !kept) conflicts.push({ axis: span.axis, start: narrower.variant, span: span.variant })
  }
  return conflicts
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) sourceFiles(path, out)
    else if (name.endsWith('.tsx') && !name.includes('.test.')) out.push(path)
  }
  return out
}

/** The words of every string inside one `className` attribute, together: `cn('a', cond && 'b')` is one element's classes. */
function classNameStrings(node: ts.Node): string {
  const words: string[] = []
  const visit = (child: ts.Node): void => {
    if (ts.isStringLiteral(child) || ts.isNoSubstitutionTemplateLiteral(child)) words.push(child.text)
    else if (ts.isTemplateHead(child) || ts.isTemplateMiddle(child) || ts.isTemplateTail(child)) words.push(child.text)
    ts.forEachChild(child, visit)
  }
  visit(node)
  return words.join(' ')
}

type Found = { readonly where: string; readonly conflict: Conflict }

function conflictsIn(file: string): readonly Found[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: Found[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isJsxAttribute(node) && node.name.getText(source) === 'className' && node.initializer) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
      const where = `${relative(SRC, file).split(sep).join('/')}:${line}`
      for (const conflict of placementConflicts(classNameStrings(node.initializer))) found.push({ where, conflict })
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

describe('grid placement', () => {
  it('catches a span that resets a narrower start, and lets a kept start through', () => {
    expect(placementConflicts('lg:col-start-2 lg:row-start-2 min-[1400px]:col-span-2')).toEqual([
      { axis: 'col', start: 'lg', span: 'min-[1400px]' },
    ])
    expect(placementConflicts('lg:row-start-1 lg:row-span-3 min-[1400px]:row-span-2')).toEqual([
      { axis: 'row', start: 'lg', span: 'min-[1400px]' },
    ])
    expect(placementConflicts('col-start-1 xl:col-auto')).toEqual([{ axis: 'col', start: 'base', span: 'xl' }])
    // a start at a wider screen leaves the widths between reset
    expect(placementConflicts('lg:col-start-1 xl:col-span-2 2xl:col-start-1')).toEqual([{ axis: 'col', start: 'lg', span: 'xl' }])
    // a start at the span's own width keeps it; a span with no narrower start resets nothing
    expect(placementConflicts('lg:col-start-2 min-[1400px]:col-span-2 min-[1400px]:col-start-2')).toEqual([])
    expect(placementConflicts('lg:row-span-3 lg:row-start-1')).toEqual([])
    expect(placementConflicts('lg:col-span-2 xl:col-start-2')).toEqual([])
    expect(placementConflicts('lg:col-start-2 min-[1400px]:col-[2/4]')).toEqual([])
    // a variant that is not one screen is not a width
    expect(placementConflicts('lg:col-start-2 group-hover:col-span-2')).toEqual([])
  })

  // it parses every .tsx file of the tree, so its time grows with it: on a loaded machine it passes vitest's 5 s
  it('holds for every className in the app', { timeout: 20_000 }, () => {
    const found = sourceFiles(SRC).flatMap(conflictsIn)
    expect(found.map(({ where, conflict }) => `${where}: ${conflict.start}:${conflict.axis}-start-*, then ${conflict.span}:${conflict.axis}-span-* with no start at ${conflict.span}`)).toEqual([])
  })
})
