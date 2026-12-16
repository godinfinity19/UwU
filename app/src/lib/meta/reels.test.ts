import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  facebookLink,
  instagramContainerStatus,
  instagramLink,
  pageReelProgress,
  publishInstagramContainer,
  publishPageReel,
  reelStateOf,
  startInstagramReel,
  uploadClip,
} from './reels'
import { REQUEST_BYTES_MAX, type ClipBytes } from '@/lib/publishing/clip-bytes'
import { byteAt, drained, patternedClip } from '@/test/patterned-clip'

/**
 * A fake `fetch` plays Meta. What is pinned: the three steps of a Page Reel and the container of an Instagram
 * Reel in Meta's documented order, the clip's exact bytes sent once with its declared length and the Page's
 * token, nothing sent after a refusal, and a clip that will not be sent let go so the engine's read of it ends.
 */

type Call = { url: URL; init: RequestInit | undefined; body: string | Uint8Array | null }
let calls: Call[]

async function bodyOf(init: RequestInit | undefined): Promise<string | Uint8Array | null> {
  const body = init?.body
  if (body === undefined || body === null) return null
  if (body instanceof ReadableStream) return new Uint8Array(await new Response(body).arrayBuffer())
  return String(body)
}

function respond(handler: (url: URL, init: RequestInit | undefined) => Response) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    calls.push({ url, init, body: await bodyOf(init) })
    return handler(url, init)
  })
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const auth = { token: 'page-token', appSecret: 'app-secret' }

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

/** A clip still streaming from the engine, and whether it was let go. */
function streamingClip(): { clip: ClipBytes; released: () => boolean } {
  let released = false
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1]))
    },
    cancel() {
      released = true
    },
  })
  return { clip: { body, length: 10 }, released: () => released }
}

const formOf = (call: Call | undefined) => new URLSearchParams(typeof call?.body === 'string' ? call.body : '')
const headersOf = (call: Call | undefined) => new Headers(call?.init?.headers)

beforeEach(() => {
  calls = []
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('publishPageReel', () => {
  it('starts, uploads the clip’s exact bytes with its length and the Page’s token, then finishes with the words', async () => {
    respond((url) => {
      if (url.hostname === 'rupload.facebook.com') return json({ success: true })
      const phase = calls.at(-1) ? formOf(calls.at(-1)).get('upload_phase') : null
      return phase === 'start' ? json({ video_id: '555', upload_url: 'https://rupload.facebook.com/video-upload/v25.0/555' }) : json({ success: true })
    })
    const answer = await publishPageReel({ pageId: '1234', auth, clip: clipOf([1, 2, 3, 4, 5]), description: 'hello', state: 'DRAFT' })
    expect(answer).toEqual({ ok: true, value: { videoId: '555' } })
    expect(calls.map((call) => call.url.origin + call.url.pathname)).toEqual([
      'https://graph.facebook.com/v25.0/1234/video_reels',
      'https://rupload.facebook.com/video-upload/v25.0/555',
      'https://graph.facebook.com/v25.0/1234/video_reels',
    ])
    const upload = calls[1]
    expect(headersOf(upload).get('authorization')).toBe('OAuth page-token')
    expect(headersOf(upload).get('offset')).toBe('0')
    expect(headersOf(upload).get('file_size')).toBe('5')
    expect(upload?.body).toEqual(new Uint8Array([1, 2, 3, 4, 5]))
    const finish = formOf(calls[2])
    expect([finish.get('upload_phase'), finish.get('video_id'), finish.get('video_state'), finish.get('description')]).toEqual([
      'finish',
      '555',
      'DRAFT',
      'hello',
    ])
  })

  it('uploads nothing after a refused start, and lets the clip go', async () => {
    respond(() => json({ error: { message: 'Requires pages_manage_posts', code: 200 } }, 403))
    const { clip, released } = streamingClip()
    const answer = await publishPageReel({ pageId: '1234', auth, clip, description: '', state: 'PUBLISHED' })
    expect(answer).toMatchObject({ ok: false, error: { kind: 'permission' } })
    expect(calls).toHaveLength(1)
    expect(released()).toBe(true)
  })

  it('does not finish a Reel whose bytes Meta refused', async () => {
    respond((url) =>
      url.hostname === 'rupload.facebook.com'
        ? json({ error: { message: 'Upload failed', code: 1363030 } }, 400)
        : json({ video_id: '555' }),
    )
    const answer = await publishPageReel({ pageId: '1234', auth, clip: clipOf([1, 2]), description: '', state: 'PUBLISHED' })
    expect(answer).toMatchObject({ ok: false, error: { kind: 'rejected' } })
    expect(calls).toHaveLength(2)
  })

  it('refuses a Page id that is not a number without calling Meta', async () => {
    respond(() => json({ video_id: '1' }))
    const { clip, released } = streamingClip()
    expect((await publishPageReel({ pageId: '12/34', auth, clip, description: '', state: 'PUBLISHED' })).ok).toBe(false)
    expect(calls).toHaveLength(0)
    expect(released()).toBe(true)
  })
})

describe('uploadClip', () => {
  it('refuses an upload id Meta should not have given, and sends nothing', async () => {
    respond(() => json({ success: true }))
    const { clip, released } = streamingClip()
    expect((await uploadClip('video-upload', '5/../6', auth, clip)).ok).toBe(false)
    expect(calls).toHaveLength(0)
    expect(released()).toBe(true)
  })
})

/**
 * A clip larger than one request may carry goes to Meta in stretches (BUG-61): one request from a Worker carries
 * about 100 MiB at most, and every Instagram upload of a clip past it was cut 10 to 17 seconds in. Each stretch names
 * its first byte in `offset` and the clip's size in `file_size`, and before the next one Meta is asked what it holds,
 * as its pages describe resuming an upload (read 2026-12-17): an Instagram container's `bytes_transferred`, a
 * Facebook video's `bytes_transfered`, each spelled as Meta spells it. Meta's answer to a stretch short of the clip is
 * not documented, so both are played: a refusal in the words of its error table, and a success.
 */
describe('uploadClip in stretches', () => {
  const MAX = REQUEST_BYTES_MAX
  const TOTAL = MAX + 3
  const PARTIAL = { debug_info: { retriable: true, type: 'PartialRequestError', message: 'Partial request (did not match length of file)' } }
  const uploaded = { success: true, message: 'Upload successful.' }

  type Sent = { url: URL; headers: Headers; bytes: number; first: number | undefined; last: number | undefined }
  let sent: Sent[]

  /** A fake Meta that reads each request's body to its end, as a server does, then answers with `handler`. */
  function reading(handler: (url: URL, headers: Headers) => Response) {
    sent = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      const headers = new Headers(init?.headers)
      sent.push({ url, headers, ...(await drained(init?.body)) })
      return handler(url, headers)
    })
  }

  /** Meta: refuses or takes each stretch by `answer`, and reads back as held whatever was sent up to now. */
  function meta(answer: (offset: number) => Response, heldAs: (bytes: number) => unknown) {
    reading((url, headers) => {
      if (url.hostname === 'rupload.facebook.com') return answer(Number(headers.get('offset')))
      const bytes = sent.filter((one) => one.url.hostname === 'rupload.facebook.com').reduce((sum, one) => sum + one.bytes, 0)
      return json(heldAs(bytes))
    })
  }

  const stretches = () => sent.filter((one) => one.url.hostname === 'rupload.facebook.com')

  it('sends an Instagram clip in stretches, each from the bytes the container says it holds', async () => {
    meta(
      (offset) => (offset + MAX < TOTAL ? json(PARTIAL, 400) : json(uploaded)),
      (bytes) => ({ id: '9001', video_status: { uploading_phase: { status: 'in_progress', bytes_transferred: bytes } } }),
    )
    expect(await uploadClip('ig-api-upload', '9001', auth, patternedClip(TOTAL))).toEqual({ ok: true, value: undefined })
    expect(sent.map((one) => one.url.href.replace(/access_token=[^&]+/, 'access_token=…').replace(/appsecret_proof=[^&]+/, 'appsecret_proof=…'))).toEqual([
      'https://rupload.facebook.com/ig-api-upload/v25.0/9001',
      'https://graph.facebook.com/v25.0/9001?fields=video_status&access_token=…&appsecret_proof=…',
      'https://rupload.facebook.com/ig-api-upload/v25.0/9001',
    ])
    expect(stretches().map((one) => [one.headers.get('offset'), one.headers.get('file_size'), one.headers.get('authorization')])).toEqual([
      ['0', String(TOTAL), `OAuth ${auth.token}`],
      [String(MAX), String(TOTAL), `OAuth ${auth.token}`],
    ])
    expect(stretches().map(({ bytes, first, last }) => [bytes, first, last])).toEqual([
      [MAX, byteAt(0), byteAt(MAX - 1)],
      [3, byteAt(MAX), byteAt(TOTAL - 1)],
    ])
  })

  it('reads a Facebook video’s bytes_transfered, as Meta spells it there, after a stretch Meta took', async () => {
    meta(
      () => json(uploaded),
      (bytes) => ({ id: '555', status: { video_status: 'uploading', uploading_phase: { status: 'in_progress', bytes_transfered: bytes } } }),
    )
    expect(await uploadClip('video-upload', '555', auth, patternedClip(TOTAL))).toEqual({ ok: true, value: undefined })
    expect(sent[1]?.url.searchParams.get('fields')).toBe('status')
    expect(stretches().map((one) => one.headers.get('offset'))).toEqual(['0', String(MAX)])
  })

  it('stops with Meta’s own words when it holds less than a stretch it refused, sending nothing after', async () => {
    meta(
      () => json(PARTIAL, 400),
      () => ({ id: '9001', video_status: { uploading_phase: { status: 'in_progress', bytes_transferred: 0 } } }),
    )
    expect(await uploadClip('ig-api-upload', '9001', auth, patternedClip(TOTAL))).toEqual({
      ok: false,
      error: { kind: 'rejected', status: 400, code: null, detail: JSON.stringify(PARTIAL) },
    })
    expect(stretches()).toHaveLength(1)
  })

  it('asks nothing more of Meta when a stretch is refused for the sign-in, not the file', async () => {
    meta(
      () => json({ error: { message: 'Error validating access token', code: 190 } }, 401),
      () => ({ id: '9001', video_status: { uploading_phase: { bytes_transferred: MAX } } }),
    )
    expect(await uploadClip('ig-api-upload', '9001', auth, patternedClip(TOTAL))).toEqual({ ok: false, error: { kind: 'expired', detail: 'Error validating access token' } })
    expect(sent).toHaveLength(1)
  })
})

/**
 * Meta's own examples of a status read (the Page Stories guide and the Reels publishing guide, read 2026-11-16): the
 * first while the file is still arriving, the second a processing error. In the first, `publish_status` already says
 * `published` before anything has been processed: it is what the finish call asked for, not what has happened.
 */
const ASKED_ONLY = {
  video_status: 'processing',
  uploading_phase: { status: 'in_progress' },
  processing_phase: { status: 'not_started' },
  publishing_phase: { status: 'not_started', publish_status: 'published' },
}
const TOO_LOW = 'Resolution too low. Video must have a minimum resolution of 540p.'
const PROCESSING_ERROR = {
  video_status: 'processing',
  uploading_phase: { status: 'complete' },
  processing_phase: { status: 'not_started', error: { message: TOO_LOW } },
  publishing_phase: { status: 'not_started' },
}
/** A Reel that is up, as developers report Meta answering for one: every phase done. */
const LIVE = {
  video_status: 'ready',
  uploading_phase: { status: 'complete' },
  processing_phase: { status: 'complete' },
  publishing_phase: { status: 'complete', publish_status: 'published' },
}

describe('a Page Reel’s state and link', () => {
  it('keeps a Reel Meta was only asked to publish as processing (ISSUES BUG-31)', () => {
    expect(reelStateOf(ASKED_ONLY)).toBe('processing')
  })

  it('reads an error in any phase as a failure, even under a phase that has not started', () => {
    expect(reelStateOf(PROCESSING_ERROR)).toBe('failed')
  })

  it('reads Meta’s status into processing, scheduled, published, draft or failed', () => {
    expect(reelStateOf(LIVE)).toBe('published')
    expect(reelStateOf({ video_status: 'ready', publishing_phase: { status: 'completed', publish_status: 'published' } })).toBe('published')
    // a scheduled Reel is held by Meta until its time, and is not up before it (ADR-117)
    expect(reelStateOf({ video_status: 'ready', publishing_phase: { status: 'complete', publish_status: 'scheduled' } })).toBe('scheduled')
    expect(reelStateOf({ video_status: 'uploading', uploading_phase: { status: 'error' } })).toBe('failed')
    expect(reelStateOf({ video_status: 'ready', publishing_phase: { publish_status: 'draft' } })).toBe('draft')
    expect(reelStateOf({ video_status: 'processing', publishing_phase: { publish_status: 'draft' } })).toBe('processing')
    expect(reelStateOf({ video_status: 'upload_failed' })).toBe('failed')
    expect(reelStateOf({ video_status: 'processing', processing_phase: { status: 'error' } })).toBe('failed')
    expect(reelStateOf(undefined)).toBe('processing')
  })

  it('makes Meta’s path an https link on facebook.com, and drops anything else', () => {
    expect(facebookLink('/reel/123456/')).toBe('https://www.facebook.com/reel/123456/')
    expect(facebookLink('https://www.facebook.com/reel/1')).toBe('https://www.facebook.com/reel/1')
    expect(facebookLink('http://www.facebook.com/reel/1')).toBeNull()
    expect(facebookLink('https://facebook.com.evil.example/reel/1')).toBeNull()
    expect(facebookLink(undefined)).toBeNull()
  })
})

describe('pageReelProgress', () => {
  it('gives no link while Meta has only been asked to publish the Reel', async () => {
    respond(() => json({ status: ASKED_ONLY, permalink_url: '/reel/555/', id: '555' }))
    expect(await pageReelProgress('555', auth)).toEqual({ ok: true, value: { state: 'processing', permalink: null, reason: null } })
  })

  it('reads a processing error as a failure in Meta’s own words, with no link', async () => {
    respond(() => json({ status: PROCESSING_ERROR, permalink_url: '/reel/555/', id: '555' }))
    expect(await pageReelProgress('555', auth)).toEqual({ ok: true, value: { state: 'failed', permalink: null, reason: TOO_LOW } })
  })

  it('gives the Reel’s link once Meta has published it', async () => {
    const live = { ...LIVE, publishing_phase: { ...LIVE.publishing_phase, publish_time: 1763300000 } }
    respond(() => json({ status: live, permalink_url: '/reel/555/', id: '555' }))
    expect(await pageReelProgress('555', auth)).toEqual({
      ok: true,
      value: { state: 'published', permalink: 'https://www.facebook.com/reel/555/', reason: null },
    })
    expect(calls[0]?.url.pathname).toBe('/v25.0/555')
    expect(calls[0]?.url.searchParams.get('fields')).toBe('status,permalink_url')
  })
})

/** Meta's answer to an Instagram upload it would not take, as it came back on 2026-11-16 (ISSUES BUG-32). */
const NOT_PROCESSED = { debug_info: { retriable: false, type: 'ProcessingFailedError', message: 'Request processing failed' } }
const notProcessed = { kind: 'rejected', status: 400, code: null, detail: JSON.stringify(NOT_PROCESSED) }

/** Meta answering the container first, then each upload in turn with the next of `uploads`. */
function instagramAnswers(...uploads: Response[]) {
  respond((url) => (url.hostname === 'rupload.facebook.com' ? (uploads.shift() ?? json({ success: true })) : json({ id: '9001' })))
}

describe('an Instagram Reel', () => {
  const unused = () => Promise.resolve(null)

  it('opens a resumable Reels container shown in the feed too, then uploads the clip to it', async () => {
    respond((url) => (url.hostname === 'rupload.facebook.com' ? json({ success: true, message: 'Upload successful.' }) : json({ id: '9001' })))
    const answer = await startInstagramReel({ instagramId: '17841', auth, clip: clipOf([7, 8, 9]), reopen: unused, caption: 'caption #tag' })
    expect(answer).toEqual({ ok: true, value: { containerId: '9001', refused: [], delivered: true } })
    const container = formOf(calls[0])
    expect(calls[0]?.url.pathname).toBe('/v25.0/17841/media')
    expect([container.get('media_type'), container.get('upload_type'), container.get('caption'), container.get('share_to_feed')]).toEqual([
      'REELS',
      'resumable',
      'caption #tag',
      'true',
    ])
    expect(calls[1]?.url.href).toBe('https://rupload.facebook.com/ig-api-upload/v25.0/9001')
    expect(calls[1]?.body).toEqual(new Uint8Array([7, 8, 9]))
  })

  it('sends the clip again to the same container when Meta refuses its file, and keeps the second send', async () => {
    instagramAnswers(json(NOT_PROCESSED, 400), json({ success: true, message: 'Upload successful.' }))
    const reopen = vi.fn(() => Promise.resolve(clipOf([7, 8, 9])))
    const answer = await startInstagramReel({ instagramId: '17841', auth, clip: clipOf([7, 8, 9]), reopen, caption: '' })
    expect(answer).toEqual({ ok: true, value: { containerId: '9001', refused: [notProcessed], delivered: true } })
    expect(reopen).toHaveBeenCalledTimes(1)
    expect(calls.map((call) => call.url.href)).toEqual([
      'https://graph.facebook.com/v25.0/17841/media',
      'https://rupload.facebook.com/ig-api-upload/v25.0/9001',
      'https://rupload.facebook.com/ig-api-upload/v25.0/9001',
    ])
    expect(calls[2]?.body).toEqual(new Uint8Array([7, 8, 9]))
  })

  it('keeps the container when Meta refuses its file twice, so the container’s own status decides', async () => {
    instagramAnswers(json(NOT_PROCESSED, 400), json(NOT_PROCESSED, 400))
    const answer = await startInstagramReel({ instagramId: '17841', auth, clip: clipOf([1]), reopen: () => Promise.resolve(clipOf([1])), caption: '' })
    expect(answer).toEqual({ ok: true, value: { containerId: '9001', refused: [notProcessed, notProcessed], delivered: false } })
    expect(calls).toHaveLength(3)
  })

  it('keeps the container with Meta’s refusal when the clip cannot be opened again', async () => {
    instagramAnswers(json(NOT_PROCESSED, 400))
    const answer = await startInstagramReel({ instagramId: '17841', auth, clip: clipOf([1]), reopen: unused, caption: '' })
    expect(answer).toEqual({ ok: true, value: { containerId: '9001', refused: [notProcessed], delivered: false } })
    expect(calls).toHaveLength(2)
  })

  it('sends once only when Meta refuses for a reason that is not the file', async () => {
    instagramAnswers(json({ error: { message: 'Error validating access token', code: 190 } }, 401))
    const reopen = vi.fn(() => Promise.resolve(clipOf([1])))
    const answer = await startInstagramReel({ instagramId: '17841', auth, clip: clipOf([1]), reopen, caption: '' })
    expect(answer).toEqual({ ok: false, error: { kind: 'expired', detail: 'Error validating access token' } })
    expect(reopen).not.toHaveBeenCalled()
    expect(calls).toHaveLength(2)
  })

  it('reads the container’s status, and refuses a status Meta does not document', async () => {
    respond(() => json({ status_code: 'FINISHED', status: 'Finished: Media container is ready' }))
    expect(await instagramContainerStatus('9001', auth)).toEqual({ ok: true, value: { code: 'FINISHED', detail: 'Finished: Media container is ready' } })
    respond(() => json({ status_code: 'MAYBE' }))
    expect((await instagramContainerStatus('9001', auth)).ok).toBe(false)
  })

  it('publishes the processed container on the account', async () => {
    respond(() => json({ id: '18000' }))
    expect(await publishInstagramContainer('17841', '9001', auth)).toEqual({ ok: true, value: { mediaId: '18000' } })
    expect(calls[0]?.url.pathname).toBe('/v25.0/17841/media_publish')
    expect(formOf(calls[0]).get('creation_id')).toBe('9001')
  })

  it('keeps only an https link on instagram.com', () => {
    expect(instagramLink('https://www.instagram.com/reel/AbC123/')).toBe('https://www.instagram.com/reel/AbC123/')
    expect(instagramLink('https://instagram.com.evil.example/reel/1')).toBeNull()
    expect(instagramLink('javascript:alert(1)')).toBeNull()
  })
})
