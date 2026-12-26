import { readFileSync } from 'node:fs'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

import { nameOf, read, sourceFiles } from '@/test/import-graph'

/**
 * No layout puts its page straight inside an element: it goes through `PageOutlet`, which says why (ISSUES W-309). An
 * `error.tsx` beside a layout is enough to make its page late, and one was added to the sign-in pages with every test
 * green; a Deploy found it by chance, on one page of 424. So the rule is for every layout, whatever stands beside it.
 */

const OUTLET = 'PageOutlet'

/** The function a file calls by this name, or the one it hands out by default. */
function componentIn(file: ts.SourceFile, name: string | null): ts.Node {
  const found = file.statements.find((one) => {
    if (!ts.isFunctionDeclaration(one)) return false
    return name === null ? one.modifiers?.some((word) => word.kind === ts.SyntaxKind.DefaultKeyword) : one.name?.text === name
  })
  if (!found) throw new Error(`${file.fileName} has no function ${name ?? 'of its own by default'}: teach this test how it is written`)
  return found
}

/** What each `children` a component draws stands in, by its tag; a fragment with no key is nothing to stand in. */
function holdersOf(component: ts.Node): string[] {
  const found: string[] = []
  const walk = (node: ts.Node, holder: string | null): void => {
    if (ts.isIdentifier(node) && node.text === 'children' && holder !== null) found.push(holder)
    const inside = ts.isJsxElement(node) ? node.openingElement.tagName.getText() : holder
    ts.forEachChild(node, (child) => walk(child, inside))
  }
  walk(component, null)
  return found
}

/** Where a component comes from: another file of ours, this one, or a package (null). */
function homeOf(tag: string, path: string, file: ts.SourceFile): string | null {
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !statement.importClause?.getText().match(new RegExp(`\\b${tag}\\b`))) continue
    const from = (statement.moduleSpecifier as ts.StringLiteral).text
    return read(path).imports.find((one) => one.name === from)?.source ?? null
  }
  return path
}

/** Every place under this component where the page stands in an element with nothing between. */
function bareIn(path: string, name: string | null): string[] {
  const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  return holdersOf(componentIn(file, name)).flatMap((tag) => {
    if (tag === OUTLET || tag.endsWith('.Provider')) return []
    if (/^[a-z]/.test(tag)) return [`${nameOf(path)} <${tag}>`]
    const home = homeOf(tag, path, file)
    return home === null ? [`${nameOf(path)} <${tag}>, a package's`] : bareIn(home, tag)
  })
}

describe('where a layout puts its page', () => {
  const layouts = sourceFiles().filter((path) => /(^|\/)layout\.tsx$/.test(nameOf(path)))

  it('reads the layouts there are', () => {
    expect(layouts.map(nameOf)).toEqual(expect.arrayContaining(['app/layout.tsx', 'app/(auth)/layout.tsx', 'app/(dashboard)/layout.tsx', 'app/(site)/layout.tsx']))
  })

  it('is an outlet or a provider, never an element', () => {
    expect(layouts.flatMap((path) => bareIn(path, null))).toEqual([])
  })
})
