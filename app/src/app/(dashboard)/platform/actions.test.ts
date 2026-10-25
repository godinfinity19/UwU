import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isolate } from '@/lib/text'
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * The installation's tools act on every organization at once, so they belong
 * to whoever operates the installation, never to a role: every signup owns an
 * organization (ISSUES `SEC-40`). The allowlist is read from the real env
 * module; only the rotation and the provider are stand-ins. The answers are
 * finished sentences (ADR-087), so the tests read them as the administrator
 * would.
 */

const ADMIN_ID = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f'
const OWNER_OF_AN_ORG = '00000000-0000-4000-8000-000000000001'

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  rotate: vi.fn(),
  probe: vi.fn(),
  builtWith: [] as unknown[],
  locale: 'en' as 'en' | 'ar',
}))

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/locale-server', () => ({ readLocale: async () => state.locale }))
vi.mock('@/lib/crypto/rotate', () => ({ rotateEncryptedColumns: state.rotate }))
vi.mock('@/lib/contabo/adapter', () => ({
  contaboHosting: (credentials: unknown) => {
    state.builtWith.push(credentials)
    return { probe: state.probe }
  },
}))

const { checkHostingProviderAction, rotateEncryptionKeyAction } = await import('./actions')
const press = () => rotateEncryptionKeyAction(null, new FormData())
const check = () => checkHostingProviderAction(null, new FormData())

const NOT_ADMIN = { ok: false, text: 'Only platform administrators can use this tool.' }
const SIGN_IN = { ok: false, text: 'Sign in again to use this tool.' }

beforeEach(() => {
  state.db = fakeDatabase()
  state.locale = 'en'
  state.rotate.mockReset()
  state.rotate.mockResolvedValue({ scanned: 4, rewritten: 3, alreadyCurrent: 1, failures: [], activeKeyId: 'k2', previousKeyConfigured: true })
  vi.stubEnv('PLATFORM_ADMIN_USER_IDS', ADMIN_ID.toUpperCase())
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('rotateEncryptionKeyAction', () => {
  it('refuses an organization’s owner — every account owns one', async () => {
    state.db.user = { id: OWNER_OF_AN_ORG }
    expect(await press()).toEqual(NOT_ADMIN)
    expect(state.rotate).not.toHaveBeenCalled()
  })

  it('refuses everybody when no administrator is configured, and asks a stranger to sign in', async () => {
    vi.stubEnv('PLATFORM_ADMIN_USER_IDS', '')
    state.db.user = { id: ADMIN_ID }
    expect(await press()).toEqual(NOT_ADMIN)
    state.db.user = null
    expect(await press()).toEqual(SIGN_IN)
    expect(state.rotate).not.toHaveBeenCalled()
  })

  it('runs for a platform administrator and says the last step is still theirs', async () => {
    state.db.user = { id: ADMIN_ID }
    expect(await press()).toEqual({
      ok: true,
      text: 'Re-sealed 3 of 4 values with key “k2”. Remove the previous key now: until you do, it still opens everything.',
    })
    expect(state.rotate).toHaveBeenCalledOnce()
  })

  it('reports a partial pass as a failure, with the counts', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    state.db.user = { id: ADMIN_ID }
    state.rotate.mockResolvedValue({ scanned: 4, rewritten: 2, alreadyCurrent: 0, failures: [{ table: 'org_secrets', id: 'x' }], activeKeyId: 'k2', previousKeyConfigured: true })
    const answer = await press()
    expect(answer.ok).toBe(false)
    expect(answer.text).toMatch(/^Re-sealed 2\. 1 could not be opened/)
  })

  it('answers in the administrator’s language', async () => {
    state.db.user = { id: ADMIN_ID }
    state.locale = 'ar'
    state.rotate.mockResolvedValue({ scanned: 4, rewritten: 0, alreadyCurrent: 4, failures: [], activeKeyId: 'k2', previousKeyConfigured: false })
    expect(await press()).toEqual({ ok: true, text: 'لا شيء لإعادة ختمه: كل القيم (4) تستخدم المفتاح «k2» أصلًا.' })
  })
})

describe('checkHostingProviderAction', () => {
  const CONTABO = { CONTABO_CLIENT_ID: 'cid', CONTABO_CLIENT_SECRET: 'secret', CONTABO_API_USER: 'ops@example.com', CONTABO_API_PASSWORD: 'pw' }
  const setContabo = (values: Partial<typeof CONTABO>) => {
    for (const [name, value] of Object.entries({ ...Object.fromEntries(Object.keys(CONTABO).map((k) => [k, ''])), ...values })) vi.stubEnv(name, value)
  }

  beforeEach(() => {
    state.probe.mockReset()
    state.builtWith = []
  })

  it('refuses everybody but a platform administrator, before reading a credential', async () => {
    setContabo(CONTABO)
    state.db.user = { id: OWNER_OF_AN_ORG }
    expect(await check()).toEqual(NOT_ADMIN)
    state.db.user = null
    expect(await check()).toEqual(SIGN_IN)
    expect(state.builtWith).toEqual([])
    expect(state.probe).not.toHaveBeenCalled()
  })

  it('names the secrets that are missing instead of calling the provider with half of them', async () => {
    state.db.user = { id: ADMIN_ID }
    setContabo({ CONTABO_CLIENT_ID: 'cid', CONTABO_API_USER: 'ops@example.com' })
    expect(await check()).toEqual({ ok: false, text: `Not set yet: ${isolate('CONTABO_CLIENT_SECRET · CONTABO_API_PASSWORD')}.` })
    expect(state.probe).not.toHaveBeenCalled()
  })

  it('checks with the four secrets and says how many servers the account holds, in the plural the language wants', async () => {
    state.db.user = { id: ADMIN_ID }
    setContabo(CONTABO)
    state.probe.mockResolvedValue({ ok: true, value: { servers: 2 } })
    expect(await check()).toEqual({ ok: true, text: 'Contabo accepted the credentials. The account holds 2 servers.' })
    expect(state.builtWith).toEqual([{ clientId: 'cid', clientSecret: 'secret', apiUser: 'ops@example.com', apiPassword: 'pw' }])
    state.locale = 'ar'
    expect(await check()).toEqual({ ok: true, text: 'قبلت Contabo بيانات الدخول. في الحساب خادمان.' })
    state.probe.mockResolvedValue({ ok: true, value: { servers: 0 } })
    expect(await check()).toEqual({ ok: true, text: 'قبلت Contabo بيانات الدخول. لا خوادم في الحساب بعد.' })
  })

  it('says what the provider refused, in words the administrator can act on', async () => {
    state.db.user = { id: ADMIN_ID }
    setContabo(CONTABO)
    state.probe.mockResolvedValue({ ok: false, error: { kind: 'unauthorized' } })
    expect((await check()).text).toMatch(/^Contabo refused the credentials\./)
    state.probe.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } })
    expect(await check()).toEqual({ ok: false, text: `Could not reach Contabo: ${isolate('fetch failed')}` })
    state.probe.mockResolvedValue({ ok: false, error: { kind: 'rejected', status: 503, detail: '' } })
    expect(await check()).toEqual({ ok: false, text: `Contabo did not confirm the connection. It said: ${isolate('HTTP 503')}` })
  })
})
