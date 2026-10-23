import { describe, expect, it } from 'vitest'

import { ENGINE_ORDER, ENGINE_REGISTRY, stateOf } from '@/lib/engines/registry'
import { LOCALES } from '@/lib/i18n'

import { FAQ_GROUPS, PLAN_ORDER, SITE_ENGINES, SITE_META, joinNames, siteCopy } from './content'

/**
 * The site's copy is two hand-written voices behind one type. The compiler
 * proves they have the same KEYS; these prove the two voices say the same
 * NUMBER of things, that engine names come from the registry, and that no
 * price sneaks back onto a site that sells nothing yet (ADR-063).
 */
const [en, ar] = LOCALES.map((l) => siteCopy(l)) as [ReturnType<typeof siteCopy>, ReturnType<typeof siteCopy>]

describe('joinNames', () => {
  it('joins zero, one, two and many names in both languages', () => {
    expect(joinNames([], 'en')).toBe('')
    expect(joinNames(['n8n'], 'en')).toBe('n8n')
    expect(joinNames(['n8n', 'Make'], 'en')).toBe('n8n and Make')
    expect(joinNames(['Make', 'Zapier', 'Albato'], 'en')).toBe('Make, Zapier, and Albato')
    expect(joinNames(['Make', 'Zapier', 'Albato'], 'ar')).toBe('Make وZapier وAlbato')
  })
})

describe('the two voices', () => {
  it('say the same number of things in every list', () => {
    expect(ar.nav.length).toBe(en.nav.length)
    expect(ar.hero.proof.length).toBe(en.hero.proof.length)
    expect(ar.console.rows.length).toBe(en.console.rows.length)
    expect(ar.faq.items.length).toBe(en.faq.items.length)
    for (const group of FAQ_GROUPS) expect(ar.faq.groups[group].items.length, group).toBe(en.faq.groups[group].items.length)
    for (const plan of PLAN_ORDER) expect(ar.pricing.rows[plan].length, plan).toBe(en.pricing.rows[plan].length)
    for (const [i, col] of en.footer.cols.entries()) {
      expect(ar.footer.cols[i]?.links.map((l) => l.href), col.title).toEqual(col.links.map((l) => l.href))
    }
  })

  it('show the same fixture rows in the console', () => {
    expect(ar.console.rows.map((r) => [r.template, r.status])).toEqual(en.console.rows.map((r) => [r.template, r.status]))
  })
})

describe('engine names', () => {
  it('walk the registry in its order, with its state', () => {
    expect(SITE_ENGINES.map((e) => e.id)).toEqual([...ENGINE_ORDER])
    for (const e of SITE_ENGINES) expect(e.state).toBe(stateOf(e.id))
  })

  it('name every engine in the pitch and the search snippet, built or not', () => {
    for (const id of ENGINE_ORDER) {
      const name = ENGINE_REGISTRY[id].name
      expect(en.hero.lede, id).toContain(name)
      expect(ar.hero.lede, id).toContain(name)
      expect(SITE_META.description, id).toContain(name)
    }
  })
})

describe('prices', () => {
  it('are never printed while no plan is sold', () => {
    const everything = JSON.stringify([en, ar, SITE_META])
    expect(everything).not.toMatch(/[$€£]\s?\d|\d\s?(USD|EGP|SAR|AED)\b|\/\s?(mo|month)\b/i)
  })
})
