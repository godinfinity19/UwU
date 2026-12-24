import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * The hand-over of the site's settings, at its door: who may press, how fresh the sign-in must be, that it happens once,
 * and that nothing it says or logs carries a name or a value.
 */

const ADMIN = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f'
const OWNER_OF_AN_ORG = '00000000-0000-4000-8000-000000000001'
const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '22222222-2222-4222-8222-222222222222'
const KEY = 'handover.sealed_settings'
const VAULT = 'the-vault-value-of-this-test'

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  claims: vi.fn(),
  locale: 'en' as 'en' | 'ar',
  org: '',
  told: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => {
    const client = fakeClient(state.db, 'user')
    return { ...client, auth: { ...client.auth, getClaims: state.claims } }
  },
}))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))
vi.mock('@/lib/locale-server', () => ({ readLocale: async () => state.locale }))
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: state.org }) }))
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: state.told }))

const { handOverSettingsAction } = await import('./actions')
const press = () => handOverSettingsAction(null, new FormData())

const signedIn = (minutesAgo: number) =>
  state.claims.mockResolvedValue({ data: { claims: { sub: ADMIN, amr: [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) - minutesAgo * 60 }] } }, error: null })
const rows = () => state.db.tables.org_secrets ?? []
let lines: string[] = []

beforeEach(() => {
  state.db = fakeDatabase()
  state.db.unique = { org_secrets: ['org_id', 'key'] }
  state.db.user = { id: ADMIN }
  state.org = ORG
  state.locale = 'en'
  state.claims.mockReset()
  state.told.mockReset()
  signedIn(2)
  vi.stubEnv('PLATFORM_ADMIN_USER_IDS', ADMIN)
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', VAULT)
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'never-handed')
  lines = []
  for (const level of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((...args) => lines.push(args.join(' ')))
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  expect(state.told).not.toHaveBeenCalled()
})

describe('handing over the settings', () => {
  it('keeps one sealed row for the pressing owner’s organization and says how many', async () => {
    const answer = await press()

    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toMatchObject({ org_id: ORG, key: KEY, meta: { by: ADMIN } })
    const text = JSON.parse(String(rows()[0]!.value_ciphertext)) as { lock: string; sealed: Record<string, string>; absent: string[] }
    expect(text.lock).toBe('e711133691281e50f865254b97dd96b7f1900e0154c2dab51482e0ae825b2098')
    expect(Object.keys(text.sealed)).toEqual(expect.arrayContaining(['TOKEN_ENCRYPTION_KEY', 'PLATFORM_ADMIN_USER_IDS']))
    expect(text.sealed).not.toHaveProperty('SUPABASE_SERVICE_ROLE_KEY')

    const handed = Object.keys(text.sealed).length
    const known = handed + text.absent.length
    expect(answer).toEqual({ ok: true, done: true, text: `Done. ${handed} of ${known} settings were sealed for the new server.` })
    expect(state.db.queries.find((query) => query.op === 'insert')?.client).toBe('admin')
  })

  it('says it in Arabic to an Arabic reader', async () => {
    state.locale = 'ar'
    expect((await press()).text).toMatch(/^تمّ\./)
  })

  it('logs that it happened and never a name or a value', async () => {
    const answer = await press()
    const said = [...lines, answer.text].join('\n')
    expect(lines.length).toBeGreaterThan(0)
    expect(said).not.toMatch(/TOKEN_|PLATFORM_|SUPABASE|org_secrets|handover\.sealed/)
    expect(said).not.toContain(VAULT)
    expect(said).not.toContain(ADMIN)
  })

  it.each([
    ['a stranger', null],
    ['an organization’s owner', { id: OWNER_OF_AN_ORG }],
  ])('refuses %s', async (_, user) => {
    state.db.user = user
    expect((await press()).ok).toBe(false)
    expect(rows()).toEqual([])
    expect(state.claims).not.toHaveBeenCalled()
  })

  it.each([
    ['older than ten minutes', () => signedIn(11)],
    ['dated ahead of the clock', () => signedIn(-2)],
    ['without an amr', () => state.claims.mockResolvedValue({ data: { claims: { sub: ADMIN } }, error: null })],
    ['not verified', () => state.claims.mockResolvedValue({ data: null, error: { message: 'bad signature' } })],
  ])('refuses a sign-in %s, and says how to make a new one', async (_, arrange) => {
    arrange()
    expect(await press()).toEqual({ ok: false, done: false, text: 'This needs a sign-in from the last ten minutes. Sign out, sign in again, then press within ten minutes.' })
    expect(rows()).toEqual([])
  })

  it('happens once: a second press is refused and the first row stays', async () => {
    await press()
    const first = rows()[0]!.value_ciphertext
    const second = await press()
    expect(second).toEqual({ ok: false, done: true, text: 'This was already done. It happens once, and nothing was changed.' })
    expect(rows()).toHaveLength(1)
    expect(rows()[0]!.value_ciphertext).toBe(first)
  })

  it('refuses another administrator in another organization once a row is there', async () => {
    state.db.tables.org_secrets = [{ org_id: OTHER_ORG, key: KEY, value_ciphertext: 'first' }]
    expect(await press()).toMatchObject({ ok: false, done: true })
    expect(rows()).toHaveLength(1)
  })

  it('takes another row of the vault for what it is, not for the mark', async () => {
    state.db.tables.org_secrets = [{ org_id: ORG, key: 'gemini_api_key', value_ciphertext: 'x' }]
    expect((await press()).ok).toBe(true)
  })

  it('is refused by the database’s unique key when the row appeared between the look and the write', async () => {
    state.db.beforeWrite = () => (state.db.tables.org_secrets = [{ org_id: ORG, key: KEY, value_ciphertext: 'theirs' }])
    expect(await press()).toMatchObject({ ok: false, done: true })
    expect(rows()).toEqual([{ org_id: ORG, key: KEY, value_ciphertext: 'theirs' }])
  })

  it('hands nothing over without the vault key', async () => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', '')
    expect(await press()).toEqual({ ok: false, done: false, text: 'Nothing was handed over: the key that opens the stored secrets is not set here.' })
    expect(rows()).toEqual([])
  })

  it('refuses a setting too long to be sealed, and hands nothing over', async () => {
    vi.stubEnv('DOOR_TRIALS', 'x'.repeat(447))
    expect(await press()).toMatchObject({ ok: false, done: false, text: expect.stringContaining('too long') })
    expect(rows()).toEqual([])
  })

  it.each(['org_secrets:select', 'org_secrets:insert'])('says it failed when %s fails, without the database’s words', async (failing) => {
    state.db.failures[failing] = { code: '08006', message: `connection lost near ${VAULT}` }
    const answer = await press()
    expect(answer).toMatchObject({ ok: false, done: false, text: expect.stringContaining('could not be saved') })
    expect(lines.join('\n')).not.toContain(VAULT)
    expect(rows()).toEqual([])
  })

  it('answers a failure, and tells nobody else, when something throws on the way', async () => {
    state.claims.mockRejectedValue(new Error(`thrown with ${VAULT}`))
    expect(await press()).toMatchObject({ ok: false, done: false })
    expect(lines.join('\n')).not.toContain(VAULT)
  })
})
