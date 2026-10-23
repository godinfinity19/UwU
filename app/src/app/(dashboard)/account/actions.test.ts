import { beforeEach, describe, expect, it, vi } from 'vitest'

import { isolate } from '@/lib/text'
import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase'

/**
 * Saving your own profile writes with the service role — the only reason that is
 * safe is that the row is chosen by the SESSION's user id, never by anything the
 * form sent. These tests seed a second person's profile next to the first, so a
 * write that followed the form instead would show.
 */

const ME = '00000000-0000-4000-8000-000000000001'
const SOMEONE_ELSE = '00000000-0000-4000-8000-000000000002'

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, revalidated: [] as string[] }))

vi.mock('next/cache', () => ({ revalidatePath: (path: string) => void state.revalidated.push(path) }))
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))

const { saveAccount } = await import('./actions')

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const profile = (userId: string, overrides: Row = {}): Row => ({
  user_id: userId,
  full_name: 'Before',
  display_name: 'Before',
  handle: `handle_${userId.slice(-1)}`,
  avatar_url: null,
  ...overrides,
})

const mine = (): Row | undefined => state.db.tables.profiles?.find((row) => row.user_id === ME)
const theirs = (): Row | undefined => state.db.tables.profiles?.find((row) => row.user_id === SOMEONE_ELSE)

beforeEach(() => {
  state.db = fakeDatabase()
  state.db.user = { id: ME }
  state.db.tables.profiles = [profile(ME), profile(SOMEONE_ELSE)]
  state.revalidated = []
})

describe('saveAccount', () => {
  it('asks a stranger to sign in, and writes nothing', async () => {
    state.db.user = null
    expect(await saveAccount(form({ fullName: 'Mona Adel' }))).toEqual({ ok: false, key: 'err.signIn' })
    expect(queriesBy(state.db, 'admin')).toEqual([])
  })

  it.each([
    [{ fullName: 'M' }, 'acct.err.name'],
    [{ fullName: 'Mona Adel', handle: 'has spaces' }, 'acct.err.handle'],
    [{ fullName: 'Mona Adel', handle: 'ab' }, 'acct.err.handle'],
    [{ fullName: 'Mona Adel', handle: '_leading' }, 'acct.err.handle'],
    [{ fullName: 'Mona Adel', avatarUrl: 'http://img.example.com/me.png' }, 'acct.err.avatar'],
    [{ fullName: 'Mona Adel', avatarUrl: 'javascript:alert(1)' }, 'acct.err.avatar'],
    [{ fullName: 'Mona Adel', avatarUrl: 'data:image/png;base64,AAAA' }, 'acct.err.avatar'],
  ])('names the field it cannot use, before writing: %j', async (fields, key) => {
    expect(await saveAccount(form(fields))).toEqual({ ok: false, key })
    expect(queriesBy(state.db, 'admin')).toEqual([])
  })

  it('saves the session user’s own profile — never the one a form names', async () => {
    const result = await saveAccount(
      form({ fullName: '  Mona Adel ', handle: 'Nile_Bakery', avatarUrl: 'https://img.example.com/me.png', user_id: SOMEONE_ELSE, userId: SOMEONE_ELSE }),
    )
    expect(result).toEqual({ ok: true, key: 'acct.saved' })
    const [write] = queriesBy(state.db, 'admin')
    expect(write).toMatchObject({ table: 'profiles', op: 'update', filters: [['user_id', 'eq', ME]] })
    expect(mine()).toMatchObject({ full_name: 'Mona Adel', display_name: 'Mona Adel', handle: 'nile_bakery', avatar_url: 'https://img.example.com/me.png' })
    expect(theirs()).toEqual(profile(SOMEONE_ELSE))
    expect(state.revalidated).toEqual(['/'])
  })

  it('clears the handle and the picture when they are left blank', async () => {
    state.db.tables.profiles = [profile(ME, { handle: 'old_handle', avatar_url: 'https://img.example.com/old.png' })]
    await saveAccount(form({ fullName: 'Mona Adel', handle: ' ', avatarUrl: '' }))
    expect(mine()).toMatchObject({ handle: null, avatar_url: null })
  })

  it('says a handle is taken when the unique index refuses it', async () => {
    state.db.failures['profiles:update'] = { code: '23505', message: 'duplicate key value violates unique constraint "profiles_handle_key"' }
    expect(await saveAccount(form({ fullName: 'Mona Adel', handle: 'handle_2' }))).toEqual({ ok: false, key: 'acct.err.handleTaken' })
  })

  it('passes any other database refusal on as one isolated line', async () => {
    state.db.failures['profiles:update'] = { code: 'XX000', message: 'connection reset\nat pooler' }
    expect(await saveAccount(form({ fullName: 'Mona Adel' }))).toEqual({
      ok: false,
      key: 'err.saveFailed',
      params: { detail: isolate('connection reset') },
    })
    expect(state.revalidated).toEqual([])
  })
})
