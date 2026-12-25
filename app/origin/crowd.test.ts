import { describe, expect, it } from 'vitest'

import { BODY_MAX_BYTES as SOUND_MAX_BYTES } from '../src/lib/engine-model/gateway'
import { SESSION_COOKIE_NAME } from '../src/lib/supabase/session-cookie'
import { STRETCH_MAX_BYTES } from '../src/lib/templates/content-repost/source-file'

import { isHeldToItsEnd, kindOf, sharesOf, type Kind } from './crowd'
import type { Share } from './places'
import { PASSAGE } from './stand-in'

const HERE = PASSAGE.address
const ELSEWHERE = '198.51.100.7'
/** A session as its cookie comes: in two pieces, beside others that say nothing of who asks. */
const session = (name: string): string =>
  `lang=ar; ${SESSION_COOKIE_NAME}.0=base64-${name}; ${SESSION_COOKIE_NAME}.1=rest-of-${name}; org=1`

const KINDS: readonly Kind[] = ['page', 'link', 'write']

type From = { readonly kind?: Kind; readonly address?: string; readonly cookie?: string }
const sharesFrom = ({ kind = 'page', address = HERE, cookie }: From): readonly Share[] =>
  sharesOf(kind, { cookie }, { ...PASSAGE, address })
/** How many of their shares two askers have in common. */
function inCommon(one: From, other: From): number {
  const names = sharesFrom(other).map(({ of }) => of)
  return sharesFrom(one).filter(({ of }) => names.includes(of)).length
}

const says = (length: number) => ({ 'content-length': String(length) })
const IN_PARTS = { 'transfer-encoding': 'chunked' }

describe('how long a write weighs', () => {
  it('is until it is answered for a stretch of a file, or whatever does not say how much it is', () => {
    expect(isHeldToItsEnd({ headers: says(STRETCH_MAX_BYTES) })).toBe(true)
    expect(isHeldToItsEnd({ headers: IN_PARTS })).toBe(true)
  })

  it('is no longer than others for a sound to be heard, of which an engine sends many at once', () => {
    expect(isHeldToItsEnd({ headers: says(SOUND_MAX_BYTES) })).toBe(false)
    expect(isHeldToItsEnd({ headers: says(SOUND_MAX_BYTES + 1) })).toBe(true)
  })
})

describe('what waits for a place', () => {
  const PAGES = [
    '/overview',
    '/login?next=%2Fruns',
    '/engines?_rsc=abc',
    '/invite/abc',
    '/',
    '/api',
  ]
  const SMALL = says(64 * 1024)
  const LARGE = says(64 * 1024 + 1)

  it('is a page, or a link of one that is fetched ahead', () => {
    for (const url of PAGES) {
      for (const method of ['GET', 'HEAD']) {
        expect(kindOf({ method, url, headers: {} }), url).toBe('page')
        expect(kindOf({ method, url, headers: { 'next-router-prefetch': '1' } }), url).toBe('link')
      }
    }
  })

  it('is a body that may be large, wherever it goes: the app takes it in before it judges it', () => {
    const doors = ['/api/clips/a/source', '/api/health', '/api/nothing-here', '/auth/nothing-here']
    for (const url of [...PAGES, ...doors]) {
      for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
        expect(kindOf({ method, url, headers: LARGE }), url).toBe('write')
        expect(kindOf({ method, url, headers: IN_PARTS }), url).toBe('write')
      }
    }
  })

  it('is no body that says it is small, so large ones never hold up a sign-in, a publication or a report', () => {
    const doors = ['/login', '/workflows/long-to-shorts', '/api/ops/agent', '/api/hooks/runs/1']
    for (const url of doors) {
      expect(kindOf({ method: 'POST', url, headers: SMALL }), url).toBe(null)
      expect(kindOf({ method: 'POST', url, headers: says(0) }), url).toBe(null)
    }
  })

  it('is never a clip, a sign-in coming back, a plain file or a call of the Worker’s own', () => {
    const others = [
      ['GET', '/api/clips/a/clip-1.mp4'],
      ['HEAD', '/api/clip-fetch/ticket'],
      ['GET', '/api/health'],
      ['GET', '/auth/facebook/callback?code=1'],
      ['GET', '/_next/static/chunks/main.js'],
      ['POST', '/api/internal/publishing'],
    ] as const
    for (const [method, url] of others) {
      expect(kindOf({ method, url, headers: LARGE }), url).toBe(null)
    }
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
    for (const kind of KINDS) {
      const [all, address, own] = sharesFrom({ cookie: session('me'), kind })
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

  it('is only who asks for the same: no press waits behind links, and no write behind pages', () => {
    const me = { cookie: session('me') }
    for (const kind of KINDS) {
      const others = KINDS.filter((one) => one !== kind)
      for (const other of others) {
        expect(inCommon({ ...me, kind }, { ...me, kind: other })).toBe(0)
      }
      expect(inCommon({ ...me, kind }, { ...me, kind })).toBe(3)
    }
  })
})
