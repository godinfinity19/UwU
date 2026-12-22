import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TROUBLE_QUIET_MS } from './quiet'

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

describe('a failure a page handled and a person felt (ADR-169)', () => {
  beforeEach(() => {
    sdk.init.mockClear()
    sdk.captureException.mockClear()
  })

  it('tells nothing, and loads nothing, until reporting is started', async () => {
    const client = await freshClient()
    client.reportTrouble('publish.send', new TypeError('Failed to fetch'))
    await settle()
    expect(sdk.captureException).not.toHaveBeenCalled()
    expect(sdk.init).not.toHaveBeenCalled()
  })

  it('tells it with where it happened and its facts, grouped by where and by what was thrown', async () => {
    const client = await freshClient()
    client.startClientReporting(OPTIONS)
    const error = new TypeError('Failed to fetch')
    client.reportTrouble('publish.send', error, { tries: 3, online: true })
    await settle()
    expect(sdk.captureException).toHaveBeenCalledWith(error, {
      level: 'error',
      tags: { where: 'publish.send' },
      extra: { tries: 3, online: true },
      fingerprint: ['trouble', 'publish.send', 'TypeError'],
    })
  })

  it("tells a follow's trouble as a warning: the follow reads again by itself", async () => {
    const client = await freshClient()
    client.startClientReporting(OPTIONS)
    client.reportTrouble('clips.follow', new Error('clips.err.engine'), { streak: 3 })
    await settle()
    expect(sdk.captureException).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ level: 'warning', tags: { where: 'clips.follow' } }))
  })

  it("tells an erasure that got no answer as an error: it may have run in part", async () => {
    const client = await freshClient()
    client.startClientReporting(OPTIONS)
    client.reportTrouble('platform.unanswered', new TypeError('Failed to fetch'), { step: 'erase' })
    await settle()
    expect(sdk.captureException).toHaveBeenCalledWith(
      expect.any(TypeError),
      expect.objectContaining({ level: 'error', tags: { where: 'platform.unanswered' }, extra: { step: 'erase' } }),
    )
  })

  it('tells one kind of trouble once in ten minutes, and another kind at once, and then how many it kept quiet', async () => {
    const client = await freshClient()
    client.startClientReporting(OPTIONS)
    const at = 1_000_000
    client.reportTrouble('clips.follow', new TypeError('Failed to fetch'), {}, at)
    client.reportTrouble('clips.follow', new TypeError('Load failed'), {}, at + 60_000)
    client.reportTrouble('clips.follow', new Error('clips.err.engine'), {}, at + 60_000)
    client.reportTrouble('publish.send', new TypeError('Failed to fetch'), {}, at + 60_000)
    await settle()
    expect(sdk.captureException).toHaveBeenCalledTimes(3)

    client.reportTrouble('clips.follow', new TypeError('Failed to fetch'), { streak: 9 }, at + TROUBLE_QUIET_MS)
    await settle()
    expect(sdk.captureException).toHaveBeenCalledTimes(4)
    expect(sdk.captureException).toHaveBeenLastCalledWith(expect.any(TypeError), expect.objectContaining({ extra: { streak: 9, quieted: 1 } }))
  })

  it('does not tell of a page from an earlier build: only a reload cures it', async () => {
    const client = await freshClient()
    client.startClientReporting(OPTIONS)
    client.reportTrouble('publish.send', Object.assign(new Error('Loading chunk 9 failed.'), { name: 'ChunkLoadError' }))
    await settle()
    expect(sdk.captureException).not.toHaveBeenCalled()
  })
})
