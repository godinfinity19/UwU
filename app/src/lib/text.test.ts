import { describe, expect, it } from 'vitest'

import { oneLine } from './text'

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
