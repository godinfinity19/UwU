import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { MemberRole } from '@/lib/org/types'
import { isolate } from '@/lib/text'

/**
 * The engine actions at their boundary: a fake Supabase plays the database
 * (recording every query and its filters), a fake adapter plays the engine, and
 * every assertion is about a promise the actions make — the role is checked
 * before anything happens, a key only goes to the address its connection is
 * saved for, a refused key changes nothing, and every write is scoped to the
 * caller's organization.
 */

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '99999999-9999-4999-8999-999999999999'
const CONN = '22222222-2222-4222-8222-222222222222'
const STORED_HOST = 'https://n8n.shop.example.com'

type Query = { table: string; op: 'select' | 'update'; values?: Record<string, unknown>; filters: [string, unknown][] }

const state = vi.hoisted(() => ({
  role: 'owner' as MemberRole,
  /** the connection as the database holds it — under ORG */
  row: null as Record<string, unknown> | null,
  queries: [] as { client: 'user' | 'admin'; query: Query }[],
  probe: vi.fn(),
  setWorkflowActive: vi.fn(),
  engine: 'n8n' as 'n8n' | 'make',
}))

/** A query builder that records what was asked and answers from `state`. */
function fakeClient(client: 'user' | 'admin') {
  return {
    auth: { getUser: async () => ({ data: { user: { id: 'u-1' } } }) },
    from(table: string) {
      const query: Query = { table, op: 'select', filters: [] }
      state.queries.push({ client, query })
      const answer = () => {
        if (query.op === 'update') return { error: null, count: 1 }
        const matches = query.filters.every(([col, val]) => state.row?.[col] === val)
        return { data: matches ? state.row : null, error: null }
      }
      const builder = {
        select: () => builder,
        update: (values: Record<string, unknown>) => {
          query.op = 'update'
          query.values = values
          return builder
        },
        eq: (col: string, val: unknown) => {
          query.filters.push([col, val])
          return builder
        },
        maybeSingle: async () => answer(),
        then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(answer()).then(resolve, reject),
      }
      return builder
    },
  }
}

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient('user') }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient('admin') }))
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }))
vi.mock('@/lib/net/safe-url', () => ({ assertPublicHttpUrl: async () => ({ ok: true }) }))
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1'),
}))
vi.mock('@/lib/engines', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/engines')>()
  return {
    ...real,
    engineFor: () => ({ engine: state.engine, probe: state.probe, setWorkflowActive: state.setWorkflowActive }),
  }
})

const { replaceEngineKey } = await import('./actions')
const { setEngineWorkflowActive } = await import('./workflow-actions')

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const adminWrites = () => state.queries.filter((q) => q.client === 'admin')

beforeEach(() => {
  state.role = 'owner'
  state.engine = 'n8n'
  state.queries = []
  state.row = {
    id: CONN,
    org_id: ORG,
    engine: 'n8n',
    base_url: STORED_HOST,
    api_key_ciphertext: 'sealed(old-key)',
    status: 'connected',
    workflow_count: 3,
  }
  state.probe.mockReset()
  state.setWorkflowActive.mockReset()
})

describe('replaceEngineKey', () => {
  it('refuses a role that may not manage engines before it reads, probes or writes anything', async () => {
    for (const role of ['member', 'viewer'] as const) {
      state.role = role
      const res = await replaceEngineKey(null, form({ connection_id: CONN, api_key: 'new-key' }))
      expect(res).toEqual({ ok: false, key: 'err.forbidden' })
    }
    expect(state.probe).not.toHaveBeenCalled()
    expect(state.queries).toHaveLength(0)
  })

  it('tries the new key on the stored address only, and keeps the old key when the engine refuses it', async () => {
    state.probe.mockResolvedValue({ ok: false, error: { kind: 'unauthorized' } })
    const res = await replaceEngineKey(null, form({ connection_id: CONN, api_key: 'typo-key' }))
    expect(res).toEqual({ ok: false, key: 'engine.err.unauthorized' })
    expect(state.probe).toHaveBeenCalledWith({ baseUrl: STORED_HOST, apiKey: 'typo-key' })
    expect(adminWrites()).toHaveLength(0)
  })

  it('stores an accepted key sealed, marks the connection working, and scopes the write to the caller’s organization', async () => {
    state.probe.mockResolvedValue({ ok: true, value: { version: null, workflowCount: 5 } })
    const res = await replaceEngineKey(null, form({ connection_id: CONN, api_key: '  new-key  ' }))
    expect(res).toEqual({ ok: true, key: 'engine.keyReplaced', params: { n: 5 } })

    const [write] = adminWrites()
    expect(write?.query.op).toBe('update')
    expect(write?.query.values).toMatchObject({ api_key_ciphertext: 'sealed(new-key)', status: 'connected', last_error: null, workflow_count: 5 })
    expect(write?.query.filters).toEqual([
      ['org_id', ORG],
      ['id', CONN],
    ])
  })

  it('cannot reach a connection of another organization', async () => {
    state.row = { ...state.row, org_id: OTHER_ORG }
    const res = await replaceEngineKey(null, form({ connection_id: CONN, api_key: 'new-key' }))
    expect(res).toEqual({ ok: false, key: 'err.notFound' })
    expect(state.probe).not.toHaveBeenCalled()
    expect(adminWrites()).toHaveLength(0)
  })

  it('refuses a malformed request without a query', async () => {
    expect(await replaceEngineKey(null, form({ connection_id: 'not-a-uuid', api_key: 'k' }))).toEqual({ ok: false, key: 'engine.form.invalid' })
    expect(await replaceEngineKey(null, form({ connection_id: CONN, api_key: '   ' }))).toEqual({ ok: false, key: 'engine.form.invalid' })
    expect(state.queries).toHaveLength(0)
  })
})

describe('setEngineWorkflowActive', () => {
  it('lets a member switch, refuses a viewer, and never passes a path-shaped id to the engine', async () => {
    state.role = 'viewer'
    expect(await setEngineWorkflowActive(CONN, 'abc', true)).toEqual({ ok: false, key: 'err.forbidden' })

    state.role = 'member'
    expect(await setEngineWorkflowActive(CONN, '../users', true)).toEqual({ ok: false, key: 'err.invalid' })
    expect(state.setWorkflowActive).not.toHaveBeenCalled()

    state.setWorkflowActive.mockResolvedValue({ ok: true, value: undefined })
    expect(await setEngineWorkflowActive(CONN, 'abc', false)).toEqual({ ok: true, key: 'wf.engine.deactivated' })
    expect(state.setWorkflowActive).toHaveBeenCalledWith({ baseUrl: STORED_HOST, apiKey: 'old-key' }, 'abc', false)
  })

  it('answers a 403 with how to get a key that may switch, in that engine’s words', async () => {
    state.engine = 'make'
    state.setWorkflowActive.mockResolvedValue({ ok: false, error: { kind: 'forbidden', detail: 'Permission denied' } })
    expect(await setEngineWorkflowActive(CONN, '42', true)).toEqual({
      ok: false,
      key: 'wf.engine.err.forbidden.make',
      params: { detail: isolate('Permission denied') },
    })
  })
})
