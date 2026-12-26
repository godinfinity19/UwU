import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The gate every action stands behind (`session.ts`): an organization that cannot be read lets nobody through. */

const state = vi.hoisted(() => ({ activeOrg: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u-1' } } }) } }),
}))
vi.mock('@/lib/org/active', () => ({ getActiveOrg: state.activeOrg }))

const { session } = await import('./session')

// braces: a function a hook returns is run again as its teardown
beforeEach(() => {
  state.activeOrg.mockReset()
})

describe('session', () => {
  it('answers a member of the active organization with it', async () => {
    state.activeOrg.mockResolvedValue({ orgId: 'o-1', role: 'viewer' })

    await expect(session()).resolves.toMatchObject({ orgId: 'o-1', userId: 'u-1' })
  })

  it.each([undefined, 'workflows.manage'] as const)('refuses when the active organization cannot be read (%s)', async (capability) => {
    state.activeOrg.mockRejectedValue(new Error('memberships: connection failure'))

    await expect(session(capability)).resolves.toEqual({ ok: false, key: 'err.signIn' })
  })
})
