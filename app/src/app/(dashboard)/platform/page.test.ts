import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * The platform page is a 404 to everyone but a platform administrator — an
 * organization's owner included, since every signup owns one (ADR-087).
 */

const ADMIN_ID = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f'
const OWNER_OF_AN_ORG = '00000000-0000-4000-8000-000000000001'
const NOT_FOUND = new Error('not found')

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }))

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/locale-server', () => ({ readLocale: async () => 'en' }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw NOT_FOUND
  },
}))

const { default: PlatformPage } = await import('./page')

beforeEach(() => {
  state.db = fakeDatabase()
  vi.stubEnv('PLATFORM_ADMIN_USER_IDS', ADMIN_ID)
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the platform page', () => {
  it('does not exist for an organization’s owner, a stranger, or anyone while no administrator is set', async () => {
    state.db.user = { id: OWNER_OF_AN_ORG }
    await expect(PlatformPage()).rejects.toBe(NOT_FOUND)
    state.db.user = null
    await expect(PlatformPage()).rejects.toBe(NOT_FOUND)
    vi.stubEnv('PLATFORM_ADMIN_USER_IDS', '')
    state.db.user = { id: ADMIN_ID }
    await expect(PlatformPage()).rejects.toBe(NOT_FOUND)
  })

  it('opens for a platform administrator, in the language they read', async () => {
    state.db.user = { id: ADMIN_ID }
    const page = await PlatformPage()
    expect(page.props).toMatchObject({ copy: { title: 'Platform' } })
  })
})
