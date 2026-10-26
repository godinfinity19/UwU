import { describe, expect, it } from 'vitest'

import { LIVE_PONG, LIVE_TOPICS, parseLiveEvent } from './protocol'

/** What a page accepts from its socket: an event it knows, and nothing else. */

const AT = '2026-10-26T12:00:00.000Z'

describe('parseLiveEvent', () => {
  it('reads every topic a room may publish', () => {
    for (const topic of LIVE_TOPICS) {
      expect(parseLiveEvent(JSON.stringify({ topic, at: AT }))).toEqual({ topic, at: AT })
    }
  })

  it('ignores the keepalive answer, unknown topics and anything malformed', () => {
    const junk: unknown[] = [
      LIVE_PONG,
      '',
      '{',
      'null',
      '[]',
      JSON.stringify({ topic: 'secrets', at: AT }),
      JSON.stringify({ topic: 'toString', at: AT }),
      JSON.stringify({ topic: 'runs' }),
      JSON.stringify({ topic: 'runs', at: 'yesterday' }),
      42,
      null,
    ]

    for (const data of junk) expect(parseLiveEvent(data)).toBeNull()
  })
})
