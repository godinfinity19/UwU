import { describe, expect, it } from 'vitest'

import { KINDS_HELD, quietWindow, TROUBLE_QUIET_MS } from './quiet'

/**
 * One kind of trouble is told to the error tracker once in ten minutes, on a page and in an isolate alike (ADR-169):
 * an outage of something we depend on is one cause, and told once a failure it spends the tracker's quota in minutes
 * (W-247). What was kept quiet is counted, so the next one told says how much happened in between.
 */

const AT = 1_000_000

describe('a quiet window', () => {
  it('tells the first of a kind, keeps the rest of its ten minutes quiet, and then tells how many it kept', () => {
    const tell = quietWindow()
    expect(tell('supabase.unanswered PATCH', AT)).toEqual({ tell: true, quieted: 0 })
    expect(tell('supabase.unanswered PATCH', AT + 1)).toEqual({ tell: false })
    expect(tell('supabase.unanswered PATCH', AT + TROUBLE_QUIET_MS - 1)).toEqual({ tell: false })
    expect(tell('supabase.unanswered PATCH', AT + TROUBLE_QUIET_MS)).toEqual({ tell: true, quieted: 2 })
    expect(tell('supabase.unanswered PATCH', AT + TROUBLE_QUIET_MS + 1)).toEqual({ tell: false })
  })

  it('tells another kind at once', () => {
    const tell = quietWindow()
    tell('publish.refused instagram unreachable', AT)
    expect(tell('publish.refused instagram limit', AT + 1)).toEqual({ tell: true, quieted: 0 })
    expect(tell('publish.refused youtube unreachable', AT + 2)).toEqual({ tell: true, quieted: 0 })
  })

  it('forgets every kind rather than hold more than it may, so a kind seen before is told again', () => {
    const tell = quietWindow()
    for (let n = 0; n < KINDS_HELD; n += 1) tell(`kind ${n}`, AT)
    expect(tell('kind 0', AT + 1)).toEqual({ tell: false })
    expect(tell(`kind ${KINDS_HELD}`, AT + 2)).toEqual({ tell: true, quieted: 0 })
    expect(tell('kind 0', AT + 3)).toEqual({ tell: true, quieted: 0 })
  })

  it('tells again when the clock goes back, rather than keep quiet until it comes forward', () => {
    const tell = quietWindow()
    tell('clips.follow TypeError', AT)
    expect(tell('clips.follow TypeError', AT - 1)).toEqual({ tell: true, quieted: 0 })
  })

  it('keeps each window to itself', () => {
    const page = quietWindow()
    const isolate = quietWindow()
    page('publish.send TypeError', AT)
    expect(isolate('publish.send TypeError', AT)).toEqual({ tell: true, quieted: 0 })
  })
})
