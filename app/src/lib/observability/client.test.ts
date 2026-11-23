import { beforeEach, describe, expect, it, vi } from 'vitest'

const sdk = vi.hoisted(() => ({ init: vi.fn(), captureException: vi.fn() }))
vi.mock('@sentry/nextjs', () => sdk)

const OPTIONS = { dsn: 'https://0123456789abcdef@errors.example.com/7' }

/** A fresh copy of the module, so each test starts with reporting off. */
async function freshClient(): Promise<typeof import('./client')> {
  vi.resetModules()
  return import('./client')
}

/** Lets the SDK's dynamic import and its `then` run. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe("the browser's reporting", () => {
  beforeEach(() => {
    sdk.init.mockClear()
    sdk.captureException.mockClear()
  })

  it('reports nothing, and loads nothing, until it is started', async () => {
    const client = await freshClient()
    client.reportClientError(new Error('boom'))
    await settle()
    expect(sdk.captureException).not.toHaveBeenCalled()
    expect(sdk.init).not.toHaveBeenCalled()
  })

  it('starts once with the options it was given, and reports what a boundary caught', async () => {
    const client = await freshClient()
    client.startClientReporting(OPTIONS)
    client.startClientReporting(OPTIONS)
    const error = new Error('boom')
    client.reportClientError(error)
    await settle()
    expect(sdk.init).toHaveBeenCalledTimes(1)
    expect(sdk.init).toHaveBeenCalledWith(OPTIONS)
    expect(sdk.captureException).toHaveBeenCalledWith(error)
  })

  it('does not report a page from an earlier build', async () => {
    const client = await freshClient()
    client.startClientReporting(OPTIONS)
    client.reportClientError(Object.assign(new Error('Loading chunk 9 failed.'), { name: 'ChunkLoadError' }))
    await settle()
    expect(sdk.captureException).not.toHaveBeenCalled()
  })
})
