import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { pageVideoFinishParams, pageVideoProgress, pageVideoStateOf, publishPageVideo } from './page-videos'
import type { ClipBytes } from '@/lib/publishing/clip-bytes'

/**
 * A fake `fetch` plays a Page's `/videos` edge (PRD-37). What is pinned: the clip sent in exactly the windows Meta
 * names, each window's bytes once and at its offset, every phase on Meta's video host, then the finish with the
 * clip's words; a window the clip cannot fill stops the upload before a byte more is sent; a refusal sends nothing
 * after it and lets the clip go; a video Meta says is whole before it has every byte is never finished; and a video
 * is up once Meta has processed and published it.
 */

type Sent = { url: URL; fields: Record<string, string>; chunk: Uint8Array | null }
let sent: Sent[]

async function readBody(body: BodyInit | null | undefined): Promise<Pick<Sent, 'fields' | 'chunk'>> {
  if (body instanceof FormData) {
    const fields: Record<string, string> = {}
    let chunk: Uint8Array | null = null
    for (const [name, value] of body.entries()) {
      if (typeof value === 'string') fields[name] = value
      else chunk = new Uint8Array(await value.arrayBuffer())
    }
    return { fields, chunk }
  }
  return { fields: Object.fromEntries(new URLSearchParams(body ? String(body) : '')), chunk: null }
}

function meta(answer: (call: Sent) => Response) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const call = { url, ...(await readBody(init?.body)) }
    sent.push(call)
    return answer(call)
  })
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const auth = { token: 'page-tok', appSecret: 'app-sec' }
const bytes = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 7) % 256)
const phases = () => sent.map((call) => call.fields.upload_phase)

/**
 * Meta handing out windows that end at `ends`, one more after each transfer, then a window whose start and end meet
 * (the upload is whole), and taking the finish.
 */
function windows(...ends: number[]) {
  let transfers = 0
  meta((call) => {
    const phase = call.fields.upload_phase
    if (phase === 'start') return json({ video_id: '777', upload_session_id: '5555', start_offset: '0', end_offset: String(ends[0]) })
    if (phase === 'transfer') {
      transfers += 1
      const start = ends[transfers - 1] ?? 0
      return json({ start_offset: String(start), end_offset: String(ends[transfers] ?? start) })
    }
    if (phase === 'finish') return json({ success: true })
    return json({ error: { message: 'unexpected', code: 100 } }, 400)
  })
}

/** A clip whose bytes come in uneven pieces, as an engine's stream would, declaring `declared` bytes. */
function clipOf(data: Uint8Array, declared = data.length): ClipBytes {
  return {
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        for (let at = 0; at < data.length; at += 3) controller.enqueue(data.slice(at, at + 3))
        controller.close()
      },
    }),
    length: declared,
  }
}

/** A clip still streaming from the engine, declaring `length` bytes, and whether it was let go. */
function streamingClip(length = 10): { clip: ClipBytes; released: () => boolean } {
  let released = false
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1]))
    },
    cancel() {
      released = true
    },
  })
  return { clip: { body, length }, released: () => released }
}

beforeEach(() => {
  sent = []
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('publishPageVideo', () => {
  it('sends the clip in exactly the windows Meta names, on Meta’s video host, then finishes with its words', async () => {
    windows(4, 8, 10)
    const data = bytes(10)
    const result = await publishPageVideo({ pageId: '1234', auth, clip: clipOf(data), description: 'كلام المقطع', title: 'A title' })
    expect(result).toEqual({ ok: true, value: { videoId: '777' } })
    expect(phases()).toEqual(['start', 'transfer', 'transfer', 'transfer', 'finish'])
    expect(sent.every((call) => call.url.origin === 'https://graph-video.facebook.com' && call.url.pathname === '/v25.0/1234/videos')).toBe(true)
    expect(sent[0]?.fields).toMatchObject({ file_size: '10' })
    const transfers = sent.filter((call) => call.fields.upload_phase === 'transfer')
    expect(transfers.map((call) => call.fields.start_offset)).toEqual(['0', '4', '8'])
    expect(transfers.every((call) => call.fields.upload_session_id === '5555')).toBe(true)
    expect(Uint8Array.from(transfers.flatMap((call) => [...(call.chunk ?? [])]))).toEqual(data)
    expect(sent[4]?.fields).toMatchObject({ upload_session_id: '5555', description: 'كلام المقطع', title: 'A title' })
    expect(sent.every((call) => call.fields.access_token === 'page-tok' && /^[0-9a-f]{64}$/.test(call.fields.appsecret_proof ?? ''))).toBe(true)
  })

  it('sends nothing after Meta refuses the start, and lets the clip go', async () => {
    meta(() => json({ error: { message: 'no task on this Page', code: 200 } }, 403))
    const { clip, released } = streamingClip()
    const result = await publishPageVideo({ pageId: '1234', auth, clip, description: '' })
    expect(result.ok ? null : result.error.kind).toBe('permission')
    expect(sent).toHaveLength(1)
    expect(released()).toBe(true)
  })

  it('stops at a window Meta refuses: nothing more is sent and the clip is let go', async () => {
    meta((call) =>
      call.fields.upload_phase === 'start'
        ? json({ video_id: '777', upload_session_id: '5555', start_offset: '0', end_offset: '1' })
        : json({ error: { message: 'chunk refused', code: 6000 } }, 400),
    )
    const { clip, released } = streamingClip()
    const result = await publishPageVideo({ pageId: '1234', auth, clip, description: '' })
    expect(result.ok).toBe(false)
    expect(phases()).toEqual(['start', 'transfer'])
    expect(released()).toBe(true)
  })

  it('stops before a byte is sent when Meta names a window past the clip’s end', async () => {
    meta(() => json({ video_id: '777', upload_session_id: '5555', start_offset: '0', end_offset: '11' }))
    const { clip, released } = streamingClip()
    const result = await publishPageVideo({ pageId: '1234', auth, clip, description: '' })
    expect(result.ok ? null : result.error.kind).toBe('malformed')
    expect(phases()).toEqual(['start'])
    expect(released()).toBe(true)
  })

  it('stops when Meta names a window that does not start where the last one ended', async () => {
    meta((call) =>
      call.fields.upload_phase === 'start'
        ? json({ video_id: '777', upload_session_id: '5555', start_offset: '0', end_offset: '4' })
        : json({ start_offset: '2', end_offset: '6' }),
    )
    const result = await publishPageVideo({ pageId: '1234', auth, clip: clipOf(bytes(10)), description: '' })
    expect(result.ok ? null : result.error.kind).toBe('malformed')
    expect(phases()).toEqual(['start', 'transfer'])
  })

  it('never holds more than one part: a window larger than that stops the upload before it is read', async () => {
    const { clip, released } = streamingClip(64 * 1024 * 1024)
    meta(() => json({ video_id: '777', upload_session_id: '5555', start_offset: '0', end_offset: String(40 * 1024 * 1024) }))
    const result = await publishPageVideo({ pageId: '1234', auth, clip, description: '' })
    expect(result.ok ? null : result.error.kind).toBe('malformed')
    expect(phases()).toEqual(['start'])
    expect(released()).toBe(true)
  })

  it('stops as the engine’s fault when the clip ends before Meta has all of it', async () => {
    windows(4, 8, 10)
    const result = await publishPageVideo({ pageId: '1234', auth, clip: clipOf(bytes(6), 10), description: '' })
    expect(result.ok ? null : result.error.kind).toBe('malformed')
    expect(phases()).toEqual(['start', 'transfer'])
  })

  it('never finishes a video Meta calls whole before it has every byte', async () => {
    windows(4, 4)
    const result = await publishPageVideo({ pageId: '1234', auth, clip: clipOf(bytes(10)), description: '' })
    expect(result.ok ? null : result.error.kind).toBe('malformed')
    expect(phases()).toEqual(['start', 'transfer'])
  })

  it('sends nothing for a Page id that is not one, and lets the clip go', async () => {
    windows(10)
    const { clip, released } = streamingClip()
    const result = await publishPageVideo({ pageId: '12/../me', auth, clip, description: '' })
    expect(result.ok ? null : result.error.kind).toBe('malformed')
    expect(sent).toHaveLength(0)
    expect(released()).toBe(true)
  })
})

describe('pageVideoFinishParams', () => {
  it('holds a video unpublished for Meta to publish at its time, in whole seconds', () => {
    expect(pageVideoFinishParams('5555', { description: 'd', scheduledAt: 1_800_000_000_500 })).toEqual({
      upload_phase: 'finish',
      upload_session_id: '5555',
      description: 'd',
      published: 'false',
      scheduled_publish_time: '1800000000',
    })
  })

  it('keeps it to the countries and the age chosen, and leaves out a title nobody wrote', () => {
    const params = pageVideoFinishParams('5555', { description: 'd', title: '', audience: { countries: ['EG'], minAge: 18 } })
    expect(params.title).toBeUndefined()
    expect(params.published).toBeUndefined()
    expect(JSON.parse(params.targeting ?? '{}')).toEqual({ geo_locations: { countries: ['EG'] }, age_min: 18 })
  })
})

describe('pageVideoProgress', () => {
  it('reads a video as up once Meta has processed and published it, with its link', async () => {
    meta(() => json({ status: { video_status: 'ready', processing_phase: { status: 'complete' } }, published: true, permalink_url: '/1234/videos/777/' }))
    const progress = await pageVideoProgress('777', auth)
    expect(progress).toEqual({ ok: true, value: { state: 'published', permalink: 'https://www.facebook.com/1234/videos/777/', reason: null } })
    expect(sent[0]?.url.searchParams.get('fields')).toBe('status,permalink_url,published')
  })

  it('carries Meta’s own words for why it stopped one, for the server’s log', async () => {
    meta(() => json({ status: { video_status: 'error', processing_phase: { status: 'error', error: { message: 'Bad file' } } }, published: false }))
    const progress = await pageVideoProgress('777', auth)
    expect(progress).toEqual({ ok: true, value: { state: 'failed', permalink: null, reason: 'Bad file' } })
  })
})

describe('pageVideoStateOf', () => {
  it('waits while Meta processes it, while it holds it unpublished for its time, and while it does not say', () => {
    expect(pageVideoStateOf({ video_status: 'processing' }, true)).toBe('processing')
    expect(pageVideoStateOf({ video_status: 'ready' }, false)).toBe('processing')
    expect(pageVideoStateOf({ video_status: 'ready' }, undefined)).toBe('processing')
  })

  it('fails a video Meta stopped, whatever it was asked to do', () => {
    expect(pageVideoStateOf({ video_status: 'error' }, true)).toBe('failed')
    expect(pageVideoStateOf({ video_status: 'ready', processing_phase: { status: 'error' } }, true)).toBe('failed')
  })

  it('is up once it is ready and published', () => {
    expect(pageVideoStateOf({ video_status: 'ready' }, true)).toBe('published')
  })
})
