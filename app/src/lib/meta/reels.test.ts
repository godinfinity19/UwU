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
} from './reels'
import type { MetaSource } from './rupload'
import type { ClipBytes, Reopen } from '@/lib/publishing/clip-bytes'

/**
 * A fake `fetch` plays Meta. What is pinned: the three steps of a Page Reel and the container of an Instagram
 * Reel in Meta's documented order, the clip's exact bytes sent once with its declared length and the Page's
 * token, nothing sent after a refusal, and a clip that will not be sent let go so the engine's read of it ends.
 */

/** An address no one can make: a deployment that names no dashboard address, so a second send is bytes again. */
const noAddress = () => Promise.resolve(null)

/** A clip's bytes as Meta's upload takes them (ADR-172), the same clip opened again, and the address Meta could fetch it from. */
const bytes = (clip: ClipBytes, reopen: Reopen, address: () => Promise<string | null> = noAddress): MetaSource => ({ kind: 'bytes', clip, reopen, address })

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
/** A clip that cannot be opened a second time: a test whose upload never goes on from Meta's count. */
const noReopen = () => Promise.resolve(null)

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
    const answer = await publishPageReel({ pageId: '1234', auth, source: bytes(clipOf([1, 2, 3, 4, 5]), noReopen), description: 'hello', state: 'DRAFT' })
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
    const answer = await publishPageReel({ pageId: '1234', auth, source: bytes(clip, noReopen), description: '', state: 'PUBLISHED' })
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
    const answer = await publishPageReel({ pageId: '1234', auth, source: bytes(clipOf([1, 2]), noReopen), description: '', state: 'PUBLISHED' })
    expect(answer).toMatchObject({ ok: false, error: { kind: 'rejected' } })
    expect(calls).toHaveLength(2)
  })

  it('refuses a Page id that is not a number without calling Meta', async () => {
    respond(() => json({ video_id: '1' }))
    const { clip, released } = streamingClip()
    expect((await publishPageReel({ pageId: '12/34', auth, source: bytes(clip, noReopen), description: '', state: 'PUBLISHED' })).ok).toBe(false)
    expect(calls).toHaveLength(0)
    expect(released()).toBe(true)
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
const notProcessed = { kind: 'rejected', status: 400, code: null, detail: 'ProcessingFailedError: Request processing failed' }

/** Meta making the containers 9001, 9002 and so on as they are asked for, and answering each upload with the next of `uploads`. */
function instagramAnswers(...uploads: Response[]) {
  let made = 9000
  respond((url) => (url.hostname === 'rupload.facebook.com' ? (uploads.shift() ?? json({ success: true })) : json({ id: String((made += 1)) })))
}

describe('an Instagram Reel', () => {
  const unused = () => Promise.resolve(null)

  it('opens a resumable Reels container shown in the feed too, then uploads the clip to it', async () => {
    respond((url) => (url.hostname === 'rupload.facebook.com' ? json({ success: true, message: 'Upload successful.' }) : json({ id: '9001' })))
    const answer = await startInstagramReel({ instagramId: '17841', auth, source: bytes(clipOf([7, 8, 9]), unused), caption: 'caption #tag' })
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

  /**
   * A clip no request of ours may carry (ADR-172). Handed to the resumable upload as `file_url`, Meta fetched it inside
   * the upload request and refused it with `ProcessingFailedError` (2026-12-18); a container made with `video_url`, the
   * way Meta's Content Publishing page makes a Reel, is fetched and processed in the background instead, and its status
   * says when it is ready.
   */
  it('opens the container with the clip’s address in video_url for a clip Meta fetches itself, and uploads nothing', async () => {
    const address = 'https://dashboard.example.com/api/clip-fetch/clip-1.mp4?t=a-ticket'
    respond(() => json({ id: '9001' }))
    const answer = await startInstagramReel({ instagramId: '17841', auth, source: { kind: 'address', url: address }, caption: 'caption #tag' })
    expect(answer).toEqual({ ok: true, value: { containerId: '9001', refused: [], delivered: true } })
    expect(calls.map((call) => call.url.hostname)).toEqual(['graph.facebook.com'])
    const container = formOf(calls[0])
    expect([container.get('media_type'), container.get('video_url'), container.get('upload_type'), container.get('caption')]).toEqual(['REELS', address, null, 'caption #tag'])
  })

  /**
   * Clip 1 of run 1424 (152.6 seconds) was refused twice by the resumable upload, which processes a file inside the
   * upload request (31 December 2026, BUG-32). The second send leaves that door: Meta fetches the clip and processes it
   * in the background.
   */
  it('hands Meta the clip’s address in a new container when it refuses the file we sent, and uploads it no second time', async () => {
    instagramAnswers(json(NOT_PROCESSED, 400))
    const address = 'https://dashboard.example.com/api/clip-fetch/clip-1.mp4?t=a-ticket'
    const reopen = vi.fn(() => Promise.resolve(clipOf([7, 8, 9])))
    const source = bytes(clipOf([7, 8, 9]), reopen, () => Promise.resolve(address))
    const answer = await startInstagramReel({ instagramId: '17841', auth, source, caption: 'caption #tag' })
    expect(answer).toEqual({ ok: true, value: { containerId: '9002', refused: [{ containerId: '9001', error: notProcessed }], delivered: true } })
    expect(calls.map((call) => call.url.href)).toEqual([
      'https://graph.facebook.com/v25.0/17841/media',
      'https://rupload.facebook.com/ig-api-upload/v25.0/9001',
      'https://graph.facebook.com/v25.0/17841/media',
    ])
    const second = formOf(calls[2])
    expect([second.get('media_type'), second.get('video_url'), second.get('upload_type'), second.get('caption')]).toEqual(['REELS', address, null, 'caption #tag'])
    expect(reopen).not.toHaveBeenCalled()
  })

  it('makes no address for a clip Meta takes the first time', async () => {
    instagramAnswers(json({ success: true }))
    const address = vi.fn(noAddress)
    await startInstagramReel({ instagramId: '17841', auth, source: bytes(clipOf([7]), unused, address), caption: '' })
    expect(address).not.toHaveBeenCalled()
  })

  it('sends the clip’s bytes again in a new container when no address can be made for it', async () => {
    instagramAnswers(json(NOT_PROCESSED, 400), json({ success: true, message: 'Upload successful.' }))
    const reopen = vi.fn(() => Promise.resolve(clipOf([7, 8, 9])))
    const answer = await startInstagramReel({ instagramId: '17841', auth, source: bytes(clipOf([7, 8, 9]), reopen), caption: 'caption #tag' })
    expect(answer).toEqual({ ok: true, value: { containerId: '9002', refused: [{ containerId: '9001', error: notProcessed }], delivered: true } })
    expect(reopen).toHaveBeenCalledTimes(1)
    expect(calls.map((call) => call.url.href)).toEqual([
      'https://graph.facebook.com/v25.0/17841/media',
      'https://rupload.facebook.com/ig-api-upload/v25.0/9001',
      'https://graph.facebook.com/v25.0/17841/media',
      'https://rupload.facebook.com/ig-api-upload/v25.0/9002',
    ])
    expect(calls[2]?.body).toEqual(calls[0]?.body)
    expect(calls[3]?.body).toEqual(new Uint8Array([7, 8, 9]))
  })

  it('says which container refused the file each time when the new one refuses it too, and tries no third', async () => {
    instagramAnswers(json(NOT_PROCESSED, 400), json(NOT_PROCESSED, 400))
    const answer = await startInstagramReel({ instagramId: '17841', auth, source: bytes(clipOf([1]), () => Promise.resolve(clipOf([1]))), caption: '' })
    const refused = ['9001', '9002'].map((containerId) => ({ containerId, error: notProcessed }))
    expect(answer).toEqual({ ok: true, value: { containerId: '9002', refused, delivered: false } })
    expect(calls).toHaveLength(4)
  })

  it('answers with Meta’s refusal when the clip cannot be opened again, and makes no container for nothing', async () => {
    instagramAnswers(json(NOT_PROCESSED, 400))
    const answer = await startInstagramReel({ instagramId: '17841', auth, source: bytes(clipOf([1]), unused), caption: '' })
    expect(answer).toEqual({ ok: true, value: { containerId: '9001', refused: [{ containerId: '9001', error: notProcessed }], delivered: false } })
    expect(calls).toHaveLength(2)
  })

  it('keeps the refusal of the file, and says why no new container was made for it', async () => {
    const answers = [json({ id: '9001' }), json(NOT_PROCESSED, 400), json({ error: { message: 'Application request limit reached', code: 4 } }, 400)]
    respond(() => answers.shift() ?? json({ success: true }))
    const answer = await startInstagramReel({ instagramId: '17841', auth, source: bytes(clipOf([1]), () => Promise.resolve(clipOf([1]))), caption: '' })
    const error = { ...notProcessed, detail: 'ProcessingFailedError: Request processing failed; no new container: Application request limit reached' }
    expect(answer).toEqual({ ok: true, value: { containerId: '9001', refused: [{ containerId: '9001', error }], delivered: false } })
    expect(calls).toHaveLength(3)
  })

  it('sends once only when Meta refuses for a reason that is not the file', async () => {
    instagramAnswers(json({ error: { message: 'Error validating access token', code: 190 } }, 401))
    const reopen = vi.fn(() => Promise.resolve(clipOf([1])))
    const answer = await startInstagramReel({ instagramId: '17841', auth, source: bytes(clipOf([1]), reopen), caption: '' })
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
