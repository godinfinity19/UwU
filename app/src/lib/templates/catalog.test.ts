import { describe, expect, it } from 'vitest'

import { MESSAGES } from '@/lib/messages'

import { BUILDERS, NEED_IDS, TEMPLATE_ORDER, TEMPLATE_REGISTRY, builderFor, isBuiltTemplate, templatesIn } from './catalog'

/**
 * The catalogue is a promise the Workflows page makes in two languages. These
 * checks keep the promise honest: every entry has its copy, every built entry
 * has a builder for every engine it names, and nothing is built today.
 */
describe('template catalogue', () => {
  it('lists every registry entry exactly once, in order', () => {
    expect(new Set(TEMPLATE_ORDER).size).toBe(TEMPLATE_ORDER.length)
    expect(Object.keys(TEMPLATE_REGISTRY).sort()).toEqual([...TEMPLATE_ORDER].sort())
    for (const id of TEMPLATE_ORDER) expect(TEMPLATE_REGISTRY[id].id).toBe(id)
  })

  it('has a name and a description in both languages for every entry, and labels for every need and category', () => {
    for (const locale of ['en', 'ar'] as const) {
      const table: Record<string, string> = MESSAGES[locale]
      for (const id of TEMPLATE_ORDER) {
        expect(table[`tpl.${id}.name`], `${locale} tpl.${id}.name`).toBeTruthy()
        expect(table[`tpl.${id}.desc`], `${locale} tpl.${id}.desc`).toBeTruthy()
        expect(table[`wf.cat.${TEMPLATE_REGISTRY[id].category}`]).toBeTruthy()
        for (const need of TEMPLATE_REGISTRY[id].needs) expect(table[`needs.${need}`], `${locale} needs.${need}`).toBeTruthy()
      }
      for (const need of NEED_IDS) expect(table[`needs.${need}`]).toBeTruthy()
    }
  })

  it('has a builder for every engine a built entry names — and no builder for a soon one', () => {
    for (const id of TEMPLATE_ORDER) {
      const entry = TEMPLATE_REGISTRY[id]
      for (const engine of entry.engines) {
        const builder = builderFor(id, engine)
        if (isBuiltTemplate(id)) expect(builder, `${id} on ${engine}`).toBeTypeOf('function')
        else expect(builder).toBeNull()
      }
    }
  })

  it('is entirely soon today — flip this test when the first builder ships', () => {
    expect(templatesIn('built')).toEqual([])
    expect(templatesIn('soon')).toHaveLength(TEMPLATE_ORDER.length)
    expect(Object.keys(BUILDERS)).toEqual([])
  })
})
