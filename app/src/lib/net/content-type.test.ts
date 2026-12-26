import { describe, expect, it } from 'vitest'

import { CONTENT_TYPE_MAX, isTypeTooLong } from './content-type'

const form = (boundary: string): string => `multipart/form-data; boundary=${boundary}`

describe('the type of a body', () => {
  it.each([
    ['a browser', form(`----WebKitFormBoundary${'7MA4YWxkTrZu0gWx'}`)],
    ['another browser', form(`----geckoformboundary${'a1b2c3d4'.repeat(6)}`)],
    ['n8n', form(`${'-'.repeat(26)}${'123456789012345678901234'}`)],
    ['whoever uses all a boundary may have', `${form(`"${'b'.repeat(70)}"`)}; charset=utf-8`],
    ['a page of ours', 'text/plain;charset=UTF-8'],
    ['whoever sends no body', null],
    ['whoever does not say', undefined],
  ])('is short enough from %s', (_, type) => {
    expect(isTypeTooLong(type)).toBe(false)
  })

  it('is too long past the most we take, whatever it says and wherever it says it', () => {
    const most = form('b'.repeat(CONTENT_TYPE_MAX - form('').length))
    expect([isTypeTooLong(most), isTypeTooLong(`${most}b`)]).toEqual([false, true])
    // one reader finds a short boundary in it, and another the long one
    expect(isTypeTooLong(`multipart/form-data; x="boundary=b"; boundary=${'b'.repeat(500)}`)).toBe(true)
  })
})
