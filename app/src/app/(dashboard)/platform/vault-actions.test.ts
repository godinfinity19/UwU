import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/** Every Vault action asks who is pressing before it reads or writes anything, and reads its form strictly. */

const ADMIN = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f'
const ORG = '11111111-1111-4111-8111-111111111111'
const ID = '22222222-2222-4222-8222-222222222222'

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }))
const operator = vi.hoisted(() => ({ standingOf: vi.fn(), issueConsumer: vi.fn(), issueGrant: vi.fn(), revoke: vi.fn(), tellCall: vi.fn() }))

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/locale-server', () => ({ readLocale: async () => 'en' }))
vi.mock('@/lib/vault-functions/operator', () => operator)

const actions = await import('./vault-actions')

const form = (fields: Record<string, string>): FormData => {
  const made = new FormData()
  for (const [name, value] of Object.entries(fields)) made.set(name, value)
  return made
}
const consumerForm = () => form({ org: ORG, name: 'runtime', kind: 'server' })
const grantForm = () => form({ org: ORG, consumer: ID, fn: 'vault://media/analyze', budget: '5', days: '30' })
const toldForm = (ran: string) => form({ org: ORG, consumer: ID, requestId: 'request-1', ran })
const every = () => [
  () => actions.showVaultAction(null, form({ org: ORG })),
  () => actions.issueConsumerAction(null, consumerForm()),
  () => actions.issueGrantAction(null, grantForm()),
  () => actions.revokeVaultAction({ org: ORG, kind: 'grant', id: ID }),
  () => actions.tellCallAction(null, toldForm('yes')),
]
const none = () => Object.values(operator).every((mock) => mock.mock.calls.length === 0)

beforeEach(() => {
  state.db = fakeDatabase()
  state.db.user = { id: ADMIN }
  for (const mock of Object.values(operator)) mock.mockReset()
  operator.standingOf.mockResolvedValue({ id: ORG, name: 'Nora Shop', consumers: [] })
  operator.issueConsumer.mockResolvedValue(`${ID}.secret`)
  operator.issueGrant.mockResolvedValue('issued')
  operator.revoke.mockResolvedValue('revoked')
  operator.tellCall.mockResolvedValue('written')
  vi.stubEnv('PLATFORM_ADMIN_USER_IDS', ADMIN)
})
afterEach(() => vi.unstubAllEnvs())

describe('who may press', () => {
  it.each([null, { id: '00000000-0000-4000-8000-000000000001' }])('refuses %j at every action, with nothing read or written', async (user) => {
    state.db.user = user
    for (const press of every()) {
      const got = (await press()) as { ok?: boolean; answer?: { ok: boolean }; standing?: unknown; credential?: string }
      expect(got.answer?.ok ?? got.ok).toBe(false)
      expect(got.standing ?? got.credential).toBeUndefined()
    }
    expect(none()).toBe(true)
  })
})

describe('what the form may say', () => {
  it('writes nothing for a form that is not whole', async () => {
    await actions.showVaultAction(null, form({ org: 'nope' }))
    await actions.issueConsumerAction(null, form({ org: ORG, name: '  ', kind: 'server' }))
    await actions.issueConsumerAction(null, form({ org: ORG, name: 'x', kind: 'root' }))
    await actions.issueGrantAction(null, form({ ...Object.fromEntries(grantForm()), budget: '0' } as Record<string, string>))
    await actions.issueGrantAction(null, form({ ...Object.fromEntries(grantForm()), days: '366' } as Record<string, string>))
    await actions.revokeVaultAction({ org: ORG, kind: 'grant', id: 'nope' })
    await actions.tellCallAction(null, toldForm('maybe'))
    expect(none()).toBe(true)
  })

  it('says who did it from the session, never from the form', async () => {
    await actions.issueConsumerAction(null, form({ ...Object.fromEntries(consumerForm()), by: 'someone' } as Record<string, string>))
    expect(operator.issueConsumer).toHaveBeenCalledWith({ org: ORG, name: 'runtime', kind: 'server', by: ADMIN })
    await actions.tellCallAction(null, toldForm('no'))
    expect(operator.tellCall).toHaveBeenCalledWith({ org: ORG, consumer: ID, requestId: 'request-1' }, false, ADMIN)
  })

  it('shows a secret once, with what now stands, and none when nothing was issued', async () => {
    expect(await actions.issueConsumerAction(null, consumerForm())).toMatchObject({ credential: `${ID}.secret`, standing: { org: ORG, name: 'Nora Shop' } })
    operator.standingOf.mockResolvedValueOnce(null)
    expect(await actions.issueConsumerAction(null, consumerForm())).toMatchObject({ credential: `${ID}.secret`, answer: { ok: true } })
    operator.issueConsumer.mockResolvedValueOnce(null)
    const failed = await actions.issueConsumerAction(null, consumerForm())
    expect(failed.credential).toBeUndefined()
    expect(failed.answer?.ok).toBe(false)
  })

  it('answers a refusal of the database in words', async () => {
    operator.standingOf.mockResolvedValueOnce('unknown-org')
    expect((await actions.showVaultAction(null, form({ org: ORG }))).answer?.ok).toBe(false)
    operator.issueGrant.mockResolvedValueOnce('unknown')
    expect((await actions.issueGrantAction(null, grantForm())).answer?.ok).toBe(false)
    operator.revoke.mockResolvedValueOnce(null)
    expect((await actions.revokeVaultAction({ org: ORG, kind: 'consumer', id: ID })).answer?.ok).toBe(false)
    operator.tellCall.mockResolvedValueOnce('moved')
    expect((await actions.tellCallAction(null, toldForm('yes'))).ok).toBe(false)
  })
})
