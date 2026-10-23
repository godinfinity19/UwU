import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * Re-sealing every stored secret crosses every organization, so it belongs to
 * whoever operates the installation — never to a role, since every signup owns
 * an organization (ISSUES `SEC-40`). The allowlist is read from the real env
 * module; only the rotation itself is a stand-in.
 */

const ADMIN_ID = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f'
const OWNER_OF_AN_ORG = '00000000-0000-4000-8000-000000000001'

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, rotate: vi.fn() }))

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/crypto/rotate', () => ({ rotateEncryptedColumns: state.rotate }))

const { rotateEncryptionKeyAction } = await import('./actions')
const press = () => rotateEncryptionKeyAction(null, new FormData())

beforeEach(() => {
  state.db = fakeDatabase()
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
    expect(await press()).toEqual({ ok: false, key: 'set.rotate.err.notAdmin' })
    expect(state.rotate).not.toHaveBeenCalled()
  })

  it('refuses everybody when no administrator is configured, and asks a stranger to sign in', async () => {
    vi.stubEnv('PLATFORM_ADMIN_USER_IDS', '')
    state.db.user = { id: ADMIN_ID }
    expect(await press()).toEqual({ ok: false, key: 'set.rotate.err.notAdmin' })
    state.db.user = null
    expect(await press()).toEqual({ ok: false, key: 'err.signIn' })
    expect(state.rotate).not.toHaveBeenCalled()
  })

  it('runs for a platform administrator and says the last step is still theirs', async () => {
    state.db.user = { id: ADMIN_ID }
    expect(await press()).toEqual({ ok: true, key: 'set.rotate.done.previous', params: { rewritten: 3, scanned: 4, key: 'k2' } })
    expect(state.rotate).toHaveBeenCalledOnce()
  })

  it('reports a partial pass as a failure, with the count', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    state.db.user = { id: ADMIN_ID }
    state.rotate.mockResolvedValue({ scanned: 4, rewritten: 2, alreadyCurrent: 0, failures: [{ table: 'org_secrets', id: 'x' }], activeKeyId: 'k2', previousKeyConfigured: true })
    expect(await press()).toEqual({ ok: false, key: 'set.rotate.partial', params: { rewritten: 2, failed: 1 } })
  })
})
