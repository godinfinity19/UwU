import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  ENGINE_ORDER,
  ENGINE_REGISTRY,
  SURFACE_ORDER,
  SURFACE_REGISTRY,
  enginesIn,
  isEngineId,
  stateOf,
  tally,
  type RegistryItemId,
} from './registry'

/** `app/src/lib/` — every `home` is a folder directly under it. */
const LIB = fileURLToPath(new URL('..', import.meta.url))

const ENTRIES = [
  ...ENGINE_ORDER.map((id) => ENGINE_REGISTRY[id]),
  ...SURFACE_ORDER.map((id) => SURFACE_REGISTRY[id]),
]
const BUILT = ENTRIES.filter((entry) => entry.state === 'built')
const SOON = ENTRIES.filter((entry) => entry.state === 'soon')

/** A home "has code" when it holds at least one TypeScript module that is not a test. */
function holdsModules(dir: string): boolean {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return false
  return readdirSync(dir).some((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return holdsModules(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)
  })
}

describe('engine registry — checked against the tree, not trusted', () => {
  it('has something on both sides of the line (so neither check below is vacuous)', () => {
    expect(BUILT.length).toBeGreaterThan(0)
    expect(SOON.length).toBeGreaterThan(0)
  })

  it.each(BUILT.map((entry) => [entry.id, entry.home]))(
    'built "%s" has code in lib/%s',
    (_id, home) => {
      expect(holdsModules(join(LIB, home))).toBe(true)
    },
  )

  it.each(SOON.map((entry) => [entry.id, entry.home]))(
    'soon "%s" has no lib/%s yet — if it does, flip the entry to built',
    (_id, home) => {
      expect(existsSync(join(LIB, home))).toBe(false)
    },
  )

  it('keeps every engine adapter at lib/<id>', () => {
    for (const id of ENGINE_ORDER) expect(ENGINE_REGISTRY[id].home).toBe(id)
  })

  it('names homes as plain, distinct folders, so one folder cannot vouch for two entries', () => {
    const homes = ENTRIES.map((entry) => entry.home)
    for (const home of homes) expect(home).toMatch(/^[a-z][a-z0-9-]*$/)
    expect(new Set(homes).size).toBe(homes.length)
  })

  it('lists every entry exactly once in its render order, under its own key', () => {
    expect([...ENGINE_ORDER].sort()).toEqual(Object.keys(ENGINE_REGISTRY).sort())
    expect([...SURFACE_ORDER].sort()).toEqual(Object.keys(SURFACE_REGISTRY).sort())
    for (const id of ENGINE_ORDER) expect(ENGINE_REGISTRY[id].id).toBe(id)
    for (const id of SURFACE_ORDER) expect(SURFACE_REGISTRY[id].id).toBe(id)
  })
})

describe('registry readers', () => {
  const ALL: RegistryItemId[] = [...ENGINE_ORDER, ...SURFACE_ORDER]

  it('tells an engine id from a surface id', () => {
    for (const id of ENGINE_ORDER) expect(isEngineId(id)).toBe(true)
    for (const id of SURFACE_ORDER) expect(isEngineId(id)).toBe(false)
  })

  it('answers each id with its own entry', () => {
    for (const id of ENGINE_ORDER) expect(stateOf(id)).toBe(ENGINE_REGISTRY[id].state)
    for (const id of SURFACE_ORDER) expect(stateOf(id)).toBe(SURFACE_REGISTRY[id].state)
  })

  it('splits the engines into built and soon without losing or reordering one', () => {
    const built = enginesIn('built').map((entry) => entry.id)
    const soon = enginesIn('soon').map((entry) => entry.id)
    expect([...built, ...soon].sort()).toEqual([...ENGINE_ORDER].sort())
    expect(built).toEqual(ENGINE_ORDER.filter((id) => built.includes(id)))
    expect(soon).toEqual(ENGINE_ORDER.filter((id) => soon.includes(id)))
  })

  it('counts what it is given', () => {
    const counts = tally(ALL)
    expect(counts.built + counts.soon).toBe(ALL.length)
    expect(counts.built).toBe(BUILT.length)
    expect(tally([])).toEqual({ built: 0, soon: 0 })
  })
})
