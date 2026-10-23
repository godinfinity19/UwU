import { describe, expect, it } from 'vitest'

import { signed, signedPct } from './format'
import { isolate, oneLine } from './text'

describe('oneLine', () => {
  it('keeps the first line only', () => {
    expect(oneLine('a\nb')).toBe('a')
    expect(oneLine('a\r\nb')).toBe('a')
    expect(oneLine('')).toBe('')
  })

  it('bounds the length and says it cut', () => {
    expect(oneLine('x'.repeat(300))).toHaveLength(201)
    expect(oneLine('x'.repeat(300)).endsWith('…')).toBe(true)
    expect(oneLine('x'.repeat(200))).toHaveLength(200)
  })
})

describe('isolate', () => {
  it('wraps the text in FSI … PDI and changes nothing inside', () => {
    expect(isolate('New order → WhatsApp')).toBe('⁨New order → WhatsApp⁩')
    expect(isolate('')).toBe('⁨⁩')
  })

  it('is what keeps a signed figure in one piece', () => {
    expect(signedPct(16.4)).toBe(isolate('+16.4%'))
    expect(signedPct(-4)).toBe(isolate('−4%'))
    expect(signed(3)).toBe(isolate('+3'))
    expect(signed(0)).toBe('0')
  })
})
