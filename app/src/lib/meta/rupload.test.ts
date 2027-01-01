import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { uploadClip, type MetaSource } from './rupload'
import { REQUEST_BYTES_MAX, type ClipBytes, type Reopen } from '@/lib/publishing/clip-bytes'
import { byteAt, patternedClip } from '@/test/patterned-clip'

/**
 * A fake `fetch` plays Meta's resumable upload. What is pinned: an upload id checked before anything is sent, Meta's
 * answers read in its own words, a clip one request can carry sent in that request and asked about when it is lost,
 * and a larger clip handed to Meta as an address it fetches the clip from itself (ADR-172), never sent in parts.
 */

type Call = { url: URL; init: RequestInit | undefined }
let calls: Call[]

const urlOf = (input: RequestInfo | URL) => new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)

function respond(handler: (url: URL) => Response) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlOf(input)
    if (init?.body instanceof ReadableStream) await new Response(init.body).arrayBuffer()
    calls.push({ url, init })
    return handler(url)
  })
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const auth = { token: 'a-page-token', appSecret: 'app-secret' }
/** A clip that cannot be opened a second time: a test whose upload never goes on from Meta's count. */
const noReopen = () => Promise.resolve(null)
const NOT_PROCESSED = { debug_info: { retriable: false, type: 'ProcessingFailedError', message: 'Request processing failed' } }
/** An address of ours a clip is fetched from; its ticket rides in the query. */
const ADDRESS = 'https://dashboard.example.com/api/clip-fetch/clip-1.mp4?t=v1.claims.signature'

/** A clip sent as its bytes; an upload never asks for its address, which is for a send after a refusal (`reels.ts`). */
const bytes = (clip: ClipBytes, reopen: Reopen = noReopen): MetaSource => ({ kind: 'bytes', clip, reopen, address: async () => null })
const address: MetaSource = { kind: 'address', url: ADDRESS }

/** A clip whose bytes are all there. */
function clipOf(values: number[]): ClipBytes {
  return {
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(values))
        controller.close()
      },
    }),
    length: values.length,
  }
}

beforeEach(() => {
  calls = []
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('uploadClip', () => {
  it('refuses an upload id Meta should not have given, and lets the clip go without sending it', async () => {
    respond(() => json({ success: true }))
    let released = false
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1]))
      },
      cancel() {
        released = true
      },
    })
    expect((await uploadClip('video-upload', '5/../6', auth, bytes({ body, length: 10 }))).ok).toBe(false)
    expect((await uploadClip('video-upload', '5/../6', auth, address)).ok).toBe(false)
    expect(calls).toHaveLength(0)
    expect(released).toBe(true)
  })

  it('sends a clip one request can carry in that request, from its first byte to its end', async () => {
    respond(() => json({ success: true, message: 'Upload successful.' }))
    expect(await uploadClip('ig-api-upload', '9001', auth, bytes(clipOf([1, 2, 3])))).toEqual({ ok: true, value: undefined })
    expect(calls).toHaveLength(1)
    const headers = new Headers(calls[0]?.init?.headers)
    expect(calls[0]?.url.href).toBe('https://rupload.facebook.com/ig-api-upload/v25.0/9001')
    expect([headers.get('authorization'), headers.get('offset'), headers.get('file_size'), headers.get('file_url')]).toEqual([`OAuth ${auth.token}`, '0', '3', null])
  })

  it('reads Meta’s refusal of an upload in its own words, whatever the status it came with', async () => {
    for (const status of [200, 400]) {
      respond(() => json(NOT_PROCESSED, status))
      expect(await uploadClip('ig-api-upload', '9001', auth, bytes(clipOf([1, 2])))).toEqual({
        ok: false,
        error: { kind: 'rejected', status, code: null, detail: 'ProcessingFailedError: Request processing failed' },
      })
    }
  })

  it('keeps Meta’s answer for the log when it is neither a success nor a refusal', async () => {
    respond(() => json({ success: false }))
    expect(await uploadClip('ig-api-upload', '9001', auth, bytes(clipOf([1, 2])))).toEqual({
      ok: false,
      error: { kind: 'malformed', detail: 'Meta answered the upload with neither a success nor a refusal: {"success":false}' },
    })
  })

  /**
   * Meta keeps no byte of a request the Worker cuts (BUG-61, measured on 2026-12-17: 0 of 144,079,417 bytes held, 18 s
   * after a request cut at 95 MiB), and no request of ours may carry more than 95 MiB. A clip past that goes to Meta as
   * an address (`metaSourceFor`); one that comes as bytes anyway is refused here before a byte leaves.
   */
  it('refuses a clip past what one request may carry as bytes, and lets it go without sending any of it', async () => {
    respond(() => json({ success: true }))
    let released = false
    const answer = await uploadClip('ig-api-upload', '9001', auth, bytes(patternedClip(REQUEST_BYTES_MAX + 1, { cancel: () => (released = true) })))
    expect(answer).toEqual({
      ok: false,
      error: { kind: 'malformed', detail: `A clip of ${REQUEST_BYTES_MAX + 1} bytes goes to Meta as an address: no request may carry more than ${REQUEST_BYTES_MAX}.` },
    })
    expect(calls).toHaveLength(0)
    expect(released).toBe(true)
  })
})

/**
 * A clip Meta fetches itself (ADR-172): both rupload doors take a hosted file as `file_url` and no body ("Upload a
 * public hosted video" on Instagram's page, "Upload a Hosted File" on Facebook Reels', read 2026-12-17), and answer it
 * as they answer bytes.
 */
describe('uploadClip from an address', () => {
  it('hands Meta the address in file_url, with no body, no offset and no size', async () => {
    respond(() => json({ success: true, message: 'Upload successful.' }))
    for (const door of ['ig-api-upload', 'video-upload'] as const) {
      calls = []
      expect(await uploadClip(door, '9001', auth, address)).toEqual({ ok: true, value: undefined })
      const [call] = calls
      const headers = new Headers(call?.init?.headers)
      expect(call?.url.href).toBe(`https://rupload.facebook.com/${door}/v25.0/9001`)
      expect([call?.init?.method, call?.init?.body, call?.init?.redirect]).toEqual(['POST', undefined, 'manual'])
      expect([headers.get('authorization'), headers.get('file_url'), headers.get('offset'), headers.get('file_size')]).toEqual([`OAuth ${auth.token}`, ADDRESS, null, null])
    }
  })

  it('reads Meta’s refusal of a fetched file in its own words', async () => {
    respond(() => json({ debug_info: { retriable: false, type: 'ProcessingFailedError', message: 'Failed to download video from URL' } }))
    expect(await uploadClip('ig-api-upload', '9001', auth, address)).toEqual({
      ok: false,
      error: { kind: 'rejected', status: 200, code: null, detail: 'ProcessingFailedError: Failed to download video from URL' },
    })
  })

  it('says Meta could not be asked when the request never reached it', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Network connection lost.')
    })
    expect(await uploadClip('ig-api-upload', '9001', auth, address)).toEqual({
      ok: false,
      error: { kind: 'unreachable', detail: 'Meta could not be asked to fetch the clip: Network connection lost.' },
    })
  })
})

/**
 * The one request of a clip can be lost on the way, or its answer cut off, after Meta took all or part of it: Meta's
 * page describes resuming an interrupted upload from the count it reads back. So Meta is asked what it holds before
 * the upload is failed.
 */
describe('uploadClip when its request is lost', () => {
  const TOTAL = 3 * 1024
  const instantly = { readWaitsMs: [0, 0, 0] }

  type Sent = { url: URL; headers: Headers; bytes: number; first: number | undefined }
  let sent: Sent[]
  let reads: URL[]

  /** A body read to its end, as a server reads one. */
  async function received(body: unknown): Promise<{ bytes: number; first: number | undefined }> {
    if (!(body instanceof ReadableStream)) return { bytes: 0, first: undefined }
    const all = new Uint8Array(await new Response(body as ReadableStream<Uint8Array>).arrayBuffer())
    return { bytes: all.byteLength, first: all[0] }
  }

  /** An answer whose body the network cut before it ended. */
  const cutOffAnswer = () =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"succ'))
          controller.error(new TypeError('Network connection lost.'))
        },
      }),
      { status: 200 },
    )

  /**
   * Meta as its pages describe it, its first request lost on the way (`thrown`) or its answer cut off (`cutAnswer`)
   * after it kept `keeps` of what arrived; a request after it is answered as Meta would, and what Meta holds is read
   * back on the container (`bytes_transferred`) or the video (`bytes_transfered`).
   */
  function meta(door: 'container' | 'video', keeps: (arrived: number) => number, how: 'thrown' | 'cutAnswer') {
    let held = 0
    let lost = false
    sent = []
    reads = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = urlOf(input)
      if (url.hostname !== 'rupload.facebook.com') {
        reads.push(url)
        const phase = { status: held === TOTAL ? 'complete' : 'in_progress' }
        return door === 'container'
          ? json({ id: '9001', video_status: { uploading_phase: { ...phase, bytes_transferred: held } } })
          : json({ id: '555', status: { uploading_phase: { ...phase, bytes_transfered: held } } })
      }
      const headers = new Headers(init?.headers)
      const got = await received(init?.body)
      sent.push({ url, headers, ...got })
      const offset = Number(headers.get('offset'))
      if (!lost && offset === held) {
        lost = true
        held += keeps(got.bytes)
        if (how === 'cutAnswer') return cutOffAnswer()
        throw new TypeError('Network connection lost.')
      }
      if (offset !== held) return json({ debug_info: { retriable: false, type: 'OffsetInvalidError', message: 'Request starting offset is invalid' } }, 400)
      held = offset + got.bytes
      return json({ success: true, message: 'Upload successful.' })
    })
  }

  it('finishes when Meta holds the whole clip after all', async () => {
    for (const how of ['thrown', 'cutAnswer'] as const) {
      meta('container', (arrived) => arrived, how)
      const reopen = vi.fn(async () => patternedClip(TOTAL))
      expect(await uploadClip('ig-api-upload', '9001', auth, bytes(patternedClip(TOTAL), reopen), instantly)).toEqual({ ok: true, value: undefined })
      expect([sent.length, reads.length, reopen.mock.calls.length]).toEqual([1, 1, 0])
      expect(reads.map((url) => [url.pathname, url.searchParams.get('fields')])).toEqual([['/v25.0/9001', 'video_status']])
    }
  })

  it('reads the clip again and goes on from Meta’s count when Meta holds part of it', async () => {
    meta('container', (arrived) => arrived - 2, 'thrown')
    const reopen = vi.fn(async () => patternedClip(TOTAL))
    expect(await uploadClip('ig-api-upload', '9001', auth, bytes(patternedClip(TOTAL), reopen), instantly)).toEqual({ ok: true, value: undefined })
    expect(reopen).toHaveBeenCalledTimes(1)
    expect(sent.map(({ headers, bytes: count, first }) => [headers.get('offset'), headers.get('file_size'), count, first])).toEqual([
      ['0', String(TOTAL), TOTAL, byteAt(0)],
      [String(TOTAL - 2), String(TOTAL), 2, byteAt(TOTAL - 2)],
    ])
  })

  it('stops as unreachable, in words that say what Meta holds and what the request met, when Meta holds none of it', async () => {
    meta('container', () => 0, 'thrown')
    const answer = await uploadClip('ig-api-upload', '9001', auth, bytes(patternedClip(TOTAL)), instantly)
    const met = `Meta holds 0 of ${TOTAL} bytes \\(uploading phase in_progress\\) after a request from byte 0 that carried ${TOTAL}; it was lost on the way \\(Network connection lost\\.\\)\\.`
    // and where the upload stood, as every request lost on the way says it (`sendResumable`)
    const where = `\\(request 1 from byte 0: ${TOTAL} of its ${TOTAL} bytes read from the engine in \\d+\\.\\d s\\)`
    expect(answer).toEqual({ ok: false, error: { kind: 'unreachable', detail: expect.stringMatching(new RegExp(`^${met} ${where}$`)) } })
    // Meta never came to hold the clip, so it was asked after every wait
    expect(reads).toHaveLength(instantly.readWaitsMs.length)
  })

  it('says its count could not be read, and after which request, when Meta cannot be asked', async () => {
    sent = []
    reads = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = urlOf(input)
      if (url.hostname !== 'rupload.facebook.com') {
        reads.push(url)
        return json({ error: { message: 'Service temporarily unavailable' } }, 503)
      }
      sent.push({ url, headers: new Headers(init?.headers), ...(await received(init?.body)) })
      throw new TypeError('Network connection lost.')
    })
    const answer = await uploadClip('ig-api-upload', '9001', auth, bytes(patternedClip(TOTAL)), instantly)
    expect(answer).toMatchObject({ ok: false, error: { kind: 'rejected', status: 503 } })
    expect(answer.ok ? '' : answer.error.detail).toMatch(/^Meta’s count could not be read after a request from byte 0: Service temporarily unavailable/)
  })

  it('reads a Facebook video’s bytes_transfered, as Meta spells it there', async () => {
    meta('video', (arrived) => arrived, 'thrown')
    expect(await uploadClip('video-upload', '555', auth, bytes(patternedClip(TOTAL)), instantly)).toEqual({ ok: true, value: undefined })
    expect(reads.map((url) => [url.pathname, url.searchParams.get('fields')])).toEqual([['/v25.0/555', 'status']])
  })

  it('asks nothing more of Meta when a request is refused for the sign-in, not the file', async () => {
    reads = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = urlOf(input)
      if (url.hostname !== 'rupload.facebook.com') reads.push(url)
      return json({ error: { message: 'Error validating access token', code: 190 } }, 401)
    })
    expect(await uploadClip('ig-api-upload', '9001', auth, bytes(patternedClip(TOTAL)), instantly)).toEqual({
      ok: false,
      error: { kind: 'expired', detail: 'Error validating access token' },
    })
    expect(reads).toHaveLength(0)
  })
})
