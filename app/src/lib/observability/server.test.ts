import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TROUBLE_QUIET_MS } from './quiet'

const sdk = vi.hoisted(() => ({ captureMessage: vi.fn() }))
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
  })

  it('tells one kind once in ten minutes, and the next one told says how many were kept quiet', async () => {
    const server = await freshServer()
    for (let n = 0; n < 40; n += 1) server.reportServerTrouble('supabase.unanswered', UNANSWERED, 'warning', { method: 'PATCH' }, AT + n * 1_000)
    expect(sdk.captureMessage).toHaveBeenCalledTimes(1)
    expect(sdk.captureMessage).toHaveBeenLastCalledWith(UNANSWERED, {
      level: 'warning',
      tags: { where: 'supabase.unanswered', method: 'PATCH' },
      fingerprint: ['trouble', 'supabase.unanswered', 'PATCH'],
    })

    server.reportServerTrouble('supabase.unanswered', UNANSWERED, 'warning', { method: 'PATCH' }, AT + TROUBLE_QUIET_MS)
    expect(sdk.captureMessage).toHaveBeenCalledTimes(2)
    expect(sdk.captureMessage).toHaveBeenLastCalledWith(UNANSWERED, expect.objectContaining({ extra: { quieted: 39 } }))
  })

  it('tells another kind at once: another site, or the same site with other tags', async () => {
    const server = await freshServer()
    server.reportServerTrouble('supabase.unanswered', UNANSWERED, 'warning', { method: 'PATCH' }, AT)
    server.reportServerTrouble('supabase.unanswered', UNANSWERED, 'warning', { method: 'POST' }, AT + 1)
    server.reportServerTrouble('publish.refused', REFUSED, 'warning', { platform: 'instagram', kind: 'limit' }, AT + 2)
    server.reportServerTrouble('publish.refused', REFUSED, 'warning', { platform: 'youtube', kind: 'limit' }, AT + 3)
    server.reportServerTrouble('ops.hosting', '[ops.hosting] the door stays closed', 'error', {}, AT + 4)
    expect(sdk.captureMessage).toHaveBeenCalledTimes(5)
  })

  it('keeps quiet only what the tracker groups as one issue, however its tags would read joined', async () => {
    const server = await freshServer()
    server.reportServerTrouble('source.stretch', 'a section was not fetched', 'error', { kind: 'unreachable 507' }, AT)
    server.reportServerTrouble('source.stretch', 'a section was not fetched', 'error', { kind: 'unreachable', status: '507' }, AT + 1)
    expect(sdk.captureMessage).toHaveBeenCalledTimes(2)
  })
})
