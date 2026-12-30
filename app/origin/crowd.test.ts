import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { BODY_MAX_BYTES } from '../src/lib/engine-model/gateway'
import { PROOF_BODY_BYTES } from '../src/lib/origin/proof-body'
import { SESSION_COOKIE_NAME } from '../src/lib/supabase/session-cookie'
import { STRETCH_MAX_BYTES } from '../src/lib/templates/content-repost/source-file'

import { kindOf, sharesOf } from './crowd'
import type { Share } from './places'
import { AT_DOOR, DRAWN, IN_APP, LARGEST, type Heavy, type Rooms } from './rooms'
import { PASSAGE } from './stand-in'

const HERE = PASSAGE.address
const ELSEWHERE = '198.51.100.7'
/** A session as its cookie comes: in two pieces, beside others that say nothing of who asks. */
const session = (name: string): string =>
  `lang=ar; ${SESSION_COOKIE_NAME}.0=base64-${name}; ${SESSION_COOKIE_NAME}.1=rest-of-${name}; org=1`

type From = {
  readonly name?: string
  readonly rooms?: Rooms
  readonly address?: string
  readonly cookie?: string
}
const sharesFrom = ({
  name = 'page',
  rooms = DRAWN.page,
  address = HERE,
  cookie,
}: From): readonly Share[] => sharesOf(name, rooms, { cookie }, { ...PASSAGE, address })
/** How many of their shares two askers have in common. */
function inCommon(one: From, other: From): number {
  const names = sharesFrom(other).map(({ of }) => of)
  return sharesFrom(one).filter(({ of }) => names.includes(of)).length
}

const says = (length: number) => ({ 'content-length': String(length) })
const IN_PARTS = { 'transfer-encoding': 'chunked' }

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
    const doors = [
      '/api/health',
      '/api/nothing-here',
      '/auth/nothing-here',
      '/api/clips/a/b/source',
    ]
    for (const url of [...PAGES, ...doors]) {
      for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
        expect(kindOf({ method, url, headers: LARGE }), url).toBe('write')
        expect(kindOf({ method, url, headers: IN_PARTS }), url).toBe('write')
      }
    }
  })

  it('is the body the switch to our server is proven with, which goes in as an upload does', () => {
    const asked = { method: 'POST', url: '/api/health?home=ovh', headers: says(PROOF_BODY_BYTES) }
    expect(kindOf(asked)).toBe('write')
    expect(PROOF_BODY_BYTES).toBeLessThan(LARGEST.write)
  })

  it('is a sound where an engine asks the model, and a file where a run’s own goes', () => {
    for (const headers of [LARGE, IN_PARTS]) {
      for (const [url, kind] of [
        ['/api/engine-model', 'sound'],
        ['/api/engine-model?n=1', 'sound'],
        ['/api/engine-models', 'write'],
        ['/api/clips/4f1c/source?offset=0&total=9', 'file'],
        ['/api/clips/4f1c/source', 'file'],
        ['/api/clips/4f1c/sources', 'write'],
      ] as const) {
        expect(kindOf({ method: 'POST', url, headers }), url).toBe(kind)
      }
    }
  })

  it('is no body that says it is small, so large ones never hold up a sign-in, a publication or a report', () => {
    const doors = ['/login', '/workflows/long-to-shorts', '/api/ops/agent', '/api/engine-model']
    for (const url of doors) {
      expect(kindOf({ method: 'POST', url, headers: SMALL }), url).toBe(null)
      expect(kindOf({ method: 'POST', url, headers: says(0) }), url).toBe(null)
      // neither a length nor parts: there is no body
      expect(kindOf({ method: 'OPTIONS', url, headers: {} }), url).toBe(null)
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

  it('is whoever brings no session, all together, where a body is taken in for them', () => {
    const file = { name: 'file', rooms: AT_DOOR.file }
    expect(inCommon(file, { ...file, address: ELSEWHERE })).toBe(2)
    expect(inCommon(file, { ...file, address: ELSEWHERE, cookie: session('me') })).toBe(1)
    expect(sharesFrom({ ...file, cookie: session('me') })).toHaveLength(3)
  })

  it('knows a session by its whole cookie, and by no other', () => {
    const me = session('me')
    expect(inCommon({ cookie: me }, { cookie: `theme=x; ${me}; more=1` })).toBe(3)
    expect(inCommon({ cookie: me }, { cookie: me.replace('rest-of-me', 'another') })).toBe(2)
    for (const cookie of [
      'lang=ar',
      `${SESSION_COOKIE_NAME}-code-verifier=abc`,
      `x${SESSION_COOKIE_NAME}=abc`,
      `${SESSION_COOKIE_NAME}=`,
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

  it('never takes IPv4 addresses for one network because they are written as IPv6', () => {
    expect(inCommon({ address: '::ffff:203.0.113.7' }, { address: '::ffff:198.51.100.7' })).toBe(1)
  })

  it('is only who asks for the same: no press waits behind links, and no write behind pages', () => {
    const me = { cookie: session('me') }
    expect(inCommon({ ...me, name: 'page' }, { ...me, name: 'link' })).toBe(0)
    expect(inCommon({ ...me, name: 'link' }, { ...me, name: 'link' })).toBe(3)
  })
})

describe('the rooms', () => {
  const ROOMS = [...Object.values(DRAWN), ...Object.values(AT_DOOR), ...Object.values(IN_APP)]

  it('leave some for the rest, however much one asks for: a session has less than an address, and it less than all', () => {
    for (const { all, address, session: own, stranger } of ROOMS) {
      for (const room of ['places', 'line'] as const) {
        expect([all[room] > address[room], address[room] > 0]).toEqual([true, true])
        for (const less of [own, stranger]) {
          if (less) expect([address[room] > less[room], less[room] > 0]).toEqual([true, true])
        }
      }
    }
  })

  it('have a place for the largest body there may be, whoever sends it, or it would wait for nothing', () => {
    for (const [kind, largest] of Object.entries(LARGEST) as [Heavy, number][]) {
      for (const { all, address, session: own = all, stranger = all } of [
        AT_DOOR[kind],
        IN_APP[kind],
      ]) {
        for (const { places } of [all, address, own, stranger]) {
          expect(places, kind).toBeGreaterThanOrEqual(largest)
        }
      }
    }
  })

  it('leave a third of the door to others than any two addresses, but for the sounds an engine sends all at once', () => {
    for (const { all, address } of [AT_DOOR.file, AT_DOOR.write]) {
      expect(all.places - 2 * address.places).toBeGreaterThanOrEqual(all.places / 3)
    }
  })

  it('take no body in that its door in the app would refuse, and every one it takes', () => {
    const config = readFileSync(new URL('../next.config.mjs', import.meta.url), 'utf8')
    const action = /bodySizeLimit: '(\d+)mb'/.exec(config)?.[1]
    expect(LARGEST).toEqual({
      sound: BODY_MAX_BYTES,
      file: STRETCH_MAX_BYTES,
      write: Number(action) * 1024 * 1024,
    })
  })
})
