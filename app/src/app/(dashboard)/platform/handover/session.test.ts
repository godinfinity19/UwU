import { describe, expect, it } from 'vitest'

import { isFreshSignIn } from './session'

const ADMIN = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f'
const NOW = Date.parse('2026-12-24T20:00:00Z')
const seconds = (minutesAgo: number): number => NOW / 1000 - minutesAgo * 60
const claims = (amr: unknown, sub: string = ADMIN): unknown => ({ sub, amr })
const fresh = (value: unknown): boolean => isFreshSignIn(value, { userId: ADMIN, now: NOW })
const signedIn = (minutesAgo: number, method = 'password') => ({ method, timestamp: seconds(minutesAgo) })

describe('a fresh sign-in', () => {
  it('is one the token dates within the last ten minutes, by any way of signing in', () => {
    for (const method of ['password', 'oauth', 'otp', 'magiclink']) expect(fresh(claims([signedIn(3, method)]))).toBe(true)
    expect(fresh(claims([signedIn(10)]))).toBe(true)
    expect(fresh(claims([signedIn(0)]))).toBe(true)
  })

  it('takes the newest of several, so a second factor just given counts', () => {
    expect(fresh(claims([signedIn(90), signedIn(2, 'totp')]))).toBe(true)
  })

  it('is not one older than ten minutes', () => {
    expect(fresh(claims([signedIn(10.02)]))).toBe(false)
    expect(fresh(claims([signedIn(60 * 24)]))).toBe(false)
  })

  it('is refused when any time lies ahead of the clock', () => {
    expect(fresh(claims([signedIn(-1)]))).toBe(false)
    expect(fresh(claims([signedIn(2), signedIn(-5)]))).toBe(false)
  })

  it('is not proven by a refreshed or an anonymous token, however new', () => {
    expect(fresh(claims([signedIn(90), signedIn(1, 'token_refresh')]))).toBe(false)
    expect(fresh(claims([signedIn(1, 'anonymous')]))).toBe(false)
  })

  it('is refused without an amr, without a time, or for another person', () => {
    expect(fresh(claims(undefined))).toBe(false)
    expect(fresh(claims([]))).toBe(false)
    expect(fresh(claims(['password']))).toBe(false)
    expect(fresh(claims([{ method: 'password' }]))).toBe(false)
    expect(fresh(claims([{ method: 'password', timestamp: '1' }]))).toBe(false)
    expect(fresh(claims([signedIn(1)], '00000000-0000-4000-8000-000000000001'))).toBe(false)
    expect(fresh(null)).toBe(false)
  })
})
