import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * The platform page is a 404 to everyone but a platform administrator — an
 * organization's owner included, since every signup owns one (ADR-087).
 */

const ADMIN_ID = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f'
const OWNER_OF_AN_ORG = '00000000-0000-4000-8000-000000000001'
const NOT_FOUND = new Error('not found')

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, reviews: vi.fn(), stops: vi.fn(), waiting: vi.fn() }))

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/locale-server', () => ({ readLocale: async () => 'en' }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw NOT_FOUND
  },
}))

vi.mock('@/lib/ops/review', () => ({ reviewsWaiting: state.reviews, STARTS_MAX: 500 }))
vi.mock('@/lib/vault-functions/operator', () => ({ waitingCalls: state.waiting }))
vi.mock('@/lib/ops/stops', () => ({ stopsWaiting: state.stops }))

const { default: PlatformPage } = await import('./page')

beforeEach(() => {
  state.db = fakeDatabase()
  state.reviews.mockReset()
  state.reviews.mockResolvedValue([])
  state.stops.mockReset()
  state.stops.mockResolvedValue([])
  state.waiting.mockReset()
  state.waiting.mockResolvedValue([])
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

  it('reads the servers that wait only while servers are handed over at all, and only for an administrator', async () => {
    state.db.user = { id: ADMIN_ID }
    expect((await PlatformPage()).props).toMatchObject({ reviews: null, stops: null })
    expect(state.reviews).not.toHaveBeenCalled()
    expect(state.stops).not.toHaveBeenCalled()
    vi.stubEnv('OPS_START_FENCE', '1')
    expect((await PlatformPage()).props).toMatchObject({ reviews: [], stops: [] })
    state.db.user = { id: OWNER_OF_AN_ORG }
    state.reviews.mockClear()
    state.stops.mockClear()
    await expect(PlatformPage()).rejects.toBe(NOT_FOUND)
    expect(state.reviews).not.toHaveBeenCalled()
    expect(state.stops).not.toHaveBeenCalled()
  })

  it('opens with a sentence in the place of what it could not read, and the other card and tools beside it', async () => {
    state.db.user = { id: ADMIN_ID }
    vi.stubEnv('OPS_START_FENCE', '1')
    const unread = { unread: expect.stringMatching(/could not be read/) }
    state.reviews.mockResolvedValueOnce({ ok: false, key: 'err.unexpected' })
    expect((await PlatformPage()).props).toMatchObject({ reviews: unread, stops: [] })
    state.stops.mockResolvedValueOnce({ ok: false, key: 'err.unexpected' })
    expect((await PlatformPage()).props).toMatchObject({ reviews: [], stops: unread })
  })

  it('shows Vault only while its door is open, and says when the waiting calls could not be read', async () => {
    state.db.user = { id: ADMIN_ID }
    expect((await PlatformPage()).props).toMatchObject({ vault: null })
    expect(state.waiting).not.toHaveBeenCalled()
    vi.stubEnv('VAULT_CALL_DOOR', '1')
    expect((await PlatformPage()).props).toMatchObject({ vault: { waiting: [], functions: ['vault://media/analyze'] } })
    state.waiting.mockResolvedValueOnce(null)
    expect((await PlatformPage()).props).toMatchObject({ vault: { waiting: { unread: expect.stringMatching(/could not be read/) } } })
    state.db.user = { id: OWNER_OF_AN_ORG }
    state.waiting.mockClear()
    await expect(PlatformPage()).rejects.toBe(NOT_FOUND)
    expect(state.waiting).not.toHaveBeenCalled()
  })
})
