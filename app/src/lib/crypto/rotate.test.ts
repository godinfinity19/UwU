import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { randomBytes } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase'

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))

const { decryptSecret, encryptSecret } = await import('./encryption')
const { ROTATION_TARGETS, rotateEncryptedColumns } = await import('./rotate')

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

/**
 * The rotation writes a value again only over the very value it read: a sign-in renewed or connected again in between
 * is the newer one, and the platform may already have ended the older.
 */
describe('rotating while a value changes', () => {
  const ORG = '11111111-1111-4111-8111-111111111111'
  const OLD_KEY = randomBytes(32).toString('base64')
  const NEW_KEY = randomBytes(32).toString('base64')

  /** `plain` sealed with the key being retired */
  const old = (plain: string): string => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', OLD_KEY)
    const sealed = encryptSecret(plain)
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', NEW_KEY)
    return sealed
  }
  const rowOf = (table: string): Row => state.db.tables[table]?.[0] as Row
  const opened = (table: string, column: string): string => decryptSecret(String(rowOf(table)[column]))
  /** what another writer does just before the rotation's write, once or every time */
  const meanwhile = (change: () => void, times = 1): void => {
    let left = times
    state.db.beforeWrite = () => {
      if (left-- > 0) change()
    }
  }

  beforeEach(() => {
    state.db = fakeDatabase()
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', NEW_KEY)
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', OLD_KEY)
  })
  afterEach(() => vi.unstubAllEnvs())

  it('keeps a secret written between its read and its write (one sealed column)', async () => {
    state.db.tables.org_secrets = [{ id: 's1', org_id: ORG, key: 'k', value_ciphertext: old('value-1') }]
    meanwhile(() => Object.assign(rowOf('org_secrets'), { value_ciphertext: old('value-2') }))
    const report = await rotateEncryptedColumns()
    expect(opened('org_secrets', 'value_ciphertext')).toBe('value-2')
    expect(report).toMatchObject({ rewritten: 1, unsettled: 0, failures: [] })
  })

  it('keeps a sign-in renewed between its read and its write (two sealed columns), and seals it again under the active key', async () => {
    state.db.tables.publishing_accounts = [{ id: 'a1', org_id: ORG, token_ciphertext: old('access-1'), refresh_ciphertext: old('refresh-1') }]
    meanwhile(() => Object.assign(rowOf('publishing_accounts'), { token_ciphertext: old('access-2'), refresh_ciphertext: old('refresh-2') }))
    const report = await rotateEncryptedColumns()
    expect([opened('publishing_accounts', 'token_ciphertext'), opened('publishing_accounts', 'refresh_ciphertext')]).toEqual(['access-2', 'refresh-2'])
    expect(report).toMatchObject({ rewritten: 2, unsettled: 0, failures: [] })
  })

  it('writes over neither column when only the second of them changed', async () => {
    state.db.tables.publishing_accounts = [{ id: 'a1', org_id: ORG, token_ciphertext: old('access-1'), refresh_ciphertext: old('refresh-1') }]
    meanwhile(() => Object.assign(rowOf('publishing_accounts'), { refresh_ciphertext: encryptSecret('refresh-2') }))
    await rotateEncryptedColumns()
    expect([opened('publishing_accounts', 'token_ciphertext'), opened('publishing_accounts', 'refresh_ciphertext')]).toEqual(['access-1', 'refresh-2'])
  })

  it('counts, and names, what kept changing through every try', async () => {
    state.db.tables.org_secrets = [{ id: 's1', org_id: ORG, key: 'k', value_ciphertext: old('value-1') }]
    let turn = 1
    meanwhile(() => Object.assign(rowOf('org_secrets'), { value_ciphertext: old(`value-${++turn}`) }), Infinity)
    const report = await rotateEncryptedColumns()
    expect(report).toMatchObject({ rewritten: 0, unsettled: 1, failures: [] })
    expect(turn).toBe(4)
    expect(opened('org_secrets', 'value_ciphertext')).toBe('value-4')
  })

  it('counts nothing for a row removed meanwhile', async () => {
    state.db.tables.org_secrets = [{ id: 's1', org_id: ORG, key: 'k', value_ciphertext: old('value-1') }]
    meanwhile(() => {
      state.db.tables.org_secrets = []
    })
    expect(await rotateEncryptedColumns()).toMatchObject({ scanned: 0, rewritten: 0, unsettled: 0, failures: [] })
  })

  it('compares a finished export by its version, since its addresses are too long to be named in a request', async () => {
    state.db.tables.portability_exports = [{ id: 'e1', org_id: ORG, addresses_ciphertext: old('addresses-1'), updated_at: 'v1' }]
    meanwhile(() => Object.assign(rowOf('portability_exports'), { addresses_ciphertext: old('addresses-2'), updated_at: 'v2' }))
    await rotateEncryptedColumns()
    expect(opened('portability_exports', 'addresses_ciphertext')).toBe('addresses-2')
    const writes = state.db.queries.filter((query) => query.op === 'update')
    expect(writes.flatMap((query) => query.filters.map(([column]) => column))).not.toContain('addresses_ciphertext')
  })

  it('passes over the settings handed to the new server, which its key alone opens, and says so', async () => {
    const handed = JSON.stringify({ v: 1, lock: 'ab12', sealed: {} })
    state.db.tables.org_secrets = [{ id: 's1', org_id: ORG, key: 'handover.sealed_settings', value_ciphertext: handed }]
    expect(await rotateEncryptedColumns()).toMatchObject({ scanned: 0, rewritten: 0, passedOver: 1, failures: [] })
    expect(rowOf('org_secrets').value_ciphertext).toBe(handed)
  })

  it('passes over no other row it cannot open: that is a failure', async () => {
    state.db.tables.org_secrets = [{ id: 's1', org_id: ORG, key: 'handover.other', value_ciphertext: '{"v":1}' }]
    expect(await rotateEncryptedColumns()).toMatchObject({ passedOver: 0, failures: [{ table: 'org_secrets', id: 's1' }] })
  })
})
