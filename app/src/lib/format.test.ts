import { describe, expect, it } from 'vitest'

import { clock, fileSize, lengthInWords, since } from './format'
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

  it('in a length and a size said in words', () => {
    expect(lengthInWords(85.4, 'ar')).toBe('دقيقة و25 ثانية')
    expect(fileSize(18_430_000, 'ar')).toBe('18.4 ميغابايت')
  })
})

describe('a length in words', () => {
  it('says minutes and seconds, rounded to the second, in each language', () => {
    expect(lengthInWords(85.4, 'en')).toBe('1 minute 25 seconds')
    expect(lengthInWords(125, 'en')).toBe('2 minutes 5 seconds')
    expect(lengthInWords(125, 'ar')).toBe('دقيقتان و5 ثوان')
  })

  it('leaves out a part that is nothing, but never says nothing at all', () => {
    expect(lengthInWords(45, 'en')).toBe('45 seconds')
    expect(lengthInWords(180, 'en')).toBe('3 minutes')
    expect(lengthInWords(59.6, 'en')).toBe('1 minute')
    expect(lengthInWords(0, 'en')).toBe('0 seconds')
    expect(lengthInWords(-3, 'en')).toBe('0 seconds')
  })
})

describe('a file size in words', () => {
  it('counts in thousands, as the media service does, in the largest unit that fits', () => {
    expect(fileSize(18_430_000, 'en')).toBe('18.4 megabytes')
    expect(fileSize(1_200_000_000, 'en')).toBe('1.2 gigabytes')
    expect(fileSize(912_400, 'en')).toBe('912 kilobytes')
    expect(fileSize(640, 'en')).toBe('640 bytes')
  })
})
