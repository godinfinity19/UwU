import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

/**
 * What a page reads again and again, or waits on a platform, an engine or a model for, is never a server action (ADR-169).
 *
 * Next sends a page's server actions one at a time and none can be given up, so one that hangs holds every later one,
 * the publish included (ISSUES §3). These functions live in `'use server'` modules, where a client module that imports
 * one makes it an action without a word: each may be imported by its route alone.
 */

const SRC = fileURLToPath(new URL('..', import.meta.url))
const ROUTE_OF: Readonly<Record<string, string>> = {
  readClips: 'app/api/clips/[run]/route.ts',
  readPublishing: 'app/api/clips/[run]/publishing/route.ts',
  advancePublications: 'app/api/clips/[run]/publishing/route.ts',
  readWindowFacts: 'app/api/publishing-accounts/facts/route.ts',
  checkClipsReady: 'app/api/engines/[id]/clips/route.ts',
  writeWords: 'app/api/clips/[run]/editor/[ask]/route.ts',
  writeHook: 'app/api/clips/[run]/editor/[ask]/route.ts',
  pickCoverMoment: 'app/api/clips/[run]/editor/[ask]/route.ts',
  paintCover: 'app/api/clips/[run]/editor/[ask]/route.ts',
}

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })

/** The names a module imports from others, types left out: `import { a, type B, c as d } from '…'`. */
function importedNames(text: string): string[] {
  return [...text.matchAll(/import\s*\{([^}]*)\}\s*from/g)].flatMap((found) =>
    (found[1] ?? '').split(',').map((name) => name.trim().split(/\s+as\s+/)[0] ?? ''),
  )
}

describe('what holds nothing else of a page', () => {
  const importers = new Map<string, string[]>(Object.keys(ROUTE_OF).map((name) => [name, []]))
  for (const path of sources(SRC)) {
    for (const name of importedNames(readFileSync(path, 'utf8'))) importers.get(name)?.push(relative(SRC, path).split(sep).join('/'))
  }

  it.each(Object.entries(ROUTE_OF))('%s is reached through its route alone', (name, route) => {
    expect(importers.get(name)).toEqual([route])
  })
})
