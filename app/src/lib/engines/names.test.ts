import { describe, expect, it } from 'vitest'

import { engineNameParams, engineNamesIn, joinNames } from './names'
import { ENGINE_ORDER, ENGINE_REGISTRY } from './registry'

describe('joinNames', () => {
  it('joins zero, one, two and many names in both languages', () => {
    expect(joinNames([], 'en')).toBe('')
    expect(joinNames(['n8n'], 'en')).toBe('n8n')
    expect(joinNames(['n8n', 'Make'], 'en')).toBe('n8n and Make')
    expect(joinNames(['Make', 'Zapier', 'Albato'], 'en')).toBe('Make, Zapier, and Albato')
    expect(joinNames(['Make', 'Zapier', 'Albato'], 'ar')).toBe('Make وZapier وAlbato')
  })

  it('says "or" when asked, with Arabic أو as a word of its own', () => {
    expect(joinNames(['n8n', 'Make'], 'en', 'or')).toBe('n8n or Make')
    expect(joinNames(['n8n', 'Make', 'Zapier'], 'en', 'or')).toBe('n8n, Make, or Zapier')
    expect(joinNames(['n8n', 'Make'], 'ar', 'or')).toBe('n8n أو Make')
    expect(joinNames(['n8n', 'Make', 'Zapier'], 'ar', 'or')).toBe('n8n، Make أو Zapier')
  })
})

describe('engine name params', () => {
  it('come from the registry: every engine is named once, in the list its state puts it in', () => {
    const built = engineNamesIn('built')
    const soon = engineNamesIn('soon')
    expect([...built, ...soon].sort()).toEqual(ENGINE_ORDER.map((id) => ENGINE_REGISTRY[id].name).sort())

    for (const locale of ['en', 'ar'] as const) {
      const params = engineNameParams(locale)
      for (const name of built) {
        expect(params.built, name).toContain(name)
        expect(params.builtOr, name).toContain(name)
        expect(params.soon, name).not.toContain(name)
      }
      for (const name of soon) expect(params.soon, name).toContain(name)
    }
  })
})
