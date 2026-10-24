import { describe, expect, it } from 'vitest'

import { hangBelow, hangUnder } from './anchor'

/** A button 34px square whose box we give as the rectangle a browser would report. */
const button = (left: number, top = 12) => ({ left, right: left + 34, bottom: top + 34 })

describe('a panel hanging under its button', () => {
  it('lines its right edge up with the button in English', () => {
    const at = hangBelow(button(1200), { width: 380, dir: 'ltr', viewport: 1440 })
    expect(at).toMatchObject({ position: 'fixed', top: 54, width: 380 })
    expect(Number(at.left) + 380).toBe(1234)
  })

  it('lines its left edge up with the button in Arabic', () => {
    const at = hangBelow(button(200), { width: 380, dir: 'rtl', viewport: 1440 })
    expect(at).toMatchObject({ left: 200, width: 380 })
  })

  it('narrows to the window on a phone and stays inside it', () => {
    const at = hangBelow(button(340), { width: 380, dir: 'ltr', viewport: 390 })
    expect(at.width).toBe(358)
    expect(at.left).toBe(16)
  })

  it('never starts past the window’s edge, whichever way it opens', () => {
    expect(hangBelow(button(4), { width: 240, dir: 'ltr', viewport: 1024 }).left).toBe(16)
    expect(hangBelow(button(990), { width: 240, dir: 'rtl', viewport: 1024 }).left).toBe(1024 - 16 - 240)
  })

  it('sits above the sticky bars and below a dialog', () => {
    expect(hangBelow(button(10), { width: 240, dir: 'ltr', viewport: 800 }).zIndex).toBe(50)
  })
})

describe('a panel as wide as its bar', () => {
  it('takes the bar’s left edge and width, just below it', () => {
    expect(hangUnder({ left: 24, width: 720, bottom: 70 })).toEqual({ position: 'fixed', top: 78, left: 24, width: 720, zIndex: 50 })
  })
})
