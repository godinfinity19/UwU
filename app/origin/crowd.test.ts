import { describe, expect, it } from 'vitest'

import { SESSION_COOKIE_NAME } from '../src/lib/supabase/session-cookie'

import { isPage, sharesOf } from './crowd'
import type { Share } from './places'
import { PASSAGE } from './stand-in'

const HERE = PASSAGE.address
const ELSEWHERE = '198.51.100.7'
/** A session as its cookie comes: in two pieces, beside others that say nothing of who asks. */
const session = (name: string): string =>
  `lang=ar; ${SESSION_COOKIE_NAME}.0=base64-${name}; ${SESSION_COOKIE_NAME}.1=rest-of-${name}; org=1`

type From = { readonly address?: string; readonly cookie?: string; readonly ahead?: boolean }
function sharesFrom({ address = HERE, cookie, ahead = false }: From): readonly Share[] {
  const headers = { cookie, ...(ahead && { 'next-router-prefetch': '1' }) }
  return sharesOf(headers, { ...PASSAGE, address })
}
/** How many of their shares two askers have in common. */
function inCommon(one: From, other: From): number {
  const names = sharesFrom(other).map(({ of }) => of)
  return sharesFrom(one).filter(({ of }) => names.includes(of)).length
}

describe('what waits for a place', () => {
  it('is a page somebody looks at', () => {
    const pages = [
      '/overview',
      '/login?next=%2Fruns',
      '/engines?_rsc=abc',
      '/invite/abc',
      '/',
      '/api',
    ]
    for (const url of pages) {
      for (const method of ['GET', 'HEAD']) expect(isPage({ method, url }), url).toBe(true)
    }
  })

  it('is never a write, a clip, an upload, a sign-in coming back or a call of the Worker’s own', () => {
    const others = [
      ['POST', '/overview'],
      ['PUT', '/api/uploads/1'],
      ['GET', '/api/clips/a/clip-1.mp4'],
      ['HEAD', '/api/clip-fetch/ticket'],
      ['POST', '/api/internal/publishing'],
      ['GET', '/api/health'],
      ['GET', '/auth/facebook/callback?code=1'],
      ['GET', '/_next/static/chunks/main.js'],
    ] as const
    for (const [method, url] of others) expect(isPage({ method, url }), url).toBe(false)
  })
})

describe('who counts together', () => {
  it('is everybody, then whoever has one address, then whoever has one session', () => {
    const me = { cookie: session('me') }
    expect(inCommon(me, me)).toBe(3)
    expect(inCommon(me, { cookie: session('you') })).toBe(2)
    expect(inCommon(me, { ...me, address: ELSEWHERE })).toBe(2)
    expect(inCommon(me, { cookie: session('you'), address: ELSEWHERE })).toBe(1)
    expect(inCommon({}, { address: ELSEWHERE })).toBe(1)
  })

  it('leaves room for the rest, however many ask: a session has less than an address, and it less than all', () => {
    for (const ahead of [false, true]) {
      const [all, address, own] = sharesFrom({ cookie: session('me'), ahead })
      for (const room of ['places', 'line'] as const) {
        const [most = 0, some = 0, few = 0] = [all?.[room], address?.[room], own?.[room]]
        expect([few > 0, some > few, most > some]).toEqual([true, true, true])
      }
    }
  })

  it('knows a session by its whole cookie, and by no other', () => {
    const me = session('me')
    expect(inCommon({ cookie: me }, { cookie: `theme=x; ${me}; more=1` })).toBe(3)
    expect(inCommon({ cookie: me }, { cookie: me.replace('rest-of-me', 'another') })).toBe(2)
    for (const cookie of [
      'lang=ar',
      `${SESSION_COOKIE_NAME}-code-verifier=abc`,
      `x${SESSION_COOKIE_NAME}=abc`,
    ]) {
      expect(sharesFrom({ cookie }), cookie).toHaveLength(2)
    }
  })

  it('never keeps a session’s cookie itself', () => {
    expect(JSON.stringify(sharesFrom({ cookie: session('me') }))).not.toContain('base64-me')
  })

  it('takes a home’s many IPv6 addresses for the one network they are', () => {
    expect(inCommon({ address: '2001:db8:1:2::1' }, { address: '2001:db8:1:2:aaaa::9' })).toBe(2)
    expect(inCommon({ address: '2001:db8:1:2::1' }, { address: '2001:db8:1:3::1' })).toBe(1)
  })

  it('never takes a page’s place for what a browser fetches ahead of a press', () => {
    const me = { cookie: session('me') }
    expect(inCommon(me, { ...me, ahead: true })).toBe(0)
    expect(inCommon({ ...me, ahead: true }, { ...me, ahead: true })).toBe(3)
  })
})
