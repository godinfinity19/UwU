import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'

/**
 * Where a page reads an engine's own workflows, and one of them (ADR-069, ADR-075, ADR-169). What each answers is
 * tested with its function (`engines/actions.test.ts`); here: each address asks its own, of the connection and the
 * workflow it names, and only for the dashboard's own page, since each ask is a call to the customer's engine.
 */

const doors = vi.hoisted(() => ({ listEngineWorkflows: vi.fn(), viewEngineWorkflow: vi.fn() }))
vi.mock('@/app/(dashboard)/engines/workflow-actions', () => doors)

const list = await import('./route')
const one = await import('./[workflow]/route')

const from = (site: string): Request => new Request('https://dashboard.shop.example.com/api/engines/c1/workflows', { headers: { 'sec-fetch-site': site } })

describe('an engine’s own workflows over HTTP', () => {
  const listed = ok({ workflows: [], readAt: '2026-12-22T06:00:00.000Z' })
  const viewed = fail('wf.view.gone')

  beforeEach(() => {
    doors.listEngineWorkflows.mockReset().mockResolvedValue(listed)
    doors.viewEngineWorkflow.mockReset().mockResolvedValue(viewed)
  })

  it('lists the workflows of the connection in the address', async () => {
    const res = await list.GET(from('same-origin'), { params: Promise.resolve({ id: 'c1' }) })
    expect(doors.listEngineWorkflows).toHaveBeenCalledWith('c1')
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
    expect(await res.json()).toEqual(listed)
  })

  it('reads the one workflow in the address, a refusal handed on as it was said', async () => {
    const res = await one.GET(from('same-origin'), { params: Promise.resolve({ id: 'c1', workflow: 'Xy12' }) })
    expect(doors.viewEngineWorkflow).toHaveBeenCalledWith('c1', 'Xy12')
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
    expect(await res.json()).toEqual(viewed)
  })

  it('calls no engine for a page of another origin', async () => {
    const answers = [await list.GET(from('same-site'), { params: Promise.resolve({ id: 'c1' }) }), await one.GET(from('same-site'), { params: Promise.resolve({ id: 'c1', workflow: 'Xy12' }) })]
    expect(answers.map((res) => res.status)).toEqual([403, 403])
    expect(doors.listEngineWorkflows).not.toHaveBeenCalled()
    expect(doors.viewEngineWorkflow).not.toHaveBeenCalled()
  })
})
