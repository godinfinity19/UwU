import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

import { nameOf, read, sourceFiles, SRC } from '@/test/import-graph'

/**
 * The site is built without asking anybody for its font (ADR-246). `next/font/google` asks Google for it at every
 * build, and about one answer in thirty names its files in a way Next cannot read: the build stops (`W-372`).
 */
const FONTS = join(SRC, 'app', 'fonts')

/** What the module's two calls give under a name, in the order they are written. */
function given(name: string): string[] {
  const file = join(FONTS, 'rubik.ts')
  const found: string[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === name && ts.isStringLiteral(node.initializer)) {
      found.push(node.initializer.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest))
  return found
}

describe('the face of the product', () => {
  it('is asked of nobody while the site is built', () => {
    const asking = sourceFiles().filter((path) => read(path).imports.some(({ name }) => name === 'next/font/google'))
    expect(asking.map(nameOf)).toEqual([])
  })

  it('stands in the tree for both scripts, with its licence beside it', () => {
    const files = given('src')
    expect(files).toEqual(['./rubik-arabic.woff2', './rubik-latin.woff2'])
    for (const file of files) expect(readFileSync(join(FONTS, file)).toString('latin1', 0, 4), file).toBe('wOF2')
    expect(readFileSync(join(FONTS, 'OFL.txt'), 'utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1')
  })

  it('has every weight of the type ladder in each file', () => {
    expect(given('weight')).toEqual(['300 900', '300 900'])
  })

  it('is one family to the pages, with a stand-in after both files', () => {
    const css = readFileSync(join(SRC, 'app', 'globals.css'), 'utf8')
    expect(given('variable')).toEqual(['--font-rubik-arabic', '--font-rubik-latin'])
    expect(css).toContain("--font-ar: var(--font-rubik-arabic), var(--font-rubik-latin), 'Rubik Stand-in';")
    expect(css).toContain("font-family: 'Rubik Stand-in';\n  src: local('Arial');")
  })
})
