import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { abTestParams, createAbTest, readAbTest } from './ab-tests'
import { imageTypeOf } from '@/lib/publishing/images'
import { setReelCover } from './covers'
import { containerForm, deleteReel, instagramContainerParams, pageReelFinishParams, reelStateOf, reelTargeting } from './reels'

/**
 * What a person chose reaches Meta as Meta names it (ADR-117): the finish call's fields of a Page Reel, an
 * Instagram container's, a cover as a multipart image with the token in the form and never the address, an A/B
 * test's form and its winner, and a scheduled Reel taken down. A fake `fetch` plays Meta.
 */

type Call = { url: URL; init: RequestInit | undefined }
let calls: Call[]

function respond(handler: (url: URL, init: RequestInit | undefined) => Response) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    calls.push({ url, init })
    return handler(url, init)
  })
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const auth = { token: 'page-token', appSecret: 'app-secret' }
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const formOf = (call: Call | undefined) => new URLSearchParams(typeof call?.init?.body === 'string' || call?.init?.body instanceof URLSearchParams ? call.init.body : '')

beforeEach(() => {
  calls = []
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a Page Reel’s finish call', () => {
  it('carries the title, the time in whole seconds, the audience and the AI label', () => {
    const params = pageReelFinishParams('555', {
      description: 'Words\n\n#a',
      state: 'SCHEDULED',
      title: 'A title',
      scheduledAt: Date.UTC(2026, 10, 18, 9, 30, 0, 750),
      audience: { countries: ['EG', 'SA'], minAge: 18 },
      aiLabel: true,
    })
    expect(params).toEqual({
      upload_phase: 'finish',
      video_id: '555',
      video_state: 'SCHEDULED',
      description: 'Words\n\n#a',
      title: 'A title',
      scheduled_publish_time: String(Date.UTC(2026, 10, 18, 9, 30, 0) / 1000),
      targeting: '{"geo_locations":{"countries":["EG","SA"]},"age_min":18}',
      is_ai_generated: 'true',
    })
  })

  it('carries nothing a person left as it was', () => {
    expect(pageReelFinishParams('555', { description: 'Words', state: 'PUBLISHED', audience: { countries: [], minAge: null } })).toEqual({
      upload_phase: 'finish',
      video_id: '555',
      video_state: 'PUBLISHED',
      description: 'Words',
    })
  })

  it('keeps an audience to its countries, its age, both, or nobody in particular', () => {
    expect(reelTargeting(undefined)).toBeNull()
    expect(reelTargeting({ countries: [], minAge: null })).toBeNull()
    expect(reelTargeting({ countries: ['EG'], minAge: null })).toBe('{"geo_locations":{"countries":["EG"]}}')
    expect(reelTargeting({ countries: [], minAge: 21 })).toBe('{"age_min":21}')
  })
})

describe('an Instagram container', () => {
  it('shares to the feed unless asked not to', () => {
    expect(instagramContainerParams('Hi', {})).toEqual({ media_type: 'REELS', caption: 'Hi', share_to_feed: 'true' })
    expect(instagramContainerParams('Hi', { shareToFeed: false }).share_to_feed).toBe('false')
  })

  it('opens a resumable upload for the bytes we send, and names a clip Meta fetches itself by its address (ADR-172)', () => {
    const params = instagramContainerParams('Hi', {})
    const clip = { body: new ReadableStream<Uint8Array>(), length: 3 }
    expect(containerForm(params, { kind: 'bytes', clip, reopen: async () => null, address: async () => null })).toEqual({ ...params, upload_type: 'resumable' })
    const url = 'https://dashboard.example.com/api/clip-fetch/clip-1.mp4?t=a-ticket'
    expect(containerForm(params, { kind: 'address', url })).toEqual({ ...params, video_url: url })
  })

  it('carries each choice as Meta names it, lists as JSON', () => {
    expect(
      instagramContainerParams('Hi', {
        collaborators: ['studio'],
        peopleTags: ['a.b', 'c'],
        coverAtMs: 2500,
        audioName: 'Original sound',
        aiLabel: true,
      }),
    ).toEqual({
      media_type: 'REELS',
      caption: 'Hi',
      share_to_feed: 'true',
      collaborators: '["studio"]',
      user_tags: '[{"username":"a.b"},{"username":"c"}]',
      thumb_offset: '2500',
      audio_name: 'Original sound',
      is_ai_generated: 'true',
    })
  })

  it('makes a trial Reel graduate as chosen, and does not share it to the feed', () => {
    const manual = instagramContainerParams('Hi', { trial: 'manual', shareToFeed: true })
    expect(manual.trial_params).toBe('{"graduation_strategy":"MANUAL"}')
    expect(manual.share_to_feed).toBeUndefined()
    expect(instagramContainerParams('Hi', { trial: 'performance' }).trial_params).toBe('{"graduation_strategy":"SS_PERFORMANCE"}')
  })
})

describe('a scheduled Reel', () => {
  it('reads as scheduled while Meta holds it, and published once its time has come', () => {
    expect(reelStateOf({ video_status: 'ready', publishing_phase: { status: 'not_started', publish_status: 'scheduled' } })).toBe('scheduled')
    expect(reelStateOf({ video_status: 'ready', publishing_phase: { status: 'complete', publish_status: 'published' } })).toBe('published')
  })

  it('is taken down with a DELETE, its token in the query', async () => {
    respond(() => json({ success: true }))
    expect(await deleteReel('555', auth)).toEqual({ ok: true, value: undefined })
    expect(calls[0]?.init?.method).toBe('DELETE')
    expect(calls[0]?.url.pathname).toBe('/v25.0/555')
    expect(calls[0]?.url.searchParams.get('access_token')).toBe('page-token')
  })
})

describe('a Reel’s cover', () => {
  it('knows an image by its first bytes', () => {
    expect(imageTypeOf(JPEG_BYTES)).toBe('image/jpeg')
    expect(imageTypeOf(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png')
    expect(imageTypeOf(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBeNull()
  })

  it('goes as a multipart image, preferred, the token in the form and not the address', async () => {
    respond(() => json({ success: true }))
    expect(await setReelCover('555', JPEG_BYTES, auth)).toEqual({ ok: true, value: undefined })
    const call = calls[0]
    expect(call?.url.toString()).toBe('https://graph.facebook.com/v25.0/555/thumbnails')
    expect(call?.url.search).toBe('')
    const form = call?.init?.body as FormData
    expect(form.get('is_preferred')).toBe('true')
    expect(form.get('access_token')).toBe('page-token')
    const source = form.get('source') as File
    expect(source.type).toBe('image/jpeg')
    expect(new Uint8Array(await source.arrayBuffer())).toEqual(JPEG_BYTES)
  })

  it('sends nothing for a file that is not an image', async () => {
    respond(() => json({ success: true }))
    const answer = await setReelCover('555', new Uint8Array([1, 2, 3, 4]), auth)
    expect(answer.ok).toBe(false)
    expect(calls).toEqual([])
  })
})

describe('an A/B test', () => {
  const input = {
    pageId: '1234',
    name: 'Clip 2',
    description: 'Two versions',
    goal: 'REELS_PLAYS' as const,
    // Facebook video ids as they are today: sixteen digits, under 2^53 (a Reel of this project's was 1527395002533391)
    videoIds: ['1527395002533391', '1527395002533392'],
    controlId: '1527395002533391',
    minutes: 90,
  }

  it('is created with the versions as strings, the control, the goal and the duration in seconds', async () => {
    expect(abTestParams({ ...input, startsAt: Date.UTC(2026, 10, 18, 9, 0, 0, 400) })).toEqual({
      name: 'Clip 2',
      description: 'Two versions',
      optimization_goal: 'REELS_PLAYS',
      experiment_video_ids: '["1527395002533391","1527395002533392"]',
      control_video_id: '1527395002533391',
      duration: '5400',
      scheduled_experiment_timestamp: String(Date.UTC(2026, 10, 18, 9, 0, 0) / 1000),
    })
    respond(() => json({ id: 777 }))
    expect(await createAbTest(input, auth)).toEqual({ ok: true, value: { id: '777' } })
    expect(formOf(calls[0]).get('control_video_id')).toBe('1527395002533391')
  })

  it('is refused here when its control is not one of its versions', async () => {
    respond(() => json({ id: 777 }))
    expect((await createAbTest({ ...input, controlId: '999' }, auth)).ok).toBe(false)
    expect(calls).toEqual([])
  })

  it('reads its winner once Meta has declared one, and none before', async () => {
    // Meta's example writes the winner as a bare number
    respond(() => json({ publish_status: 'LIVE', test_insights: { declared_winning_video: 1527395002533392 } }))
    expect(await readAbTest('777', auth)).toEqual({ ok: true, value: { winner: '1527395002533392' } })
    respond(() => json({ publish_status: 'LIVE', test_insights: {} }))
    expect(await readAbTest('777', auth)).toEqual({ ok: true, value: { winner: null } })
  })

  it('never takes a winner whose digits a number could not hold: one is asked again, none linked wrongly', async () => {
    respond(() => new Response('{"publish_status":"LIVE","test_insights":{"declared_winning_video":55500000000000002}}', { status: 200 }))
    expect(await readAbTest('777', auth)).toEqual({ ok: true, value: { winner: null } })
  })
})
