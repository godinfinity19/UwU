import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { EDGE_ASK_MAX_BYTES } from '@/lib/edge/contract'
import { BODY_MAX_BYTES } from '@/lib/engine-model/gateway'

/**
 * On our own server Next keeps a copy of every request body its middleware matches, and cuts that copy
 * at this many bytes with only a line in its log: the route is then handed the first part as if it were
 * the whole. So every bound a request's body is read under has to stay below it.
 */
const NEXT_BODY_LIMIT_BYTES = 10 * 1024 * 1024

const APP = fileURLToPath(new URL('../..', import.meta.url))
const SOURCE = join(APP, 'src')

const read = (path: string): string => readFileSync(path, 'utf8')
// read as text: the config has no types, and loading it runs what a build runs
const NEXT_CONFIG = read(join(APP, 'next.config.mjs'))

const sources = readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.startsWith('test/'))
  .map((name) => join(SOURCE, name))

/** The bounds that are reckoned from others, taken as their modules export them. */
const RECKONED: Readonly<Record<string, number>> = { BODY_MAX_BYTES, EDGE_ASK_MAX_BYTES }

/** A bound handed to one of the capped readers with the request itself. */
const OF_A_READ = /(?:readCappedBytes|readCappedText|readAsked)\(\s*request,\s*(\w+)\)/g
/** The largest body of a door for one of our programs (`lib/ops/door.ts`). */
const OF_A_DOOR = /\bmaxBytes:\s*([A-Z]\w*)/g

/** `4 * 1024`, `8 * 1024 * 1024`: the only way a bound is written here. */
const productOf = (written: string): number =>
  written.split('*').reduce((total, part) => total * Number(part.trim().replaceAll('_', '')), 1)

function importedFrom(file: string, name: string): string | null {
  const from = new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from '([^']+)'`).exec(read(file))?.[1]
  if (!from) return null
  const base = from.startsWith('@/') ? join(SOURCE, from.slice(2)) : resolve(dirname(file), from)
  return [`${base}.ts`, join(base, 'index.ts')].find((path) => existsSync(path)) ?? null
}

function bytesOf(file: string, name: string): number {
  const reckoned = RECKONED[name]
  if (reckoned !== undefined) return reckoned
  const written = new RegExp(`const ${name}(?:: number)? = ([\\d_ *]+?);?\\n`).exec(read(file))?.[1]
  if (written) return productOf(written)
  const home = importedFrom(file, name)
  if (!home) throw new Error(`${relative(APP, file)}: the bound ${name} is written in no way this test reads`)
  return bytesOf(home, name)
}

function boundsIn(file: string): [string, number][] {
  const source = read(file)
  const isDoor = source.includes('DoorBounds')
  const found = [...source.matchAll(OF_A_READ), ...(isDoor ? source.matchAll(OF_A_DOOR) : [])]
  // `maxBytes` is a reader handing its own parameter on: the bound is named where that reader is called
  return found
    .filter(([, name]) => name !== 'maxBytes')
    .map(([, name = '']) => [`${relative(APP, file)} ${name}`, bytesOf(file, name)])
}

/** Files that read a request's body with no capped reader, and why each is bounded all the same. */
const READ_OTHERWISE: Readonly<Record<string, string>> = {
  'src/app/api/engine-model/route.ts': 'refuses a declared length over BODY_MAX_BYTES before it reads',
  'src/lib/live/internal.ts': 'asked by our own Worker alone, a few ids',
}

describe('every upload bound', () => {
  it('is under the number Next cuts at, which is the number it has here', () => {
    const streams = read(join(APP, 'node_modules/next/dist/server/body-streams.js'))
    const written = /DEFAULT_BODY_CLONE_SIZE_LIMIT = ([\d *]+)/.exec(streams)?.[1]
    expect(productOf(written ?? '0')).toBe(NEXT_BODY_LIMIT_BYTES)
    expect(NEXT_CONFIG).not.toContain('middlewareClientMaxBodySize')

    const bounds = sources.flatMap(boundsIn)
    expect(bounds.map(([what]) => what)).toContain('src/app/api/clips/[run]/source/route.ts STRETCH_MAX_BYTES')
    expect(bounds.length).toBeGreaterThanOrEqual(10)
    for (const [what, bytes] of [...bounds, ['the model’s gateway', BODY_MAX_BYTES] as const]) {
      expect(bytes, what).toBeGreaterThan(0)
      expect(bytes, what).toBeLessThan(NEXT_BODY_LIMIT_BYTES)
    }
  })

  it('is what a request’s body is read under: none is read whole without one', () => {
    const whole = /\brequest\.(?:json|text|formData|arrayBuffer|blob)\(\)/
    const readers = sources.filter((file) => whole.test(read(file))).map((file) => relative(APP, file))
    expect(readers.sort()).toEqual(Object.keys(READ_OTHERWISE).sort())
  })

  it('holds for a server action, whose bound Next is told', () => {
    const megabytes = /bodySizeLimit: '(\d+)mb'/.exec(NEXT_CONFIG)?.[1]
    expect(Number(megabytes) * 1024 * 1024).toBeGreaterThan(0)
    expect(Number(megabytes) * 1024 * 1024).toBeLessThan(NEXT_BODY_LIMIT_BYTES)
  })
})
