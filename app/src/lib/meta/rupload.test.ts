import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { uploadClip } from './rupload'
import { REQUEST_BYTES_MAX, type ClipBytes } from '@/lib/publishing/clip-bytes'
import { byteAt, patternedClip } from '@/test/patterned-clip'

/**
 * A fake `fetch` plays Meta's resumable upload. What is pinned: an upload id checked before anything is sent, Meta's
 * answers read in its own words, and a clip past one request sent in requests declared to the clip's end, each going
 * on from what Meta holds.
 */

type Call = { url: URL; init: RequestInit | undefined }
let calls: Call[]

function respond(handler: (url: URL) => Response) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    if (init?.body instanceof ReadableStream) await new Response(init.body).arrayBuffer()
    calls.push({ url, init })
    return handler(url)
  })
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const auth = { token: 'page-token', appSecret: 'app-secret' }
/** A clip that cannot be opened a second time: a test whose upload never goes on from Meta's count. */
const noReopen = () => Promise.resolve(null)
const NOT_PROCESSED = { debug_info: { retriable: false, type: 'ProcessingFailedError', message: 'Request processing failed' } }

/** A clip whose bytes are all there. */
function clipOf(bytes: number[]): ClipBytes {
  return {
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(bytes))
        controller.close()
      },
    }),
    length: bytes.length,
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
    expect((await uploadClip('video-upload', '5/../6', auth, { body, length: 10 }, noReopen)).ok).toBe(false)
    expect(calls).toHaveLength(0)
    expect(released).toBe(true)
  })

  it('reads Meta’s refusal of an upload in its own words, whatever the status it came with', async () => {
    for (const status of [200, 400]) {
      respond(() => json(NOT_PROCESSED, status))
      expect(await uploadClip('ig-api-upload', '9001', auth, clipOf([1, 2]), noReopen)).toEqual({
        ok: false,
        error: { kind: 'rejected', status, code: null, detail: 'ProcessingFailedError: Request processing failed' },
      })
    }
  })

  it('keeps Meta’s answer for the log when it is neither a success nor a refusal', async () => {
    respond(() => json({ success: false }))
    expect(await uploadClip('ig-api-upload', '9001', auth, clipOf([1, 2]), noReopen)).toEqual({
      ok: false,
      error: { kind: 'malformed', detail: 'Meta answered the upload with neither a success nor a refusal: {"success":false}' },
    })
  })
})

/**
 * A clip larger than one request may carry (BUG-61): every Instagram and YouTube upload of 133 MB and more from the
 * Worker was cut 10 to 17 seconds in, while one of 97.5 MB went. Meta's pages (read 2026-12-17) show every request
 * running from its `offset` to the file's end (`file_size`), and resuming an upload that was cut from the count the
 * container reads back; a request that ends short of the file is refused (`PartialRequestError`), and on 2026-12-17
 * one of 99,614,720 bytes was answered with no success and left nothing to go on from. So each request is declared to
 * the clip's end and cut once its stretch has left, and the next goes on from what Meta holds.
 */
describe('uploadClip past one request', () => {
  const MAX = REQUEST_BYTES_MAX
  const TOTAL = MAX + 3
  const instantly = { drainMs: 0, readWaitsMs: [0, 0, 0] }

  type Received = { bytes: number; first: number | undefined; last: number | undefined; cut: boolean }
  type Sent = Received & { url: URL; headers: Headers }
  let sent: Sent[]
  let reads: URL[]

  /** A body read as a server reads one: to its end, or to where it was cut. */
  async function received(body: unknown): Promise<Received> {
    const got: Received = { bytes: 0, first: undefined, last: undefined, cut: false }
    if (!(body instanceof ReadableStream)) return got
    const reader = (body as ReadableStream<Uint8Array>).getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return got
        if (value.byteLength === 0) continue
        got.first ??= value[0]
        got.last = value[value.byteLength - 1]
        got.bytes += value.byteLength
      }
    } catch {
      return { ...got, cut: true }
    }
  }

  const urlOf = (input: RequestInfo | URL) => new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)

  /**
   * Meta as its pages describe it: a request whose offset is not what it holds is refused, one that ends short of the
   * file is refused and nothing of it kept, one that was cut keeps what arrived (`keeps` of it), and what it holds is
   * read back on the container (`bytes_transferred`) or the video (`bytes_transfered`).
   */
  function meta(door: 'container' | 'video', keeps: (arrived: number) => number = (arrived) => arrived) {
    let held = 0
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
      if (got.cut) {
        if (offset === held) held += keeps(got.bytes)
        throw new TypeError('Network connection lost.')
      }
      if (offset !== held) return json({ debug_info: { retriable: false, type: 'OffsetInvalidError', message: 'Request starting offset is invalid' } }, 400)
      if (offset + got.bytes !== Number(headers.get('file_size'))) {
        return json({ debug_info: { retriable: true, type: 'PartialRequestError', message: 'Partial request (did not match length of file)' } }, 400)
      }
      held = offset + got.bytes
      return json({ success: true, message: 'Upload successful.' })
    })
  }

  it('declares each request to the clip’s end, cuts it once its stretch has left, and goes on from what Meta holds', async () => {
    meta('container')
    expect(await uploadClip('ig-api-upload', '9001', auth, patternedClip(TOTAL), noReopen, instantly)).toEqual({ ok: true, value: undefined })
    expect(sent.map(({ headers, bytes, first, last, cut }) => [headers.get('offset'), headers.get('file_size'), bytes, first, last, cut])).toEqual([
      ['0', String(TOTAL), MAX, byteAt(0), byteAt(MAX - 1), true],
      [String(MAX), String(TOTAL), 3, byteAt(MAX), byteAt(TOTAL - 1), false],
    ])
    expect(sent.every(({ url, headers }) => url.href === 'https://rupload.facebook.com/ig-api-upload/v25.0/9001' && headers.get('authorization') === `OAuth ${auth.token}`)).toBe(true)
    expect(reads.map((url) => [url.pathname, url.searchParams.get('fields')])).toEqual([['/v25.0/9001', 'video_status']])
  })

  it('reads the clip again and goes on from Meta’s count when Meta kept less than a cut request carried', async () => {
    meta('container', (arrived) => arrived - 4096)
    const reopen = vi.fn(async () => patternedClip(TOTAL))
    expect(await uploadClip('ig-api-upload', '9001', auth, patternedClip(TOTAL), reopen, instantly)).toEqual({ ok: true, value: undefined })
    const resumedAt = MAX - 4096
    expect(reopen).toHaveBeenCalledTimes(1)
    expect(sent.map(({ headers, bytes, first, cut }) => [headers.get('offset'), bytes, first, cut])).toEqual([
      ['0', MAX, byteAt(0), true],
      [String(resumedAt), TOTAL - resumedAt, byteAt(resumedAt), false],
    ])
    // Meta never came to hold the whole stretch, so it was asked after every wait
    expect(reads).toHaveLength(instantly.readWaitsMs.length)
  })

  it('stops in words that say what Meta holds when a cut request left it holding nothing, reading the clip no further', async () => {
    meta('container', () => 0)
    const reopen = vi.fn(async () => patternedClip(TOTAL))
    const answer = await uploadClip('ig-api-upload', '9001', auth, patternedClip(TOTAL), reopen, instantly)
    expect(answer).toMatchObject({ ok: false, error: { kind: 'malformed' } })
    expect(answer.ok ? '' : answer.error.detail).toBe(
      `Meta holds 0 of ${TOTAL} bytes (uploading phase in_progress) after a request from byte 0 that carried ${MAX}; it was cut once its stretch had left.`,
    )
    expect([sent.length, reads.length, reopen.mock.calls.length]).toEqual([1, instantly.readWaitsMs.length, 0])
  })

  it('reads a Facebook video’s bytes_transfered, as Meta spells it there', async () => {
    meta('video')
    expect(await uploadClip('video-upload', '555', auth, patternedClip(TOTAL), noReopen, instantly)).toEqual({ ok: true, value: undefined })
    expect(reads.map((url) => [url.pathname, url.searchParams.get('fields')])).toEqual([['/v25.0/555', 'status']])
    expect(sent.map(({ headers }) => headers.get('offset'))).toEqual(['0', String(MAX)])
  })

  it('asks nothing more of Meta when a request is refused for the sign-in, not the file', async () => {
    sent = []
    reads = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = urlOf(input)
      if (url.hostname !== 'rupload.facebook.com') reads.push(url)
      return json({ error: { message: 'Error validating access token', code: 190 } }, 401)
    })
    expect(await uploadClip('ig-api-upload', '9001', auth, patternedClip(TOTAL), noReopen, instantly)).toEqual({
      ok: false,
      error: { kind: 'expired', detail: 'Error validating access token' },
    })
    expect(reads).toHaveLength(0)
  })
})
