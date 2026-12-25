import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'
import { digestOfSecret, readCredential } from './secret'

/** What the operator's tool does at the database's boundary: every read and write is the organization's own. */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))

const { issueConsumer, issueGrant, revoke, standingOf, tellCall, waitingCalls } = await import('./operator')

const ORG = '11111111-1111-4111-8111-111111111111'
const CONSUMER = '22222222-2222-4222-8222-222222222222'
const GRANT = '33333333-3333-4333-8333-333333333333'
const view = { now: 1000, revision: 1, existing: null, used: { [GRANT]: 4 }, grants: [{ id: GRANT, fn: 'vault://media/analyze', version: 1, budgetUnits: 10, expiresAt: 5000, revoked: false }] }

beforeEach(() => {
  state.db = fakeDatabase()
  state.db.tables.organizations = [{ id: ORG, name: 'Nora Shop' }]
  state.db.tables.vault_consumers = [
    { id: CONSUMER, org_id: ORG, name: 'runtime', kind: 'server', revoked_at: null, issued_at: '2026-10-01T00:00:00Z' },
    { id: 'c-other', org_id: 'other', name: 'theirs', kind: 'server', revoked_at: null, issued_at: '2026-10-01T00:00:00Z' },
  ]
  state.db.functions.vault_view = () => ({ data: view, error: null })
  for (const door of ['vault_consumer_issue', 'vault_grant_issue']) state.db.functions[door] = () => ({ data: 'issued', error: null })
  for (const door of ['vault_consumer_revoke', 'vault_grant_revoke']) state.db.functions[door] = () => ({ data: 'revoked', error: null })
})

const argsOf = (fn: string) => state.db.calls.filter((one) => one.fn === fn).map((one) => one.args as Record<string, unknown>)

describe('the operator’s view of an organization', () => {
  it('shows its own consumers, each grant with the units its calls hold', async () => {
    const standing = await standingOf(ORG)
    expect(standing).toMatchObject({ id: ORG, name: 'Nora Shop', consumers: [{ id: CONSUMER, revoked: false, grants: [{ id: GRANT, used: 4, budgetUnits: 10 }] }] })
    expect((standing as unknown as { consumers: unknown[] }).consumers).toHaveLength(1)
    for (const query of state.db.queries.filter((one) => one.table === 'vault_consumers')) expect(query.filters).toContainEqual(['org_id', 'eq', ORG])
  })

  it('says an organization that does not exist apart from one that could not be read', async () => {
    expect(await standingOf('44444444-4444-4444-8444-444444444444')).toBe('unknown-org')
    state.db.failures.vault_consumers = { code: 'XX000', message: 'down' }
    expect(await standingOf(ORG)).toBeNull()
  })
})

describe('issuing and revoking', () => {
  it('shows a new consumer’s secret once and keeps only its digest', async () => {
    const credential = await issueConsumer({ org: ORG, name: 'runtime', kind: 'standalone', by: 'admin-1' })
    const [sent] = argsOf('vault_consumer_issue')
    const read = readCredential(`Bearer ${credential}`)!
    expect(sent).toMatchObject({ p_org: ORG, p_consumer: read.consumer, p_by: 'admin-1', p_digest: await digestOfSecret(read.secret) })
    expect(JSON.stringify(sent)).not.toContain(read.secret)
  })

  it('gives a grant that ends so many days on, for a function of the registry alone', async () => {
    const now = Date.parse('2026-10-01T00:00:00Z')
    expect(await issueGrant({ org: ORG, consumer: CONSUMER, fn: 'vault://media/analyze', budget: 5, days: 30, by: 'a' }, now)).toBe('issued')
    expect(argsOf('vault_grant_issue')[0]).toMatchObject({ p_org: ORG, p_consumer: CONSUMER, p_version: 1, p_budget: 5, p_expires: '2026-10-31T00:00:00.000Z' })
    expect(await issueGrant({ org: ORG, consumer: CONSUMER, fn: 'vault://media/other', budget: 5, days: 30, by: 'a' }, now)).toBe('unknown')
    expect(argsOf('vault_grant_issue')).toHaveLength(1)
  })

  it('revokes under the organization it was shown for, and says when the database could not', async () => {
    expect(await revoke({ org: ORG, kind: 'grant', id: GRANT })).toBe('revoked')
    expect(await revoke({ org: ORG, kind: 'consumer', id: CONSUMER })).toBe('revoked')
    expect(argsOf('vault_grant_revoke')).toEqual([{ p_org: ORG, p_grant: GRANT }])
    expect(argsOf('vault_consumer_revoke')).toEqual([{ p_org: ORG, p_consumer: CONSUMER }])
    state.db.functions.vault_grant_revoke = () => ({ data: null, error: { code: 'XX000', message: 'down' } })
    expect(await revoke({ org: ORG, kind: 'grant', id: GRANT })).toBeNull()
  })
})

describe('the calls that wait', () => {
  const row = (request: string, fn: string) => ({ org_id: ORG, consumer_id: CONSUMER, request_id: request, function_id: fn, state: 'unresolved', expires_at: '2026-10-01T00:00:00Z' })

  it('are the unresolved ones of functions that settle by no program', async () => {
    state.db.tables.vault_invocations = [row('request-1', 'vault://media/analyze'), row('request-2', 'vault://media/send')]
    expect(await waitingCalls()).toEqual([{ org: ORG, consumer: CONSUMER, requestId: 'request-2', fn: 'vault://media/send', organization: 'Nora Shop', since: '2026-10-01T00:00:00Z' }])
  })

  it('takes a person’s word through the ledger’s own rules', async () => {
    state.db.functions.vault_view = () => ({ data: { ...view, existing: null }, error: null })
    expect(await tellCall({ org: ORG, consumer: CONSUMER, requestId: 'request-1' }, true, 'admin-1')).toBe('moved')
    state.db.functions.vault_view = () => ({ data: null, error: { code: 'XX000', message: 'down' } })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await tellCall({ org: ORG, consumer: CONSUMER, requestId: 'request-1' }, true, 'admin-1')).toBeNull()
  })
})
