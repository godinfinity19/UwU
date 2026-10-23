import { describe, expect, it } from 'vitest'

import { MESSAGES, interpolate } from './messages'
import { ALL_NAV, NAV } from './nav'

/**
 * The compiler proves the two tables share their keys. It cannot prove that a
 * `{param}` the English string uses is also used by the Arabic one — a missing
 * placeholder renders as a sentence with a hole in it, in exactly one language.
 */
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('message tables', () => {
  it('use the same placeholders in both languages', () => {
    const en: Record<string, string> = MESSAGES.en
    const ar: Record<string, string> = MESSAGES.ar
    for (const key of Object.keys(en)) {
      // a plural variant may drop `{n}` ("1 run"); the general form must agree
      if (/\.(zero|one|two|few|many|other)$/.test(key)) continue
      expect(placeholders(ar[key] ?? ''), key).toEqual(placeholders(en[key] ?? ''))
    }
  })

  it('have no empty strings', () => {
    for (const [locale, table] of Object.entries(MESSAGES)) {
      for (const [key, value] of Object.entries(table as Record<string, string>)) {
        expect(value.trim().length, `${locale}:${key}`).toBeGreaterThan(0)
      }
    }
  })

  it('cover every navigation label', () => {
    const en: Record<string, string> = MESSAGES.en
    for (const item of ALL_NAV) expect(en[item.labelKey], item.href).toBeTruthy()
    for (const group of NAV) expect(en[group.labelKey]).toBeTruthy()
  })
})

describe('plural variants', () => {
  it('pick the CLDR category form when it exists and fall back to the general form', async () => {
    const { translatorFor } = await import('./i18n')
    const en = translatorFor('en')
    const ar = translatorFor('ar')
    expect(en('runs.count', { n: 1 })).toBe('1 run')
    expect(en('runs.count', { n: 4 })).toBe('4 runs')
    expect(ar('runs.count', { n: 2 })).toBe('تشغيلان')
    expect(ar('runs.count', { n: 5 })).toBe('5 تشغيلات')
    expect(ar('runs.count', { n: 11 })).toBe('11 تشغيلًا')
  })
})

describe('interpolate', () => {
  it('fills params, leaves unknown ones visible, and never throws on a missing template', () => {
    expect(interpolate('{n} runs', { n: 3 })).toBe('3 runs')
    expect(interpolate('{n} of {total}', { n: 1 })).toBe('1 of {total}')
    expect(interpolate(undefined)).toBe('⟨missing string⟩')
  })
})
