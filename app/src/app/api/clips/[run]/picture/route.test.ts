import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MemberRole } from '@/lib/org/types'
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase'

/**
 * The picture of a run's video, for a member of the run's organisation: an in-memory Supabase plays the
 * database and a fake `fetch` plays the platform that publishes the picture. What is promised: the page names a
 * run and the video is the one that run kept; a run of another organisation, or one that kept no request, has
 * no picture and nothing is fetched for it; and only a small JPEG is ever handed on, as a JPEG.
 */

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '99999999-9999-4999-8999-999999999999'
const RUN = '77777777-7777-4777-8777-777777777777'
const FOREIGN_RUN = '77777777-7777-4777-8777-000000000001'
const OLD_RUN = '77777777-7777-4777-8777-000000000002'
const VIDEO = 'dQw4w9WgXcQ'
const THEIR_VIDEO = 'zzzzzzzzzzz'
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, role: 'viewer' as MemberRole }))

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }))

const { GET } = await import('./route')

let asked: string[]

function platformAnswers(handler: () => Response): void {
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    asked.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    return Promise.resolve(handler())
  })
}

const jpeg = (): Response => new Response(JPEG.slice(), { headers: { 'content-type': 'image/jpeg' } })

const ask = (run: string): Promise<Response> =>
  GET(new Request(`https://dashboard.shop.example.com/api/clips/${run}/picture`), { params: Promise.resolve({ run }) })

const request = (videoId: string): Row => ({ v: 1, source: 'youtube', videoId, title: 'A long talk', channel: 'Corner Shop', quality: 'max', count: 3, destinations: [] })

beforeEach(() => {
  asked = []
  state.role = 'viewer'
  state.db = fakeDatabase()
  state.db.tables.workflow_runs = [
    { id: RUN, org_id: ORG, status: 'succeeded', request: request(VIDEO) },
    { id: FOREIGN_RUN, org_id: OTHER_ORG, status: 'succeeded', request: request(THEIR_VIDEO) },
    // a run from before requests were kept
    { id: OLD_RUN, org_id: ORG, status: 'succeeded', request: null },
  ]
  platformAnswers(jpeg)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the picture of a run’s video', () => {
  it('is the picture of the video the run kept, handed on as a JPEG the browser keeps for this person', async () => {
    const res = await ask(RUN)
    expect(res.status).toBe(200)
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([...JPEG])
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('cache-control')).toBe('private, max-age=86400')
    expect(asked).toEqual([`https://i.ytimg.com/vi/${VIDEO}/mqdefault.jpg`])
    // the run was read through the person's own client, in their organisation
    expect(state.db.queries).toHaveLength(1)
    expect(state.db.queries[0]?.client).toBe('user')
    expect(state.db.queries[0]?.filters).toContainEqual(['org_id', 'eq', ORG])
  })

  it('has none for a run of another organisation, and fetches nothing for it', async () => {
    const res = await ask(FOREIGN_RUN)
    expect(res.status).toBe(404)
    expect(asked).toEqual([])
  })

  it('has none for a run that kept no request, for an id that is not one, and fetches nothing for either', async () => {
    expect((await ask(OLD_RUN)).status).toBe(404)
    expect((await ask('not-a-run')).status).toBe(404)
    expect((await ask(`${RUN}/../x`)).status).toBe(404)
    expect(asked).toEqual([])
  })

  it('has none when the platform’s answer is not a small JPEG, and never stores a refusal', async () => {
    platformAnswers(() => new Response('<html><script>alert(1)</script></html>', { headers: { 'content-type': 'text/html' } }))
    const res = await ask(RUN)
    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await res.text()).toBe('')
  })
})
