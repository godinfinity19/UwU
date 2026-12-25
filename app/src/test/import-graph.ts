import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'

/** The source tree as a graph of its imports, for the tests that hold what may reach what. */

export const SRC = fileURLToPath(new URL('..', import.meta.url))

/** `typeOnly`: written `import type` or `export type`, so it brings nothing at run time. */
export type Import = { name: string; source: string | null; typeOnly: boolean }

/** A module's directive, what it imports as it loads, and what it names only later (`import()`, `typeof import()`). */
export type Module = { directive: string | null; imports: Import[]; later: Import[] }

const filesUnder = (folder: string): string[] =>
  readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    return statSync(path).isDirectory() ? filesUnder(path) : [path]
  })

/** Every module the app is built from: a test is not one. */
export const sourceFiles = (): string[] => filesUnder(SRC).filter((path) => /\.tsx?$/.test(path) && !/\.test\./.test(path))

/** A file's name from the top of `src`, the same on every system. */
export const nameOf = (path: string): string => relative(SRC, path).split('\\').join('/')

function sourceOf(from: string, specifier: string): string | null {
  const base = specifier.startsWith('@/') ? join(SRC, specifier.slice(2)) : specifier.startsWith('.') ? join(dirname(from), specifier) : null
  if (!base) return null
  const tried = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]
  return tried.find((path) => existsSync(path) && statSync(path).isFile()) ?? null
}

/** The specifier of an `import()` or a `typeof import()`, or null for any other node. */
function laterSpecifier(node: ts.Node): ts.Node | null {
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) return node.arguments[0] ?? null
  return ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) ? node.argument.literal : null
}

function laterImports(path: string, file: ts.SourceFile): Import[] {
  const found: Import[] = []
  const walk = (node: ts.Node): void => {
    const specifier = laterSpecifier(node)
    if (specifier && ts.isStringLiteral(specifier))
      found.push({ name: specifier.text, source: sourceOf(path, specifier.text), typeOnly: ts.isImportTypeNode(node) })
    ts.forEachChild(node, walk)
  }
  walk(file)
  return found
}

export function read(path: string): Module {
  const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, false)
  const first = file.statements[0]
  const directive = first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) ? first.expression.text : null
  const imports = file.statements.flatMap((statement): Import[] => {
    if (!(ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement))) return []
    const typeOnly = ts.isImportDeclaration(statement) ? statement.importClause?.isTypeOnly === true : statement.isTypeOnly
    const specifier = statement.moduleSpecifier
    return specifier && ts.isStringLiteral(specifier) ? [{ name: specifier.text, source: sourceOf(path, specifier.text), typeOnly }] : []
  })
  return { directive, imports, later: laterImports(path, file) }
}

/** Each way a module reaches itself, told once: the modules in order, from the one the walk met first. */
export function cyclesIn(graph: ReadonlyMap<string, readonly string[]>): string[][] {
  const done = new Set<string>()
  const trail: string[] = []
  const found: string[][] = []
  const visit = (node: string): void => {
    if (done.has(node)) return
    const at = trail.indexOf(node)
    if (at >= 0) {
      found.push([...trail.slice(at), node])
      return
    }
    trail.push(node)
    for (const next of graph.get(node) ?? []) visit(next)
    trail.pop()
    done.add(node)
  }
  for (const node of graph.keys()) visit(node)
  return found
}
