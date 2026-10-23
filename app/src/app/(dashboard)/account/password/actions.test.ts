import { beforeEach, describe, expect, it, vi } from 'vitest'

import { authCalls, fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * Setting a password is the last step of a reset e-mail (ISSUES `BUG-9`). It runs
 * on the person's own session, so Supabase's own rules — a recent sign-in for a
 * "secure password change" — still apply; the service role would skip them.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }))

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))

const { setPassword } = await import('./actions')

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

beforeEach(() => {
  state.db = fakeDatabase()
})

describe('setPassword', () => {
  it('asks a stranger to sign in, and changes nothing', async () => {
    state.db.user = null
    expect(await setPassword(null, form({ password: 'a-long-pass', confirm: 'a-long-pass' }))).toEqual({ ok: false, key: 'err.signIn' })
    expect(authCalls(state.db, 'updateUser')).toEqual([])
  })

  it.each([
    [{ password: 'short', confirm: 'short' }, { ok: false, key: 'pw.err.length', params: { min: 8, max: 72 } }],
    [{ password: 'a-long-pass', confirm: 'a-long-pasS' }, { ok: false, key: 'pw.err.mismatch' }],
  ])('refuses a password it cannot use before asking Supabase: %j', async (fields, refusal) => {
    expect(await setPassword(null, form(fields))).toEqual(refusal)
    expect(authCalls(state.db, 'updateUser')).toEqual([])
  })

  it('changes it with the person’s own session, never the service role', async () => {
    expect(await setPassword(null, form({ password: 'a-long-pass', confirm: 'a-long-pass' }))).toEqual({ ok: true, key: 'pw.saved' })
    expect(state.db.calls).toEqual([{ client: 'user', fn: 'auth.updateUser', args: { password: 'a-long-pass' } }])
  })

  it.each([
    [{ code: 'same_password', message: 'New password should be different from the old password.' }, 'pw.err.same'],
    [{ code: 'reauthentication_needed', message: 'Password update requires reauthentication.' }, 'pw.err.reauth'],
  ])('says what Supabase refused, by its code: %j', async (error, key) => {
    state.db.auth.updateUser = { data: { user: null }, error }
    expect(await setPassword(null, form({ password: 'a-long-pass', confirm: 'a-long-pass' }))).toEqual({ ok: false, key })
  })
})
