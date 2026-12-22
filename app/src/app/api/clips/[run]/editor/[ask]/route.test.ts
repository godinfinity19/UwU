import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'
import { COVER_FRAME_MAX_BYTES } from '@/lib/editor/cover'

/**
 * Where a page asks the editor for something of one clip (ADR-169, ADR-137, ADR-151). What each answer says is tested
 * with the function that gives it (`editor-actions.test.ts`); here: each address asks its own function with what the
 * page sent, reads no more of a body than it may hold, and answers only a page of its own origin.
 */

const RUN = '77777777-7777-4777-8777-777777777777'
const doors = vi.hoisted(() => ({ writeWords: vi.fn(), writeHook: vi.fn(), pickCoverMoment: vi.fn(), paintCover: vi.fn() }))
vi.mock('@/app/(dashboard)/workflows/editor-actions', () => doors)

const { POST } = await import('./route')

const FRAME = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])

function ask(name: string, body: BodyInit, site: string | null = 'same-origin'): Promise<Response> {
  const request = new Request(`https://dashboard.shop.example.com/api/clips/${RUN}/editor/${name}`, {
    method: 'POST',
    body,
    headers: site === null ? {} : { 'sec-fetch-site': site },
  })
  return POST(request, { params: Promise.resolve({ run: RUN, ask: name }) })
}
const calls = (): number => Object.values(doors).reduce((sum, door) => sum + door.mock.calls.length, 0)

describe('asking the editor for something of a clip', () => {
  beforeEach(() => {
    for (const door of Object.values(doors)) door.mockReset().mockResolvedValue(ok({ said: true }))
  })

  it('hands each ask to its own function, with what the page sent, and answers as JSON no cache keeps', async () => {
    const words = await ask('words', JSON.stringify({ clip: 2, platforms: ['youtube'], language: 'fr' }))
    expect(doors.writeWords.mock.calls).toEqual([[RUN, 2, ['youtube'], 'fr']])
    expect([words.status, words.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
    expect(await words.json()).toEqual(ok({ said: true }))

    await ask('hook', JSON.stringify({ clip: 3 }))
    expect(doors.writeHook.mock.calls).toEqual([[RUN, 3]])
    await ask('moment', JSON.stringify({ clip: 4 }))
    expect(doors.pickCoverMoment.mock.calls).toEqual([[RUN, 4]])
    await ask('cover', FRAME)
    expect(doors.paintCover.mock.calls).toEqual([[RUN, FRAME]])
    expect(calls()).toBe(4)
  })

  it('hands a refusal on as the function said it', async () => {
    doors.writeWords.mockResolvedValue(fail('editor.err.limit'))
    const res = await ask('words', JSON.stringify({ clip: 1, platforms: ['tiktok'] }))
    expect([res.status, await res.json()]).toEqual([200, fail('editor.err.limit')])
  })

  it('asks nothing for a page of another origin, an engine on a name beside ours included: an ask costs us', async () => {
    for (const site of ['same-site', 'cross-site', 'none']) {
      const res = await ask('words', JSON.stringify({ clip: 1, platforms: ['tiktok'] }), site)
      expect([res.status, await res.json()]).toEqual([403, fail('err.forbidden')])
    }
    expect(calls()).toBe(0)
    await ask('hook', JSON.stringify({ clip: 1 }), null)
    expect(calls()).toBe(1)
  })

  it('knows no other ask, a name every object carries included', async () => {
    for (const name of ['publish', 'constructor', '__proto__']) expect((await ask(name, '{}')).status).toBe(404)
    expect(calls()).toBe(0)
  })

  it('reads no more of a body than an ask may hold, and nothing that is not an object', async () => {
    for (const body of [JSON.stringify({ clip: 1, platforms: ['x'.repeat(5_000)] }), 'not json', '[1]', 'null', '']) {
      const res = await ask('words', body)
      expect([res.status, await res.json()], body.slice(0, 20)).toEqual([200, fail('err.invalid')])
    }
    expect(calls()).toBe(0)
  })

  it('paints from no frame larger than the painter takes', async () => {
    await ask('cover', new Uint8Array(COVER_FRAME_MAX_BYTES + 1).fill(0xff))
    expect(doors.paintCover.mock.calls).toEqual([[RUN, null]])
  })
})
