import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * The browser's bundle never holds where the database is, nor a schema library. `lib/env.ts` mixes the readers of public and server names,
 * so no module a client component can reach (by its imports, a server action's file being where the reach ends) may be
 * it, or name one of the database's settings.
 */

const SRC = fileURLToPath(new URL('..', import.meta.url))
const SERVER_ONLY_NAMES = /OWN_DATABASE|DATABASE_PHASE|SUPABASE_SERVICE_ROLE_KEY/

const filesUnder = (folder: string): string[] =>
  readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    return statSync(path).isDirectory() ? filesUnder(path) : [path]
  })

function sourceOf(from: string, specifier: string): string | null {
  const base = specifier.startsWith('@/') ? join(SRC, specifier.slice(2)) : specifier.startsWith('.') ? join(dirname(from), specifier) : null
  if (!base) return null
  const tried = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]
  return tried.find((path) => existsSync(path) && statSync(path).isFile()) ?? null
}

/** Packages a browser must not carry: a schema library's weight comes with the first value that reaches it (SEC-45's note). */
const SERVER_ONLY_PACKAGES = new Set(['zod'])

/** A module's directive, the modules it brings at run time and the packages it names: a type import brings none. */
function read(path: string): { directive: string | null; imports: string[]; packages: string[] } {
  const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, false)
  const first = file.statements[0]
  const directive = first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) ? first.expression.text : null
  const imports = file.statements.flatMap((statement) => {
    const typed = ts.isImportDeclaration(statement) ? statement.importClause?.isTypeOnly : ts.isExportDeclaration(statement) && statement.isTypeOnly
    if (typed || !(ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement))) return []
    const specifier = statement.moduleSpecifier
    return specifier && ts.isStringLiteral(specifier) ? [{ name: specifier.text, source: sourceOf(path, specifier.text) }] : []
  })
  return {
    directive,
    imports: imports.flatMap(({ source }) => (source === null ? [] : [source])),
    packages: imports.flatMap(({ name, source }) => (source === null ? [name] : [])),
  }
}

function reachedByClients(): Set<string> {
  const sources = filesUnder(SRC).filter((path) => /\.tsx?$/.test(path) && !/\.test\./.test(path))
  const reached = new Set<string>()
  const queue = sources.filter((path) => read(path).directive === 'use client')
  for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
    if (reached.has(path)) continue
    const { directive, imports } = read(path)
    if (directive === 'use server') continue
    reached.add(path)
    queue.push(...imports)
  }
  return reached
}

describe('what a client component can reach', () => {
  it('holds no schema library', () => {
    const found = [...reachedByClients()]
      .filter((path) => read(path).packages.some((name) => SERVER_ONLY_PACKAGES.has(name.split('/')[0] ?? '')))
      .map((path) => relative(SRC, path).split('\\').join('/'))
    expect(found).toEqual([])
  })

  it('holds neither the environment reader nor a database setting', () => {
    const reached = [...reachedByClients()].map((path) => relative(SRC, path).split('\\').join('/'))
    expect(reached.length).toBeGreaterThan(200)
    const found = reached.filter((path) => path === 'lib/env.ts' || SERVER_ONLY_NAMES.test(readFileSync(join(SRC, path), 'utf8')))
    expect(found).toEqual([])
  })
})
