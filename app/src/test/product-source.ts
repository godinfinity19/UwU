import type { Point, ProductSource, Replacement } from '@/lib/products/profiles/source'

const to = (node: string) => ({ main: [[{ node, type: 'main', index: 0 }]] })
const nothing = { nodes: [], connections: {} }

/** The smallest product with every point: it starts, works and hands its result over. */
export const SOURCE: ProductSource = {
  file: 'steps.json',
  document: {
    name: 'A small product',
    nodes: [
      { name: 'Started', type: 'webhook', parameters: { path: 'start' }, credentials: { key: { id: 'k-1', name: 'Start key' } } },
      { name: 'Work', type: 'work', parameters: { of: "={{ $('Started').first().json.what }}" } },
      { name: 'Hand it over', type: 'send', parameters: { to: 'the company' } },
      { name: 'Ask the dashboard', type: 'webhook', parameters: { path: 'ask' } },
    ],
    connections: { Started: to('Work'), Work: to('Hand it over'), 'Ask the dashboard': to('Hand it over') },
    settings: { order: 'v1' },
  },
  points: { trigger: ['Started'], delivery: ['Hand it over'], publisher: [], identity: ['Ask the dashboard'], updates: [] },
  portable: {
    trigger: {
      nodes: [
        { name: 'Wait for the hour', type: 'clock', parameters: { at: '08:00' } },
        { name: 'Started', type: 'set', parameters: { what: 'a day' } },
      ],
      connections: { 'Wait for the hour': to('Started'), Started: to('Work') },
      limits: [],
    },
    delivery: {
      nodes: [
        { name: 'Hand it over', type: 'send', parameters: { to: '' }, credentials: { key: { name: 'Your key' } } },
        { name: 'Keep the receipt', type: 'keep', parameters: { as: "={{ $('Hand it over').item.json.id }}" } },
      ],
      connections: { 'Hand it over': to('Keep the receipt') },
      limits: [],
    },
    publisher: { ...nothing, limits: [{ feature: 'publishing', state: 'unavailable', why: 'company-side' }] },
    identity: { ...nothing, limits: [{ feature: 'dashboard', state: 'unavailable', why: 'company-side' }] },
    updates: { ...nothing, limits: [{ feature: 'managed-updates', state: 'unavailable', why: 'company-side' }] },
  },
  allowance: {
    document: ['name', 'nodes', 'connections', 'settings'],
    settings: ['order'],
    node: ['name', 'type', 'parameters'],
    types: { clock: ['at'], set: ['what'], work: ['of'], send: ['to'], keep: ['as'] },
    hosts: ['media:8080'],
  },
}

/** What a source has in a point's place, for a test that knows there is something. */
export function replacementOf({ portable }: ProductSource, point: Point): Replacement {
  const change = portable[point]
  if (change === 'none') throw new Error(`the source has no ${point}`)
  return change
}
