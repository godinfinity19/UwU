import { describe, expect, it } from 'vitest'

import { ENGINE_ORDER, ENGINE_REGISTRY, isBuiltEngine, stateOf } from '@/lib/engines/registry'
import { LOCALES } from '@/lib/i18n'

import { COMMUNITY_SURFACES, EXAMPLE_IDS, PLAN_ORDER, SERVER_MODES, SITE_ENGINES, SITE_META, SITE_SURFACES, siteCopy } from './content'
import { FAQ_GROUPS, faqCopy } from './faq'

/**
 * The site's copy is two hand-written voices behind one type. The compiler
 * proves they have the same KEYS; these prove the two voices say the same
 * NUMBER of things and point at the same places, that engine names come from
 * the registry, that the example never shows an engine working that is not
 * built, and that no price sneaks back onto a site that sells nothing yet
 * (ADR-063).
 */
const [en, ar] = LOCALES.map((l) => siteCopy(l)) as [ReturnType<typeof siteCopy>, ReturnType<typeof siteCopy>]
const [faqEn, faqAr] = LOCALES.map((l) => faqCopy(l)) as [ReturnType<typeof faqCopy>, ReturnType<typeof faqCopy>]

describe('the two voices', () => {
  it('link to the same places in the same order', () => {
    expect(ar.nav.map((l) => l.href)).toEqual(en.nav.map((l) => l.href))
    for (const [i, col] of en.footer.cols.entries()) {
      expect(ar.footer.cols[i]?.links.map((l) => l.href), col.title).toEqual(col.links.map((l) => l.href))
    }
  })

  it('say the same number of things in every list', () => {
    for (const plan of PLAN_ORDER) expect(ar.pricing.rows[plan].length, plan).toBe(en.pricing.rows[plan].length)
    for (const mode of SERVER_MODES) expect(ar.servers.modes[mode].points.length, mode).toBe(en.servers.modes[mode].points.length)
    expect(faqAr.items.length).toBe(faqEn.items.length)
    for (const group of FAQ_GROUPS) expect(faqAr.groups[group].items.length, group).toBe(faqEn.groups[group].items.length)
  })

  it('show the same example in both languages: the same workflows on the same engines, the same runs', () => {
    for (const id of EXAMPLE_IDS) {
      const [one, other] = [en.example.businesses[id], ar.example.businesses[id]]
      expect(other.flows.map((f) => [f.engine, f.today]), id).toEqual(one.flows.map((f) => [f.engine, f.today]))
      expect(other.runs.map((r) => [r.flow, r.status]), id).toEqual(one.runs.map((r) => [r.flow, r.status]))
    }
  })
})

describe('the example workspace', () => {
  it('shows only built engines working — it is an example, not a promise', () => {
    for (const id of EXAMPLE_IDS) {
      for (const flow of en.example.businesses[id].flows) expect(isBuiltEngine(flow.engine), `${id}: ${flow.engine}`).toBe(true)
    }
  })
})

describe('engine names', () => {
  it('walk the registry in its order, with its state', () => {
    expect(SITE_ENGINES.map((e) => e.id)).toEqual([...ENGINE_ORDER])
    for (const e of SITE_ENGINES) expect(e.state).toBe(stateOf(e.id))
  })

  it('name the built engines in the pitch, and every engine in the search snippet', () => {
    for (const id of ENGINE_ORDER) {
      const name = ENGINE_REGISTRY[id].name
      if (stateOf(id) === 'built') {
        expect(en.hero.lede, id).toContain(name)
        expect(ar.hero.lede, id).toContain(name)
      }
      expect(SITE_META.description, id).toContain(name)
    }
  })

  it('keep the support centre’s surfaces off the control plane’s list', () => {
    const shown = SITE_SURFACES.map((s) => s.id)
    for (const id of COMMUNITY_SURFACES) expect(shown).not.toContain(id)
  })
})

describe('prices', () => {
  it('are never printed while no plan is sold', () => {
    const everything = JSON.stringify([en, ar, faqEn, faqAr, SITE_META])
    expect(everything).not.toMatch(/[$€£]\s?\d|\d\s?(USD|EGP|SAR|AED)\b|\/\s?(mo|month)\b/i)
  })
})
