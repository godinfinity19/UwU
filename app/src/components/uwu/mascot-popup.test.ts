import { describe, expect, it } from 'vitest'

import { translate } from '@/lib/i18n'

import { COPY, UPDATED, WELCOME, popupFor, poseFor } from './mascot-popup'
import type { UwuState } from './Uwu'

const event = (state: UwuState, words: { title?: string; message?: string } = {}) => ({ id: 7, state, ...words })

/** The words a reader would see for a popup, in one language. */
const wordsOf = (locale: 'en' | 'ar', state: UwuState): string => {
  const popup = popupFor('online', event(state))
  if (!popup) throw new Error('no popup')
  const { badge, title, desc } = popup.copy
  return [badge, title, desc].filter((key) => key !== undefined).map((key) => translate(locale, key)).join(' ')
}

describe('the mascot popup', () => {
  it('shows nothing until something is raised', () => {
    expect(popupFor('online', null)).toBeNull()
  })

  it('puts the network first, and only the network notices are announced by the popup itself', () => {
    expect(popupFor('offline', event('success'))).toMatchObject({ key: 'offline', pose: 'problem', announce: true, copy: { title: 'mascot.offline' } })
    expect(popupFor('recovered', event('problem'))).toMatchObject({ key: 'online', pose: 'success', announce: true, copy: { title: 'mascot.online' } })
    expect(popupFor('online', event('success'))).toMatchObject({ key: '7', pose: 'success', announce: false })
  })

  it("keeps the caller's words — a toast's text stays the message", () => {
    expect(popupFor('online', event('problem', { message: 'The engine refused the key.' }))).toMatchObject({
      copy: { title: 'mascot.problem', tone: 'bad' },
      message: 'The engine refused the key.',
    })
    expect(popupFor('online', event('welcome', { title: 'Signing out…' }))?.title).toBe('Signing out…')
  })

  it('tells who came back on a new release, and reads it out, since nothing else on the page says it (BUG-125)', () => {
    expect(popupFor('online', { ...event('results'), copy: UPDATED })).toMatchObject({ pose: 'results', announce: true, copy: { title: 'mascot.updated' } })
    expect(translate('en', 'mascot.updated.desc')).toMatch(/check that it was done/)
    expect(translate('ar', 'mascot.updated.desc')).toContain('فتأكّد من أنه تمّ')
  })

  it('reads a pose nothing gives words to as the welcome — never the clip-era copy', () => {
    for (const pose of ['payment_done', 'factory_problem', 'zapier_problem', 'ai_error'] as const) {
      expect(popupFor('online', event(pose))?.copy).toBe(WELCOME)
    }
  })

  it('gives words to every pose the workspace and the sign-in screens raise', () => {
    for (const pose of ['welcome', 'working', 'success', 'problem', 'login', 'email', 'results'] as const) {
      expect(COPY.has(pose), pose).toBe(true)
    }
  })

  it('says nothing about what the product does not do', () => {
    for (const pose of COPY.keys()) {
      expect(wordsOf('en', pose)).not.toMatch(/clip|video|publish|payment|subscription|quota|telemetry|sync|AES|guardrail/i)
    }
  })

  it('speaks Arabic in Arabic', () => {
    for (const pose of COPY.keys()) {
      const ar = wordsOf('ar', pose)
      expect(ar.replace('UwUMat9', '')).toMatch(/[؀-ۿ]/)
      expect(ar).not.toBe(wordsOf('en', pose))
    }
  })
})

describe('the mascot pose', () => {
  it('follows the network, then a raised pose, then the rest pose', () => {
    expect(poseFor('offline', { state: 'success' }, 'welcome')).toBe('problem')
    expect(poseFor('recovered', { state: 'problem' }, 'welcome')).toBe('success')
    expect(poseFor('online', { state: 'email' }, 'welcome')).toBe('email')
    expect(poseFor('online', null, 'email')).toBe('email')
  })
})
