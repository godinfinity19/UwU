import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { ROTATION_TARGETS } from './rotate'

/**
 * ISSUES `SEC-8`: the rotation inventory is a hand-kept list, and a
 * `*_ciphertext` column added without an entry is silently left on the old key
 * until the previous key is removed — then it fails in production. This reads
 * the migrations so the list cannot drift from the schema unnoticed.
 */

const MIGRATIONS = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../../supabase/migrations')

/** Tables the product reads today; the clip-era tables are dormant (ADR-061). */
const LIVE_TABLES = new Set(['org_secrets', 'engine_connections'])

function ciphertextColumnsByTable(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(resolve(MIGRATIONS, file), 'utf8')
    // columns declared inside `create table … ( … )`
    for (const m of sql.matchAll(/create table if not exists public\.(\w+)\s*\(([\s\S]*?)\n\);/g)) {
      const [, table, body] = m
      if (!table || !body) continue
      for (const col of body.matchAll(/^\s*(\w+_ciphertext)\s+text/gm)) {
        if (col[1]) (out.get(table) ?? out.set(table, new Set()).get(table))?.add(col[1])
      }
    }
    // columns added later with `alter table … add column`
    for (const m of sql.matchAll(/alter table public\.(\w+)\s+add column(?: if not exists)?\s+(\w+_ciphertext)/g)) {
      const [, table, col] = m
      if (table && col) (out.get(table) ?? out.set(table, new Set()).get(table))?.add(col)
    }
  }
  return out
}

describe('rotation inventory', () => {
  const columns = ciphertextColumnsByTable()

  it('found the schema (sanity)', () => {
    expect(columns.get('org_secrets')?.has('value_ciphertext')).toBe(true)
    expect(columns.get('engine_connections')?.has('api_key_ciphertext')).toBe(true)
  })

  it('covers every ciphertext column of every live table', () => {
    for (const table of LIVE_TABLES) {
      const expected = [...(columns.get(table) ?? [])].sort()
      const listed = [...(ROTATION_TARGETS.find((t) => t.table === table)?.columns ?? [])].sort()
      expect(listed, table).toEqual(expected)
    }
  })

  it('names only columns that exist', () => {
    for (const target of ROTATION_TARGETS) {
      for (const column of target.columns) expect(columns.get(target.table)?.has(column), `${target.table}.${column}`).toBe(true)
    }
  })
})
