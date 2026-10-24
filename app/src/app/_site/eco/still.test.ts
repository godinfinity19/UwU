import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { ECO_STILL } from './still'

/**
 * The hero's still and loop are rendered in Blender from `scripts/eco-factory/`
 * (ADR-086), so they go stale the moment a source of the render, or this
 * module, changes — and a stale still is a jump when the loop fades in over it.
 * `npm run eco:hero` stamps every source's hash; this holds the stamp to the
 * files as they are, and the stamp to every file the render reads.
 */
const APP = new URL('../../../../', import.meta.url)
const FACTORY = 'scripts/eco-factory/'
const KB = 1024

const textHash = (relative: string): string =>
  createHash('sha256')
    .update(readFileSync(fileURLToPath(new URL(relative, APP)), 'utf8').replace(/\r\n/g, '\n'))
    .digest('hex')

const stamp = JSON.parse(readFileSync(fileURLToPath(new URL(`${FACTORY}stamp.json`, APP)), 'utf8')) as Record<string, string>

/**
 * Every file the site's render is made from: the build package, its entry points, the traced
 * logo, and the White mood's file — the site is light only, so Dark's file is not a source of it.
 */
function renderSources(): string[] {
  const modules = readdirSync(fileURLToPath(new URL(`${FACTORY}factory/`, APP)))
    .filter((name) => name.endsWith('.py'))
    .map((name) => `${FACTORY}factory/${name}`)
  const shared = [`${FACTORY}factory/moods/white.json`, `${FACTORY}logo_outline.json`, `${FACTORY}render.py`, `${FACTORY}run.py`]
  return [...modules, ...shared, 'src/app/_site/eco/still.ts'].sort()
}

describe('the hero still and loop', () => {
  it('were rendered from the sources as they are now', () => {
    const rerender = 'a source changed since the hero was rendered: render it again (scripts/eco-factory/README.md), then `npm run eco:hero`'
    for (const [file, hash] of Object.entries(stamp)) expect(textHash(file), `${file}: ${rerender}`).toBe(hash)
  })

  it('stamp every file the render reads, so none can change unnoticed', () => {
    expect(Object.keys(stamp).sort()).toEqual(renderSources())
  })

  it('are published within their budgets', () => {
    const budgets = [
      [ECO_STILL.large, 220],
      [ECO_STILL.small, 100],
      [ECO_STILL.video, 2048],
    ] as const
    for (const [file, kilobytes] of budgets) {
      const bytes = statSync(fileURLToPath(new URL(`public${file}`, APP))).size
      expect(bytes, `${file} is ${Math.round(bytes / KB)} kB`).toBeLessThanOrEqual(kilobytes * KB)
    }
  })
})
