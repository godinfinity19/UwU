import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MemberRole } from '@/lib/org/types'
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * The picture of a video in a channel's list, for a member of the organisation that keeps the list: an in-memory
 * Supabase plays the database and a fake `fetch` plays the platform that publishes the picture. What is promised: the
 * page names a row of the list, never a video, so this origin cannot be asked for a picture of anyone's choosing; a
 * row of another organisation, or a name that is not a row, has no picture and nothing is fetched for it; and only a
 * small JPEG is ever handed on, as a JPEG.
 */

vi.mock('server-only', () => ({}))

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '99999999-9999-4999-8999-999999999999'
const ROW = '66666666-6666-4666-8666-666666666661'
const THEIR_ROW = '66666666-6666-4666-8666-666666666662'
const VIDEO = 'dQw4w9WgXcQ'
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, role: 'viewer' as MemberRole }))

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }))

const { GET } = await import('./route')

let asked: string[]

function platformAnswers(handler: () => Response): void {
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    asked.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    return Promise.resolve(handler())
  })
}

const ask = (video: string): Promise<Response> =>
  GET(new Request(`https://dashboard.shop.example.com/api/channel-videos/${video}/picture`), { params: Promise.resolve({ video }) })

beforeEach(() => {
  asked = []
  state.role = 'viewer'
  state.db = fakeDatabase()
  state.db.tables.channel_videos = [
    { id: ROW, org_id: ORG, video_id: VIDEO },
    { id: THEIR_ROW, org_id: OTHER_ORG, video_id: 'zzzzzzzzzzz' },
  ]
  platformAnswers(() => new Response(JPEG.slice(), { headers: { 'content-type': 'image/jpeg' } }))
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the picture of a video in a channel’s list', () => {
  it('is the picture of the row’s video, handed on as a JPEG the browser keeps for this person', async () => {
    const res = await ask(ROW)
    expect(res.status).toBe(200)
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([...JPEG])
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('cache-control')).toBe('private, max-age=86400')
    expect(asked).toEqual([`https://i.ytimg.com/vi/${VIDEO}/mqdefault.jpg`])
    // the row was read in the person's organisation
    const read = state.db.queries.find((query) => query.table === 'channel_videos')
    expect(read?.filters).toContainEqual(['org_id', 'eq', ORG])
  })

  it('has none for a row of another organisation, or a name that is not a row, and fetches nothing for them', async () => {
    expect((await ask(THEIR_ROW)).status).toBe(404)
    expect((await ask('not-a-row')).status).toBe(404)
    expect((await ask(`${ROW}/../x`)).status).toBe(404)
    expect(asked).toEqual([])
  })

  it('has none when the platform’s answer is not a small JPEG, and never stores a refusal', async () => {
    platformAnswers(() => new Response('<html><script>alert(1)</script></html>', { headers: { 'content-type': 'text/html' } }))
    const res = await ask(ROW)
    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await res.text()).toBe('')
  })
})
