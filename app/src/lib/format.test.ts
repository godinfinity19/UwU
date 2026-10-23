import { describe, expect, it } from 'vitest'

import { clock, since } from './format'
import { setNow } from './now'

/**
 * Western digits in data, always (`NUMERALS`, `lib/i18n.ts`) — one token for
 * every formatter. The relative time was the one that did not ask for it, so
 * an Arabic row read "changed ٣٥ min ago" beside "11:15".
 */

const NOW = '2026-10-23T08:15:00.000Z'

describe('figures in Arabic use Western digits like every other figure', () => {
  it('in a relative time, as in a clock', () => {
    setNow(NOW)
    const ago = since('2026-10-23T07:40:00.000Z', 'ar')
    expect(ago).toMatch(/35/)
    expect(ago).not.toMatch(/[٠-٩]/)
    expect(clock(NOW, 'ar')).not.toMatch(/[٠-٩]/)
    expect(since('2026-10-20T08:15:00.000Z', 'en')).toMatch(/3/)
  })
})
