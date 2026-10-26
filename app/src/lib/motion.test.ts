import { describe, expect, it } from 'vitest'

import type { Variants } from 'framer-motion'

import {
  REVEAL,
  heroChild,
  heroChildFlat,
  revealChild,
  revealChildFlat,
  stageItem,
  stageItemAfter,
  stageItemFlat,
  stagePhaseAfter,
  stagePhaseOf,
} from '@/lib/motion'

/**
 * The public site's stage (ADR-088): an object is on stage, above it or below
 * it, from what its observer saw — and where nothing leaves, it stays once in.
 */

const seen = (isIntersecting: boolean, bottom: number, stageTop: number | null = 54) => ({
  isIntersecting,
  boundingClientRect: { bottom },
  rootBounds: stageTop === null ? null : { top: stageTop },
})

describe('stagePhaseOf', () => {
  it('puts an object in view on the stage, wherever it was', () => {
    expect(stagePhaseOf(seen(true, 400), true, 'before')).toBe('in')
    expect(stagePhaseOf(seen(true, 400), true, 'after')).toBe('in')
    expect(stagePhaseOf(seen(true, 400), false, 'before')).toBe('in')
  })

  it('sends an object that left over the top above the stage, and one that left at the bottom below it', () => {
    expect(stagePhaseOf(seen(false, 40), true, 'in')).toBe('after')
    expect(stagePhaseOf(seen(false, 54), true, 'in')).toBe('after')
    expect(stagePhaseOf(seen(false, 1200), true, 'in')).toBe('before')
  })

  it('measures from the top of the window when the observer gives no stage box', () => {
    expect(stagePhaseOf(seen(false, -10, null), true, 'in')).toBe('after')
    expect(stagePhaseOf(seen(false, 10, null), true, 'in')).toBe('before')
  })

  it('never lets an object leave where exits are off — a phone, a touch screen, reduced motion', () => {
    expect(stagePhaseOf(seen(false, 40), false, 'in')).toBe('in')
    expect(stagePhaseOf(seen(false, 1200), false, 'before')).toBe('before')
  })
})

describe('stagePhaseAfter', () => {
  it('keeps an arrival delivered together with the departure after it, where nothing leaves', () => {
    expect(stagePhaseAfter([seen(true, 400), seen(false, 40)], false, 'before')).toBe('in')
    expect(stagePhaseAfter([seen(true, 400), seen(false, 1200)], false, 'before')).toBe('in')
  })

  it('goes by the latest sighting where objects leave', () => {
    expect(stagePhaseAfter([seen(true, 400), seen(false, 40)], true, 'before')).toBe('after')
    expect(stagePhaseAfter([seen(true, 400), seen(false, 1200)], true, 'before')).toBe('before')
    expect(stagePhaseAfter([seen(false, 1200), seen(true, 400)], true, 'before')).toBe('in')
  })

  it('keeps the phase when a delivery says nothing new', () => {
    expect(stagePhaseAfter([], true, 'in')).toBe('in')
    expect(stagePhaseAfter([seen(false, 1200)], false, 'before')).toBe('before')
  })
})

describe('stageItemAfter', () => {
  it('holds an entrance back without holding back its exit', () => {
    const variants = stageItemAfter(0.08)
    expect(variants.in).toMatchObject({ [REVEAL]: 1, y: 0, transition: { delay: 0.08 } })
    expect((variants.after as { transition: { delay?: number } }).transition.delay).toBeUndefined()
  })

  it('lands the travel at once under reduced motion, so only the fade is seen', () => {
    const variants = stageItemAfter(0.08, true)
    expect(variants.in).toMatchObject({ [REVEAL]: 1, y: 0, transition: { [REVEAL]: { delay: 0.08 }, y: { duration: 0 } } })
  })
})

/**
 * ADR-089: an element with an animation on opacity is a backdrop root, so a
 * pane of glass inside a reveal would blur nothing until the reveal ended and
 * then snap to its colour. Reveals fade through `--reveal`, which the
 * stylesheet hands to the parts that may carry it.
 */
describe('the reveal variants', () => {
  const all: Record<string, Variants> = {
    revealChild,
    revealChildFlat,
    stageItem,
    stageItemFlat,
    stageItemAfter: stageItemAfter(0.1),
    stageItemAfterFlat: stageItemAfter(0.1, true),
    heroChild,
    heroChildFlat,
  }

  it.each(Object.entries(all))('%s never animates opacity, and fades through --reveal', (_, variants) => {
    for (const state of Object.values(variants)) {
      expect(state).not.toHaveProperty('opacity')
      expect(state).toHaveProperty([REVEAL])
    }
  })
})
