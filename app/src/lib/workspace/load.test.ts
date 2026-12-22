import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase } from '@/test/fake-supabase'

/**
 * The one read behind every dashboard page. What it promises: it reads only
 * the active organization's rows, through the person's own client, but for the
 * engine connections, which hold sealed keys and so answer the server alone
 * (ADR-204); a table that is not migrated yet reads as empty and is NAMED (so
 * the page can say why), never a crash; any other error is reported, never
 * swallowed; and a row that does not fit the product's shape is counted, not
 * shown half-broken.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))

const { loadWorkspace } = await import('./load')

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '99999999-9999-4999-8999-999999999999'
const T = '2026-10-23T08:00:00.000Z'

const connection = (id: string, orgId: string) => ({
  id,
  org_id: orgId,
  engine: 'n8n',
  label: 'Shop server',
  base_url: 'https://n8n.example.com',
  status: 'connected',
  last_tested_at: T,
  last_error: null,
  api_key_ciphertext: 'v2.k1.sealed-key',
  webhook_secret_ciphertext: 'v2.k1.secret',
  workflow_count: 4,
  created_at: T,
  updated_at: T,
})

let db: FakeDatabase
const load = () => loadWorkspace(fakeClient(db, 'user') as unknown as Parameters<typeof loadWorkspace>[0], ORG)

beforeEach(() => {
  db = fakeDatabase()
  state.db = db
  db.tables.engine_connections = [
    connection('22222222-2222-4222-8222-000000000001', ORG),
    connection('22222222-2222-4222-8222-000000000002', OTHER_ORG),
  ]
  db.tables.memberships = [
    { user_id: 'u-1', org_id: ORG },
    { user_id: 'u-2', org_id: ORG },
    { user_id: 'u-3', org_id: OTHER_ORG },
  ]
})

describe('loadWorkspace', () => {
  it('reads only the active organization, through the person’s own client but for its engines', async () => {
    const { data } = await load()
    expect(data.connections.map((c) => c.orgId)).toEqual([ORG])
    expect(data.memberCount).toBe(2)
    for (const query of db.queries) {
      expect(query.client, query.table).toBe(query.table === 'engine_connections' ? 'admin' : 'user')
      expect(query.filters, query.table).toContainEqual(['org_id', 'eq', ORG])
    }
  })

  it('asks the database for no sealed key, and for nothing it does not show', async () => {
    await load()
    const [asked] = queriesBy(db, 'admin')
    expect(asked?.columns?.split(',')).toEqual(expect.arrayContaining(['id', 'org_id', 'base_url', 'status']))
    expect(asked?.columns).not.toMatch(/ciphertext|\*|created_by/)
  })

  it('reads a table that is not migrated yet as empty, and names it', async () => {
    db.failures.workflow_installs = { code: '42P01', message: 'relation "public.workflow_installs" does not exist' }
    db.failures.managed_servers = { code: 'PGRST205', message: 'Could not find the table' }
    const res = await load()
    expect(res.degraded.sort()).toEqual(['managed_servers', 'workflow_installs'])
    expect(res.failed).toEqual([])
    expect(res.data.installs).toEqual([])
    expect(res.data.connections).toHaveLength(1)
  })

  it('reports any other failure with its message instead of swallowing it', async () => {
    db.failures.workflow_runs = { code: '57014', message: 'canceling statement due to statement timeout' }
    const res = await load()
    expect(res.failed).toEqual([{ table: 'workflow_runs', message: 'canceling statement due to statement timeout' }])
    expect(res.degraded).toEqual([])
  })

  it('counts a row that does not fit instead of showing it', async () => {
    db.tables.engine_connections?.push({ ...connection('22222222-2222-4222-8222-000000000003', ORG), engine: 'ifttt' })
    const res = await load()
    expect(res.dropped).toBe(1)
    expect(res.data.connections).toHaveLength(1)
  })

  it('never carries a ciphertext into the snapshot', async () => {
    const { data } = await load()
    expect(JSON.stringify(data)).not.toContain('v2.k1.')
  })
})
