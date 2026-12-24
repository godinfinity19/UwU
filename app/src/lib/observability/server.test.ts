import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TROUBLE_QUIET_MS } from './quiet'

const sdk = vi.hoisted(() => ({ captureMessage: vi.fn(), captureException: vi.fn() }))
vi.mock('@sentry/nextjs', () => sdk)

/**
 * A failure the server handled is told to the error tracker once in ten minutes for each kind, as a page's is
 * (ADR-169, W-247): a Supabase outage leaves one unanswered write in every request that writes, and told once each it
 * would spend the tracker's quota in minutes. The log keeps every line; the next event told says how many were quiet.
 */

/** A fresh copy of the module, so each test starts as an isolate that has told nothing. */
async function freshServer(): Promise<typeof import('./server')> {
  vi.resetModules()
  return import('./server')
}

const AT = 1_000_000
const UNANSWERED = '[supabase] PATCH /rest/v1/publications was sent once and no answer came (fetch failed): it may have been carried out'
const REFUSED = 'a clip was not sent to instagram: limit: Application request limit reached'

describe("the server's trouble, told to the tracker", () => {
  beforeEach(() => {
    sdk.captureMessage.mockReset()
    sdk.captureException.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('tells one kind once in ten minutes, and the next one told says how many were kept quiet', async () => {
    const server = await freshServer()
    for (let n = 0; n < 40; n += 1) server.reportServerTrouble('supabase.unanswered', UNANSWERED, 'warning', { method: 'PATCH' }, { now: AT + n * 1_000 })
    expect(sdk.captureMessage).toHaveBeenCalledTimes(1)
    expect(sdk.captureMessage).toHaveBeenLastCalledWith(UNANSWERED, {
      level: 'warning',
      tags: { where: 'supabase.unanswered', method: 'PATCH' },
      fingerprint: ['trouble', 'supabase.unanswered', 'PATCH'],
    })

    server.reportServerTrouble('supabase.unanswered', UNANSWERED, 'warning', { method: 'PATCH' }, { now: AT + TROUBLE_QUIET_MS })
    expect(sdk.captureMessage).toHaveBeenCalledTimes(2)
    expect(sdk.captureMessage).toHaveBeenLastCalledWith(UNANSWERED, expect.objectContaining({ extra: { quieted: 39 } }))
  })

  it('tells what its caller hears of only once every time, and leaves the kind’s ten minutes as they were', async () => {
    const server = await freshServer()
    const missing = (host: string, options: { everyTime?: true; now: number }) =>
      server.reportServerTrouble('ops.agent', `[ops.agent] no agent ever came in from ${host}`, 'error', { why: 'missing' }, options)
    for (const [n, host] of ['a', 'b', 'c'].entries()) missing(host, { everyTime: true, now: AT + n * 60_000 })
    expect(sdk.captureMessage.mock.calls.map(([line]) => line)).toEqual(['a', 'b', 'c'].map((host) => `[ops.agent] no agent ever came in from ${host}`))

    missing('d', { now: AT + 180_000 })
    missing('e', { now: AT + 240_000 })
    expect(sdk.captureMessage).toHaveBeenCalledTimes(4)
  })

  it('tells another kind at once: another site, or the same site with other tags', async () => {
    const server = await freshServer()
    server.reportServerTrouble('supabase.unanswered', UNANSWERED, 'warning', { method: 'PATCH' }, { now: AT })
    server.reportServerTrouble('supabase.unanswered', UNANSWERED, 'warning', { method: 'POST' }, { now: AT + 1 })
    server.reportServerTrouble('publish.refused', REFUSED, 'warning', { platform: 'instagram', kind: 'limit' }, { now: AT + 2 })
    server.reportServerTrouble('publish.refused', REFUSED, 'warning', { platform: 'youtube', kind: 'limit' }, { now: AT + 3 })
    server.reportServerTrouble('ops.hosting', '[ops.hosting] the door stays closed', 'error', {}, { now: AT + 4 })
    expect(sdk.captureMessage).toHaveBeenCalledTimes(5)
  })

  it('keeps quiet only what the tracker groups as one issue, however its tags would read joined', async () => {
    const server = await freshServer()
    server.reportServerTrouble('source.stretch', 'a section was not fetched', 'error', { kind: 'unreachable 507' }, { now: AT })
    server.reportServerTrouble('source.stretch', 'a section was not fetched', 'error', { kind: 'unreachable', status: '507' }, { now: AT + 1 })
    expect(sdk.captureMessage).toHaveBeenCalledTimes(2)
  })

  it('writes the line to the server\'s log every time, an error as an error and a warning as a warning, told or quiet', async () => {
    const server = await freshServer()
    for (let n = 0; n < 3; n += 1) server.reportServerTrouble('supabase.unanswered', UNANSWERED, 'warning', { method: 'PATCH' }, { now: AT + n })
    server.reportServerTrouble('ops.hosting', '[ops.hosting] the door stays closed', 'error', {}, { now: AT })
    expect(vi.mocked(console.warn).mock.calls).toEqual([[UNANSWERED], [UNANSWERED], [UNANSWERED]])
    expect(vi.mocked(console.error).mock.calls).toEqual([['[ops.hosting] the door stays closed']])
    expect(sdk.captureMessage).toHaveBeenCalledTimes(2)
  })

  it('keeps the stack of what was thrown: in the log beside its line, and at the tracker under the trouble\'s own issue', async () => {
    const server = await freshServer()
    const thrown = new TypeError("Cannot read properties of undefined (reading 'id')")
    server.reportServerTrouble('minute.failed', '[health] the plan broke', 'error', { lane: 'health' }, { cause: thrown, now: AT })
    expect(vi.mocked(console.error).mock.calls).toEqual([['[health] the plan broke', thrown]])
    expect(sdk.captureMessage).not.toHaveBeenCalled()
    expect(sdk.captureException).toHaveBeenCalledExactlyOnceWith(thrown, {
      level: 'error',
      tags: { where: 'minute.failed', lane: 'health' },
      fingerprint: ['trouble', 'minute.failed', 'health'],
      extra: { line: '[health] the plan broke' },
    })
  })

  it('tells a database error thrown as it came by its code and its message, never the row its details quote', async () => {
    const server = await freshServer()
    const thrown = { code: '23514', message: 'new row for relation "workflow_runs" violates check constraint "workflow_runs_status_check"', details: 'Failing row contains (owner@example.com).', hint: null }
    server.reportServerTrouble('run.unstored', '[live] a run event could not be stored', 'error', {}, { cause: thrown, now: AT })
    const line = `[live] a run event could not be stored: 23514 ${thrown.message}`
    expect(vi.mocked(console.error).mock.calls).toEqual([[line]])
    expect(sdk.captureException).not.toHaveBeenCalled()
    expect(sdk.captureMessage).toHaveBeenCalledExactlyOnceWith(line, { level: 'error', tags: { where: 'run.unstored' }, fingerprint: ['trouble', 'run.unstored'] })
  })

  it('never stops the work it tells of when the tracker itself fails', async () => {
    const server = await freshServer()
    sdk.captureMessage.mockImplementation(() => {
      throw new Error('the tracker broke')
    })
    expect(() => server.reportServerTrouble('ops.hosting', '[ops.hosting] the door stays closed', 'error')).not.toThrow()
    expect(console.error).toHaveBeenCalledWith('[ops.hosting] the door stays closed')
  })
})
