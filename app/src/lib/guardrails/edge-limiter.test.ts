import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The shared limiters at their boundary: the binding a Worker has is handed back, a Worker that lacks one says which,
 * and off the Worker nothing is missing.
 */

const state = vi.hoisted(() => ({ env: null as Record<string, unknown> | null, told: [] as unknown[][] }))

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }))
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => {
    if (!state.env) throw new Error('not running on a Worker')
    return { env: state.env }
  },
}))

const { AUTH_LIMITER, ENGINE_LIMITER, sharedLimiter } = await import('./edge-limiter')

const limiter = { limit: async () => ({ success: true }) }

describe('sharedLimiter', () => {
  beforeEach(() => {
    state.env = null
    state.told = []
  })

  it('is nothing off the Worker, where no binding is missing', () => {
    expect(sharedLimiter(AUTH_LIMITER)).toBeUndefined()
    expect(state.told).toEqual([])
  })

  it('is the binding the Worker has', () => {
    state.env = { [AUTH_LIMITER]: limiter }
    expect(sharedLimiter(AUTH_LIMITER)).toBe(limiter)
    expect(state.told).toEqual([])
  })

  it('tells of each binding a Worker is deployed without, by its name', () => {
    state.env = {}
    expect(sharedLimiter(AUTH_LIMITER)).toBeUndefined()
    expect(sharedLimiter(ENGINE_LIMITER)).toBeUndefined()
    expect(state.told).toEqual([
      ['worker.binding', expect.stringContaining(AUTH_LIMITER), 'error', { binding: AUTH_LIMITER, why: 'missing' }],
      ['worker.binding', expect.stringContaining(ENGINE_LIMITER), 'error', { binding: ENGINE_LIMITER, why: 'missing' }],
    ])
  })
})
