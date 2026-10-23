import { describe, expect, it } from 'vitest'

import { blueprintGraph, makeTypeLabel } from './blueprint'

/** A module as Make's blueprint holds it — `mapper` and `parameters` carry settings the graph must never keep. */
const mod = (id: number, module: string, extra: Record<string, unknown> = {}) => ({
  id,
  module,
  version: 1,
  mapper: { apiKey: 'sk-live-SECRET', url: 'https://internal.example.com/hook' },
  parameters: { __IMTCONN__: 4242 },
  metadata: { designer: { x: 0, y: 0 } },
  ...extra,
})
const named = (name: string) => ({ metadata: { designer: { x: 0, y: 0, name } } })

describe('makeTypeLabel', () => {
  it('reads a module id as words, with Make’s own names for its built-ins', () => {
    expect(makeTypeLabel('google-sheets:addRow')).toBe('Google Sheets · Add Row')
    expect(makeTypeLabel('util:SetVariable2')).toBe('Tools · Set Variable')
    expect(makeTypeLabel('gateway:CustomWebHook')).toBe('Webhooks · Custom Web Hook')
    expect(makeTypeLabel('builtin:BasicRouter')).toBe('Router')
    expect(makeTypeLabel('builtin:Ignore')).toBe('Ignore')
    expect(makeTypeLabel('http')).toBe('HTTP')
  })
})

describe('blueprintGraph', () => {
  it('links a flow in order, starts at its first module, and names a module by its label when it has one', () => {
    const graph = blueprintGraph([mod(1, 'gateway:CustomWebHook', named('New order')), mod(2, 'google-sheets:addRow'), mod(3, 'email:ActionSendEmail')])
    expect(graph.steps).toEqual([
      { id: '1', name: 'New order', type: 'Webhooks · Custom Web Hook', starts: true, disabled: false },
      { id: '2', name: 'Google Sheets · Add Row', type: 'Google Sheets · Add Row', starts: false, disabled: false },
      { id: '3', name: 'Email · Action Send Email', type: 'Email · Action Send Email', starts: false, disabled: false },
    ])
    expect(graph.links).toEqual([
      { from: '1', to: '2', kind: 'next', way: null, condition: null },
      { from: '2', to: '3', kind: 'next', way: null, condition: null },
    ])
  })

  it('numbers a router’s routes, puts each filter on the way into its module, and hangs error handlers on their module', () => {
    const graph = blueprintGraph([
      mod(1, 'shopify:watchOrders'),
      mod(2, 'builtin:BasicRouter', {
        routes: [
          { flow: [mod(3, 'gmail:sendEmail', { filter: { name: 'Paid orders', conditions: [[{ a: '{{1.paid}}', o: 'boolean:equal', b: 'true' }]] } })] },
          { flow: [mod(4, 'slack:createMessage', { filter: { conditions: [] }, onerror: [mod(5, 'builtin:Ignore')] })] },
        ],
      }),
    ])
    expect(graph.links).toEqual([
      { from: '1', to: '2', kind: 'next', way: null, condition: null },
      { from: '2', to: '3', kind: 'next', way: { kind: 'route', number: 1 }, condition: 'Paid orders' },
      { from: '2', to: '4', kind: 'next', way: { kind: 'route', number: 2 }, condition: '' },
      { from: '4', to: '5', kind: 'next', way: { kind: 'error' }, condition: null },
    ])
    expect(graph.steps.filter((s) => s.starts).map((s) => s.id)).toEqual(['1'])
  })

  it('keeps nothing of a module’s settings or a filter’s conditions', () => {
    const graph = blueprintGraph([mod(1, 'http:ActionSendData', { filter: { name: 'ok', conditions: [[{ a: 'Bearer abc' }]] } }), mod(2, 'json:ParseJSON', { filter: { name: 'ok' } })])
    const text = JSON.stringify(graph)
    for (const secret of ['sk-live-SECRET', 'internal.example.com', '4242', 'Bearer abc']) expect(text).not.toContain(secret)
  })

  it('skips a module it cannot read, and stops descending past a sane depth', () => {
    let deep: Record<string, unknown> = mod(99, 'json:ParseJSON')
    for (let id = 98; id > 40; id -= 1) deep = mod(id, 'builtin:BasicRouter', { routes: [{ flow: [deep] }] })
    const graph = blueprintGraph([{ module: 'no-id' }, 'not an object', deep])
    expect(graph.steps[0]?.id).toBe('41')
    expect(graph.steps.some((s) => s.id === '99')).toBe(false)
    expect(graph.truncated).toBe(true)
  })
})
