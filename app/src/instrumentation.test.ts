import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { init } = vi.hoisted(() => ({ init: vi.fn() }))
vi.mock('@sentry/nextjs', async (original) => ({ ...(await original<object>()), init }))

import { register } from './instrumentation'

const DSN = 'https://0123456789abcdef0123456789abcdef@errors.example.com/7'

beforeEach(() => {
  vi.stubEnv('SENTRY_DSN', DSN)
  vi.stubEnv('SENTRY_ENVIRONMENT', 'production')
  vi.stubEnv('NEXT_PUBLIC_BUILD_SHA', 'a360b22f')
})
afterEach(() => {
  vi.unstubAllEnvs()
  init.mockReset()
})

describe('the start of the error tracker', () => {
  it('is left to the Worker’s own wrapper on the Worker', async () => {
    vi.stubEnv('UWU_SERVED_BY', undefined)
    for (const runtime of ['nodejs', 'edge']) {
      vi.stubEnv('NEXT_RUNTIME', runtime)
      await register()
    }
    expect(init).not.toHaveBeenCalled()
  })

  it('costs the Worker nothing: the settings and the SDK are not even loaded there', async () => {
    vi.stubEnv('UWU_SERVED_BY', undefined)
    vi.resetModules()
    vi.doMock('@/lib/env', () => {
      throw new Error('the settings were loaded')
    })
    const hook = await import('./instrumentation')
    await expect(hook.register()).resolves.toBeUndefined()
    vi.doUnmock('@/lib/env')
  })

  it('happens on our own server for the app and for the middleware, each once and with the same options', async () => {
    vi.stubEnv('UWU_SERVED_BY', 'ovh')
    vi.stubEnv('NEXT_RUNTIME', 'nodejs')
    await register()
    vi.stubEnv('NEXT_RUNTIME', 'edge')
    await register()
    expect(init).toHaveBeenCalledTimes(2)
    const [[app], [middleware]] = init.mock.calls as [
      [Record<string, unknown>],
      [Record<string, unknown>],
    ]
    expect(app).toMatchObject(middleware)
    expect(middleware).toMatchObject({ dsn: DSN, environment: 'production', release: 'a360b22f' })
  })

  it('is no start without an address to send to', async () => {
    vi.stubEnv('UWU_SERVED_BY', 'ovh')
    vi.stubEnv('SENTRY_DSN', '')
    for (const runtime of ['nodejs', 'edge']) {
      vi.stubEnv('NEXT_RUNTIME', runtime)
      await register()
    }
    expect(init).not.toHaveBeenCalled()
  })
})
