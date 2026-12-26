import { isValidElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fail, succeed } from '@/lib/action-result'
import { mount, render } from '@/test/hook-host'

import { AuthAnswer, useAuthMascot } from './auth-answer'

/** What the three sign-in forms do with their action's answer, the same on each. */

const mascot = vi.hoisted(() => ({ flash: vi.fn(), setRestState: vi.fn() }))
vi.mock('react', async (original) => ({ ...(await original<object>()), ...(await import('@/test/hook-host')).hooks }))
vi.mock('@/components/uwu/useMascot', () => ({ useMascot: () => mascot }))
vi.mock('@/lib/prefs', () => ({ useT: () => (key: string) => key }))

beforeEach(() => {
  mascot.flash.mockReset()
  mascot.setRestState.mockReset()
  mount()
})

describe('the mascot beside a sign-in form', () => {
  it.each([
    ['a mail on its way', { ...succeed('auth.resetSent'), mascotState: 'email' as const }],
    ['a success with no pose of its own', succeed('auth.signupSent')],
  ])('rests on the inbox for %s', (_what, state) => {
    render(() => useAuthMascot(state) as never)
    expect(mascot.setRestState).toHaveBeenCalledWith('email')
    expect(mascot.flash).toHaveBeenCalledWith('email', 15000)
  })

  it('shows trouble for a refusal, and nothing before an answer', () => {
    render(() => useAuthMascot(null) as never)
    expect(mascot.flash).not.toHaveBeenCalled()
    mount()
    render(() => useAuthMascot({ ...fail('auth.err.credentials'), mascotState: 'problem' }) as never)
    expect(mascot.flash).toHaveBeenCalledWith('problem', 5000)
    expect(mascot.setRestState).not.toHaveBeenCalled()
  })
})

describe('the answer under a sign-in form', () => {
  it('is nothing before an answer, and the words after one', () => {
    expect(AuthAnswer({ state: null })).toBeNull()
    const drawn = AuthAnswer({ state: fail('auth.err.credentials') })
    expect(isValidElement(drawn) && JSON.stringify(drawn)).toContain('auth.err.credentials')
  })
})
