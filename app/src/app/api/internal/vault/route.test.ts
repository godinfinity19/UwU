import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { INTERNAL_VAULT_PATH, internalToken } from '@/lib/live/internal'
import { KEPT_ANSWER_MS } from '@/lib/vault-functions/ledger'
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * The Vault reconciler's route at its boundary: it exists only for the Worker's proof, goes on while the door is shut,
 * and asks the database for a bounded number of each kind of call, through the partial indexes of 0055.
 */

const KEY = new Uint8Array(32).fill(7)
const NOTHING_DUE = { released: 0, marked: 0, waiting: 0, forgotten: 0, failed: 0 }
const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, told: [] as unknown[][] }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }))

const { POST } = await import('./route')
const { vaultDue } = await import('@/lib/vault-functions/due')

const call = async (body: unknown, proof?: string) =>
  POST(
    new Request(`https://dashboard.uwumat9.com${INTERNAL_VAULT_PATH}`, {
      method: 'POST',
      headers: proof ? { authorization: `Bearer ${proof}` } : {},
      body: JSON.stringify(body),
    }),
  )

beforeEach(() => {
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.from(KEY).toString('base64'))
  state.db = fakeDatabase()
  state.told = []
  state.db.functions.vault_tell_waiting = () => ({ data: [], error: null })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('POST /api/internal/vault', () => {
  it('does not exist without the Worker’s proof, and asks nothing', async () => {
    expect((await call({ op: 'plan' })).status).toBe(404)
    expect((await call({ op: 'plan' }, 'guess')).status).toBe(404)
    expect(state.db.queries).toEqual([])
  })

  it('refuses a body that is not its one operation', async () => {
    expect((await call({ op: 'all' }, await internalToken(KEY))).status).toBe(400)
  })

  it('goes on while the door is shut: an answer is emptied after its days whether or not anybody may still call', async () => {
    vi.stubEnv('VAULT_CALL_DOOR', '')
    const response = await call({ op: 'plan' }, await internalToken(KEY))
    expect(await response.json()).toEqual(NOTHING_DUE)
    expect(state.db.queries.filter((one) => one.table === 'vault_invocations')).toHaveLength(3)
  })

  it('asks for a bounded number of overdue calls and of answers past their days', async () => {
    const before = Date.now()
    const response = await call({ op: 'plan' }, await internalToken(KEY))
    expect(await response.json()).toEqual(NOTHING_DUE)
    const [releasable, running, forgettable] = state.db.queries.filter((one) => one.table === 'vault_invocations')
    expect(releasable?.filters).toEqual([
      ['state', 'in', ['running', 'unresolved']],
      ['function_id', 'in', ['vault://media/analyze']],
      ['expires_at', 'lte', expect.any(String)],
    ])
    expect(running?.filters).toEqual([['state', 'eq', 'running'], ['expires_at', 'lte', expect.any(String)]])
    expect(forgettable?.filters).toEqual([['state', 'eq', 'settled'], ['ended_at', 'lte', expect.any(String)]])
    const cut = Date.parse(String(forgettable?.filters[1]?.[2]))
    expect(cut).toBeGreaterThanOrEqual(before - KEPT_ANSWER_MS)
    expect(cut).toBeLessThanOrEqual(Date.now() - KEPT_ANSWER_MS)
  })

  it('takes the oldest first, and no more of each in a minute than its bound', async () => {
    const row = (n: number) => ({ org_id: 'org-a', consumer_id: 'c', request_id: `request-${n}`, function_id: 'vault://media/analyze', state: 'running', expires_at: new Date(n * 1000).toISOString() })
    state.db.tables.vault_invocations = Array.from({ length: 60 }, (_, n) => row(59 - n))
    const due = await vaultDue(Date.now()).releasable(['vault://media/analyze'])
    expect(due).toHaveLength(20)
    expect(due[0]).toEqual({ org: 'org-a', consumer: 'c', requestId: 'request-0' })
  })

  it('answers 503 and tells when a step could not be finished', async () => {
    state.db.functions.vault_tell_waiting = () => ({ data: null, error: { code: 'XX000', message: 'down' } })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect((await call({ op: 'plan' }, await internalToken(KEY))).status).toBe(503)
    expect(state.told).toHaveLength(1)
  })
})
