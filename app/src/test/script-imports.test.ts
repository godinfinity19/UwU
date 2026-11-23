import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { describe, expect, it } from 'vitest'

/**
 * A file of `src/` that a script imports loads under plain Node (ISSUES `ME-177`).
 *
 * `scripts/ui-check.mjs` runs with `node` and imports a few files of `src/` as they are: Node strips their types
 * and resolves their imports itself. The `@/` alias belongs to Vitest and the bundler, never to Node, and Node
 * finds a relative import only with its extension, so either one stops the script before it checks a page.
 * Vitest, the type check and the build all resolve the alias, and none of them noticed; the Deploy's UI check
 * did, once its run had started (2026-11-23). So the test loads each file the way the script does.
 */

const APP = fileURLToPath(new URL('../..', import.meta.url))
const SCRIPTS = join(APP, 'scripts')
/** An import of a file under `src/` written in a script, static or dynamic: `from '../src/…'`, `import('../../src/…')`. */
const SOURCE_IMPORT = /(?:from\s+|import\(\s*)['"]((?:\.\.\/)+src\/[^'"]+)['"]/g
const SCRIPT = /\.m?[jt]s$/

function scriptsUnder(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : scriptsUnder(path)
    return SCRIPT.test(entry.name) ? [path] : []
  })
}

/** Every file of `src/` a script imports, as an absolute path. */
function sourceFilesScriptsImport(): string[] {
  const found = new Set<string>()
  for (const script of scriptsUnder(SCRIPTS)) {
    for (const [, path] of readFileSync(script, 'utf8').matchAll(SOURCE_IMPORT)) if (path) found.add(join(dirname(script), path))
  }
  return [...found].sort()
}

/** The first line of the error Node stops with, or '' when the file loads. */
function loadUnderNode(file: string): string {
  try {
    execFileSync(process.execPath, ['--input-type=module', '--eval', `await import(${JSON.stringify(pathToFileURL(file).href)})`], {
      stdio: 'pipe',
      encoding: 'utf8',
    })
    return ''
  } catch (error) {
    const stderr = String((error as { stderr?: unknown }).stderr ?? error)
    return stderr.split('\n').find((line) => /Error/.test(line))?.trim() ?? stderr.trim()
  }
}

describe('a file of src/ that a script imports', () => {
  const files = sourceFilesScriptsImport()

  it('is found, so the check below has something to load', () => {
    expect(files.map((file) => relative(APP, file).split('\\').join('/'))).toContain('src/lib/site-paths.ts')
  })

  it.each(files.map((file) => [relative(APP, file).split('\\').join('/'), file]))('loads under plain Node: %s', (_name, file) => {
    expect(loadUnderNode(file)).toBe('')
  })
})
