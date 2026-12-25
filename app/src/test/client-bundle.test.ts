import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { nameOf, read, sourceFiles, SRC, type Module } from './import-graph'

/**
 * The browser's bundle never holds where the database is, nor a schema library. `lib/env.ts` mixes the readers of public and server names,
 * so no module a client component can reach (by its imports, a server action's file being where the reach ends) may be
 * it, or name one of the database's settings.
 */

const SERVER_ONLY_NAMES = /OWN_DATABASE|DATABASE_PHASE|SUPABASE_SERVICE_ROLE_KEY/

/** Packages a browser must not carry: a schema library's weight comes with the first value that reaches it (SEC-45's note). */
const SERVER_ONLY_PACKAGES = new Set(['zod'])

/** What a module brings at run time: a type import brings nothing. */
const brought = (module: Module): Module['imports'] => module.imports.filter((each) => !each.typeOnly)

function reachedByClients(): Set<string> {
  const reached = new Set<string>()
  const queue = sourceFiles().filter((path) => read(path).directive === 'use client')
  for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
    if (reached.has(path)) continue
    const found = read(path)
    if (found.directive === 'use server') continue
    reached.add(path)
    queue.push(...brought(found).flatMap(({ source }) => (source === null ? [] : [source])))
  }
  return reached
}

describe('what a client component can reach', () => {
  it('holds no schema library', () => {
    const found = [...reachedByClients()]
      .filter((path) => brought(read(path)).some(({ name, source }) => source === null && SERVER_ONLY_PACKAGES.has(name.split('/')[0] ?? '')))
      .map(nameOf)
    expect(found).toEqual([])
  })

  it('holds neither the environment reader nor a database setting', () => {
    const reached = [...reachedByClients()].map(nameOf)
    expect(reached.length).toBeGreaterThan(200)
    const found = reached.filter((path) => path === 'lib/env.ts' || SERVER_ONLY_NAMES.test(readFileSync(join(SRC, path), 'utf8')))
    expect(found).toEqual([])
  })
})
