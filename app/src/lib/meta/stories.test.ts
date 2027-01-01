import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ClipBytes, Reopen } from '@/lib/publishing/clip-bytes'

import { GRAPH_VERSION } from './graph'
import type { MetaSource } from './rupload'
import { publishPageStory, startInstagramStory } from './stories'

/**
 * A fake `fetch` plays Meta (StoryX). What is pinned: a Page story's three steps on `video_stories` and an Instagram
 * story's container in Meta's documented order, the clip's exact bytes sent once with its length and the token, an
 * AI label only when asked, nothing sent after a refusal, and a clip that will not be sent let go.
 */

/** A clip's bytes as Meta's upload takes them (ADR-172), the same clip opened again, and no address to fetch it from. */
const bytes = (clip: ClipBytes, reopen: Reopen): MetaSource => ({ kind: 'bytes', clip, reopen, address: async () => null })

type Call = { url: URL; body: string | Uint8Array | null; init: RequestInit | undefined }
let calls: Call[]

async function bodyOf(init: RequestInit | undefined): Promise<string | Uint8Array | null> {
  const body = init?.body
  if (body === undefined || body === null) return null
  if (body instanceof ReadableStream) return new Uint8Array(await new Response(body).arrayBuffer())
  return String(body)
}

function respond(handler: (url: URL) => Response) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    calls.push({ url, init, body: await bodyOf(init) })
    return handler(url)
  })
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const auth = { token: 'page-token', appSecret: 'app-secret' }
/** A clip that cannot be opened a second time: every story here fits one request. */
const noReopen = async () => null
const formOf = (call: Call | undefined) => new URLSearchParams(typeof call?.body === 'string' ? call.body : '')
const headersOf = (call: Call | undefined) => new Headers(call?.init?.headers)
const where = (call: Call) => call.url.origin + call.url.pathname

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

beforeEach(() => {
  calls = []
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('publishPageStory', () => {
  const meta = (url: URL) => {
    if (url.hostname === 'rupload.facebook.com') return json({ success: true })
    return formOf(calls.at(-1)).get('upload_phase') === 'start' ? json({ video_id: '555' }) : json({ success: true, post_id: 9876 })
  }

  it('starts, uploads the clip’s exact bytes with its length and the Page’s token, then finishes on video_stories', async () => {
    respond(meta)
    expect(await publishPageStory({ pageId: '1234', auth, source: bytes(clipOf([1, 2, 3]), noReopen) })).toEqual({ ok: true, value: { videoId: '555', postId: '9876' } })
    expect(calls.map(where)).toEqual([
      `https://graph.facebook.com/${GRAPH_VERSION}/1234/video_stories`,
      `https://rupload.facebook.com/video-upload/${GRAPH_VERSION}/555`,
      `https://graph.facebook.com/${GRAPH_VERSION}/1234/video_stories`,
    ])
    expect(headersOf(calls[1]).get('authorization')).toBe('OAuth page-token')
    expect(headersOf(calls[1]).get('file_size')).toBe('3')
    expect(calls[1]?.body).toEqual(new Uint8Array([1, 2, 3]))
    expect(Object.fromEntries(formOf(calls[2]))).toMatchObject({ upload_phase: 'finish', video_id: '555' })
    expect(formOf(calls[2]).has('is_ai_generated')).toBe(false)
  })

  it('says the story was made with AI only when asked', async () => {
    respond(meta)
    await publishPageStory({ pageId: '1234', auth, source: bytes(clipOf([1]), noReopen), aiLabel: true })
    expect(formOf(calls[2]).get('is_ai_generated')).toBe('true')
  })

  it('uploads nothing after a refused start and lets the clip go; finishes nothing whose bytes Meta refused', async () => {
    respond(() => json({ error: { message: 'Requires pages_manage_posts', code: 200 } }, 403))
    const { clip, released } = streamingClip()
    expect(await publishPageStory({ pageId: '1234', auth, source: bytes(clip, noReopen) })).toMatchObject({ ok: false, error: { kind: 'permission' } })
    expect([calls.length, released()]).toEqual([1, true])

    calls = []
    respond((url) => (url.hostname === 'rupload.facebook.com' ? json({ error: { message: 'Upload failed', code: 1363030 } }, 400) : json({ video_id: '555' })))
    expect(await publishPageStory({ pageId: '1234', auth, source: bytes(clipOf([1]), noReopen) })).toMatchObject({ ok: false, error: { kind: 'rejected' } })
    expect(calls).toHaveLength(2)
  })

  it('sends nothing for a Page id that is not one', async () => {
    respond(meta)
    expect(await publishPageStory({ pageId: '../me', auth, source: bytes(clipOf([1]), noReopen) })).toMatchObject({ ok: false, error: { kind: 'malformed' } })
    expect(calls).toHaveLength(0)
  })
})

describe('startInstagramStory', () => {
  it('makes a STORIES container for a resumable upload, then sends the clip to it', async () => {
    respond((url) => (url.hostname === 'rupload.facebook.com' ? json({ success: true }) : json({ id: '777' })))
    const answer = await startInstagramStory({ instagramId: '1789', auth, source: bytes(clipOf([4, 5]), async () => null) })
    expect(answer).toEqual({ ok: true, value: { containerId: '777', refused: [], delivered: true } })
    expect(calls.map(where)).toEqual([
      `https://graph.facebook.com/${GRAPH_VERSION}/1789/media`,
      `https://rupload.facebook.com/ig-api-upload/${GRAPH_VERSION}/777`,
    ])
    const form = formOf(calls[0])
    expect([form.get('media_type'), form.get('upload_type')]).toEqual(['STORIES', 'resumable'])
    // a story carries no caption, no feed choice, no collaborator and no label nobody asked for
    for (const absent of ['caption', 'share_to_feed', 'collaborators', 'is_ai_generated']) expect(form.has(absent)).toBe(false)
  })

  it('says the story was made with AI only when asked', async () => {
    respond((url) => (url.hostname === 'rupload.facebook.com' ? json({ success: true }) : json({ id: '777' })))
    await startInstagramStory({ instagramId: '1789', auth, source: bytes(clipOf([4]), async () => null), aiLabel: true })
    expect(formOf(calls[0]).get('is_ai_generated')).toBe('true')
  })
})
