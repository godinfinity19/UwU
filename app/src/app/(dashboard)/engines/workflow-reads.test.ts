import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'

import { WORKFLOW_READ_LIMIT_MS, workflowReads } from './workflow-reads'

/**
 * A page reading an engine's own workflows (ADR-069, ADR-075) over HTTP, where a server action held every later press
 * of the page while the engine said nothing (ISSUES `W-273`). What is promised: each read asks its own address and
 * hands back what the server said; and one that gets no answer ends in words, and is told.
 */

const LIST = ok({ workflows: [{ id: 'Xy12', name: 'Orders', active: true, updatedAt: null }], readAt: '2026-12-22T06:00:00.000Z' })
const VIEW = ok({ graph: { steps: [], links: [], truncated: false }, readAt: '2026-12-22T06:00:00.000Z' })

const json = (body: unknown): Response => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

function reading(answer: () => Promise<Response>) {
  const fetcher = vi.fn<typeof fetch>(answer)
  const tell = vi.fn()
  return { fetcher, tell, reads: workflowReads(fetcher, tell) }
}

describe('reading an engine’s workflows over HTTP', () => {
  it('asks the connection’s address for its list, and the workflow’s own for its steps', async () => {
    const listing = reading(async () => json(LIST))
    expect(await listing.reads.list('c1')).toEqual(LIST)
    expect(listing.fetcher.mock.calls[0]?.[0]).toBe('/api/engines/c1/workflows')

    const viewing = reading(async () => json(VIEW))
    // an id is an engine's own text: it is one part of the address whatever it holds
    expect(await viewing.reads.view('c1', 'a/b')).toEqual(VIEW)
    expect(viewing.fetcher.mock.calls[0]?.[0]).toBe('/api/engines/c1/workflows/a%2Fb')
    expect(viewing.tell).not.toHaveBeenCalled()
  })

  it('hands a refusal on as the server said it', async () => {
    const refusal = fail('engine.err.unauthorized')
    const { reads, tell } = reading(async () => json(refusal))
    expect([await reads.list('c1'), await reads.view('c1', 'Xy12')]).toEqual([refusal, refusal])
    expect(tell).not.toHaveBeenCalled()
  })

  it('never reads one answer as the other, nor half of one', async () => {
    const { reads, tell } = reading(async () => json(VIEW))
    expect(await reads.list('c1')).toEqual(fail('err.unexpected'))
    const other = reading(async () => json(LIST))
    expect(await other.reads.view('c1', 'Xy12')).toEqual(fail('err.unexpected'))
    const undated = reading(async () => json(ok({ workflows: [] })))
    expect(await undated.reads.list('c1')).toEqual(fail('err.unexpected'))
    expect([tell, other.tell, undated.tell].map((told) => told.mock.calls.length)).toEqual([1, 1, 1])
  })

  it('says it went wrong when the request is lost, and tells why', async () => {
    const lost = new TypeError('Failed to fetch')
    const { reads, tell } = reading(() => Promise.reject(lost))
    expect(await reads.list('c1')).toEqual(fail('err.unexpected'))
    expect(await reads.view('c1', 'Xy12')).toEqual(fail('err.unexpected'))
    expect(tell.mock.calls).toEqual([[lost], [lost]])
  })

  describe('an engine that says nothing', () => {
    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())

    it('is given up on at the limit, and its request is cut', async () => {
      const { reads, tell, fetcher } = reading(() => new Promise(() => undefined))
      const answer = reads.view('c1', 'Xy12')
      await vi.advanceTimersByTimeAsync(WORKFLOW_READ_LIMIT_MS)
      expect(await answer).toEqual(fail('err.unexpected'))
      expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)
      expect(tell).toHaveBeenCalledTimes(1)
    })
  })
})
