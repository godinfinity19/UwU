import { describe, expect, it } from 'vitest'

import { signed, signedPct } from './format'
import { countWords, initialOf, isolate, oneLine, sentencesOf } from './text'

describe('countWords', () => {
  it('counts the runs between spaces, in either script', () => {
    expect(countWords('ساب شغله ليه')).toBe(3)
    expect(countWords('  She quit   suddenly ')).toBe(3)
    expect(countWords('٣ دقائق')).toBe(2)
  })

  it('counts no word for a dash, an ellipsis or a lone mark, and one for a joined name', () => {
    expect(countWords('كلام — جميل …')).toBe(2)
    expect(countWords('AES-256-GCM, done!')).toBe(2)
    expect(countWords('')).toBe(0)
    expect(countWords(' \n ')).toBe(0)
  })
})

describe('initialOf', () => {
  it('is the first letter, upper-cased', () => {
    expect(initialOf('Corner Shop TV')).toBe('C')
    expect(initialOf('  corner shop')).toBe('C')
    expect(initialOf('قناة الحكايات')).toBe('ق')
  })

  it('skips what is not a letter or a digit', () => {
    expect(initialOf('🇪🇬 Egypt Today')).toBe('E')
    expect(initialOf('_cornershop')).toBe('C')
    expect(initialOf('@cornershoptv')).toBe('C')
    expect(initialOf('٣ دقائق')).toBe('٣')
  })

  it('keeps a letter whole: one beyond the first plane, or one with its mark', () => {
    expect(initialOf('𝒜lpha')).toBe('𝒜')
    expect(initialOf('école')).toBe('É')
  })

  it('is a question mark for a name with no letter or digit', () => {
    expect(initialOf('')).toBe('?')
    expect(initialOf('   ')).toBe('?')
    expect(initialOf('🎬🎬')).toBe('?')
  })
})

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

describe('sentencesOf', () => {
  it('cuts after each full stop and keeps it', () => {
    expect(sentencesOf('Install a workflow. Watch it run.')).toEqual(['Install a workflow.', 'Watch it run.'])
    expect(sentencesOf('Connect an engine.')).toEqual(['Connect an engine.'])
  })

  it('reads Arabic punctuation too', () => {
    expect(sentencesOf('ثبّت مسار عمل. وراقبه يعمل.')).toEqual(['ثبّت مسار عمل.', 'وراقبه يعمل.'])
    expect(sentencesOf('هل يعمل؟ نعم!')).toEqual(['هل يعمل؟', 'نعم!'])
  })

  it('leaves a decimal point and an address alone', () => {
    expect(sentencesOf('Version 2.4 is live.')).toEqual(['Version 2.4 is live.'])
    expect(sentencesOf('Mail support@uwumat9.com today.')).toEqual(['Mail support@uwumat9.com today.'])
  })
})
