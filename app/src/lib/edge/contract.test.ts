import { describe, expect, it } from 'vitest'

import { SOUND_MAX_BYTES } from '@/lib/engine-model/answer'

import { EDGE_ASK_MAX_BYTES, edgeAsk } from './contract'

/** The asks our server may make of the Worker: each exact, each within its bounds. */

const ORG = '00000000-0000-0000-0000-000000000001'
const AT = '2026-12-25T01:00:00.000Z'
const takes = (ask: unknown): boolean => edgeAsk.safeParse(ask).success

const PUBLISH = { operation: 'publish', org: ORG, event: { topic: 'runs', at: AT } }
const COUNT = {
  operation: 'count',
  org: ORG,
  name: 'org',
  policy: { limit: 60, windowMs: 3_600_000 },
  units: 1,
}

describe('an ask', () => {
  it('names an organisation by any id the database accepts, the seeded ones included', () => {
    expect([takes(PUBLISH), takes(COUNT)]).toEqual([true, true])
    expect(takes({ ...PUBLISH, org: 'another' })).toBe(false)
  })

  it('publishes one of the topics a page knows, with a time that is one', () => {
    expect(takes({ ...PUBLISH, event: { topic: 'secrets', at: AT } })).toBe(false)
    expect(takes({ ...PUBLISH, event: { topic: 'runs', at: 'soon' } })).toBe(false)
    expect(takes({ ...PUBLISH, event: { topic: 'runs', at: AT, words: 'x' } })).toBe(false)
  })

  it('counts whole units in a window that ends', () => {
    expect(takes({ ...COUNT, units: 0 })).toBe(false)
    expect(takes({ ...COUNT, units: 1.5 })).toBe(false)
    expect(takes({ ...COUNT, policy: { limit: 60, windowMs: 0 } })).toBe(false)
    expect(takes({ ...COUNT, policy: { limit: 60, windowMs: Number.MAX_SAFE_INTEGER } })).toBe(
      false,
    )
  })

  it('carries the longest sound the model’s gateway takes, and no longer one', () => {
    const audio = Buffer.alloc(SOUND_MAX_BYTES).toString('base64')
    const ask = { operation: 'hear', audio }
    expect(takes(ask)).toBe(true)
    expect(JSON.stringify(ask).length).toBeLessThanOrEqual(EDGE_ASK_MAX_BYTES)
    expect(takes({ operation: 'hear', audio: `${audio}AAAA` })).toBe(false)
  })
})
