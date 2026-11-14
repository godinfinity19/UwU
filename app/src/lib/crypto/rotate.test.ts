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
 *
 * Every table with a ciphertext column is covered unless it is named dormant
 * here. A list of the live tables instead let a new table through unseen: the
 * Page tokens of migration 0020 were left off the rotation (ISSUES `BUG-26`).
 */

const MIGRATIONS = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../../supabase/migrations')

/** Tables whose ciphertext nothing reads any more: the clip era's (ADR-061). */
const DORMANT_TABLES = new Set(['n8n_connections'])

function ciphertextColumnsByTable(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(resolve(MIGRATIONS, file), 'utf8')
    // columns declared inside `create table … ( … )`
    for (const m of sql.matchAll(/create table (?:if not exists )?public\.(\w+)\s*\(([\s\S]*?)\n\);/g)) {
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
    expect(columns.get('publishing_accounts')?.has('token_ciphertext')).toBe(true)
    expect(columns.get('n8n_connections')?.has('secret_ciphertext')).toBe(true)
  })

  it('covers every ciphertext column of every table that is not dormant', () => {
    for (const [table, found] of columns) {
      if (DORMANT_TABLES.has(table)) continue
      const listed = [...(ROTATION_TARGETS.find((t) => t.table === table)?.columns ?? [])].sort()
      expect(listed, table).toEqual([...found].sort())
    }
  })

  it('names no dormant table, so a copy nobody reads is never made to look current', () => {
    for (const target of ROTATION_TARGETS) expect(DORMANT_TABLES.has(target.table), target.table).toBe(false)
  })

  it('names only columns that exist', () => {
    for (const target of ROTATION_TARGETS) {
      for (const column of target.columns) expect(columns.get(target.table)?.has(column), `${target.table}.${column}`).toBe(true)
    }
  })
})
