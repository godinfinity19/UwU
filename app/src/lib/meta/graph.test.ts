import { createHmac } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { platformLogLine } from '@/lib/publishing/platform-error'

import { MAX_ANSWER_BYTES, appSecretProof, graphCall, graphErrorOf } from './graph'

/**
 * Tested at its boundary: a fake `fetch` plays Meta. What is pinned is what every publishing call relies on —
 * the token never leaves without its proof, a write is never sent twice, an answer is never trusted unread,
 * and Meta's error codes become the few kinds a caller acts on.
 */

type Call = { url: URL; init: RequestInit | undefined }
let calls: Call[]

function respond(handler: (url: URL, init: RequestInit | undefined) => Response | Promise<Response>) {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    calls.push({ url, init })
    return Promise.resolve(handler(url, init))
  })
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const auth = { token: 'page-token', appSecret: 'app-secret' }
const anything = z.object({ ok: z.boolean() })

beforeEach(() => {
  calls = []
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('graphErrorOf — what Meta’s refusal means for the caller', () => {
  it('reads a token Meta no longer accepts as expired, whatever the status', () => {
    expect(graphErrorOf(400, JSON.stringify({ error: { message: 'Error validating access token', code: 190 } }))).toEqual({
      kind: 'expired',
      detail: 'Error validating access token',
    })
    expect(graphErrorOf(401, JSON.stringify({ error: { message: 'Session expired', code: 102 } })).kind).toBe('expired')
  })

  it('reads a missing permission, too many calls, and anything else with its code', () => {
    expect(graphErrorOf(403, JSON.stringify({ error: { message: 'Requires pages_manage_posts', code: 200 } })).kind).toBe('permission')
    expect(graphErrorOf(400, JSON.stringify({ error: { message: 'No permission', code: 10 } })).kind).toBe('permission')
    expect(graphErrorOf(400, JSON.stringify({ error: { message: 'Page request limit reached', code: 32 } })).kind).toBe('limit')
    expect(graphErrorOf(400, JSON.stringify({ error: { message: 'Invalid parameter', code: 100 } }))).toEqual({
      kind: 'rejected',
      status: 400,
      code: 100,
      detail: 'Invalid parameter',
    })
  })

  it('prefers the words Meta writes for people, and keeps an answer that is not JSON as one line', () => {
    expect(graphErrorOf(400, JSON.stringify({ error: { message: 'raw', error_user_msg: 'The video is too long.', code: 100 } })).detail).toBe(
      'The video is too long.',
    )
    expect(graphErrorOf(502, 'Bad gateway\nupstream')).toEqual({ kind: 'rejected', status: 502, code: null, detail: 'Bad gateway' })
  })
})

describe('platformLogLine — what of a Meta refusal the server’s log keeps (ADR-108)', () => {
  it('keeps Meta’s own words, with the status and the code when Meta gave them', () => {
    expect(platformLogLine({ kind: 'rejected', status: 400, code: 352, detail: 'The video format is not supported.' })).toBe(
      'rejected (HTTP 400, code 352): The video format is not supported.',
    )
    expect(platformLogLine({ kind: 'rejected', status: 502, code: null, detail: 'Bad gateway' })).toBe('rejected (HTTP 502): Bad gateway')
    expect(platformLogLine({ kind: 'permission', detail: 'Requires instagram_content_publish' })).toBe('permission: Requires instagram_content_publish')
    expect(platformLogLine({ kind: 'malformed', detail: 'Meta answered with a body that is not JSON.' })).toBe(
      'malformed: Meta answered with a body that is not JSON.',
    )
  })

  /**
   * A request that did not reach Meta keeps its words, which say where it was lost (BUG-61: a bare `unreachable` hid
   * which request of an upload failed), and never an address's query, where a read carries its token (BUG-32).
   */
  it('keeps the words of a request that did not reach Meta, every address in them without its query', () => {
    const address = 'https://graph.facebook.com/v25.0/555?fields=status&access_token=kept-out-of-the-log'
    const line = platformLogLine({ kind: 'unreachable', detail: `connection lost: ${address}` })
    expect(line).toBe('unreachable: connection lost: https://graph.facebook.com/v25.0/555')
    expect(line).not.toContain('kept-out-of-the-log')
  })
})

describe('appSecretProof', () => {
  it('is the HMAC-SHA256 of the token under the app secret, in hex', async () => {
    const expected = createHmac('sha256', 'app-secret').update('page-token').digest('hex')
    expect(await appSecretProof('page-token', 'app-secret')).toBe(expected)
  })
})

describe('graphCall', () => {
  it('sends a read’s token and its proof in the query, to the pinned version', async () => {
    respond(() => json({ ok: true }))
    const answer = await graphCall({ method: 'GET', path: '/me/accounts', params: { fields: 'id' }, auth }, anything)
    expect(answer).toEqual({ ok: true, value: { ok: true } })
    const call = calls[0]
    expect(call ? call.url.origin + call.url.pathname : null).toBe('https://graph.facebook.com/v25.0/me/accounts')
    expect(call?.url.searchParams.get('access_token')).toBe('page-token')
    expect(call?.url.searchParams.get('appsecret_proof')).toBe(createHmac('sha256', 'app-secret').update('page-token').digest('hex'))
    expect(call?.init?.redirect).toBe('manual')
  })

  it('sends a write’s token in its body, never in the address', async () => {
    respond(() => json({ ok: true }))
    await graphCall({ method: 'POST', path: '/1/video_reels', params: { upload_phase: 'start' }, auth }, anything)
    const call = calls[0]
    expect(call?.url.search).toBe('')
    const body = new URLSearchParams(String(call?.init?.body))
    expect(body.get('access_token')).toBe('page-token')
    expect(body.get('upload_phase')).toBe('start')
  })

  it('never sends a write twice: a network failure comes back as unreachable after one try', async () => {
    vi.stubGlobal('fetch', () => {
      calls.push({ url: new URL('https://graph.facebook.com'), init: undefined })
      return Promise.reject(new TypeError('fetch failed'))
    })
    const answer = await graphCall({ method: 'POST', path: '/1/media_publish', params: { creation_id: '2' }, auth }, anything)
    expect(answer).toEqual({ ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } })
    expect(calls).toHaveLength(1)
  })

  it('refuses a path that could add a query or climb, without calling Meta', async () => {
    respond(() => json({ ok: true }))
    for (const path of ['/me?fields=token', '/../oauth', 'me/accounts', '/1/media publish']) {
      const answer = await graphCall({ method: 'GET', path, auth }, anything)
      expect(answer.ok).toBe(false)
    }
    expect(calls).toHaveLength(0)
  })

  it('does not follow a redirect, does not read past 1 MB, and does not trust an answer of another shape', async () => {
    respond(() => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example/' } }))
    expect(await graphCall({ method: 'GET', path: '/me', auth }, anything)).toMatchObject({ ok: false, error: { kind: 'rejected', status: 302 } })

    respond(() => new Response('x'.repeat(MAX_ANSWER_BYTES + 1), { status: 200 }))
    expect(await graphCall({ method: 'GET', path: '/me', auth }, anything)).toMatchObject({ ok: false, error: { kind: 'malformed' } })

    respond(() => json({ something: 'else' }))
    expect(await graphCall({ method: 'GET', path: '/me', auth }, anything)).toMatchObject({ ok: false, error: { kind: 'malformed' } })
  })
})
