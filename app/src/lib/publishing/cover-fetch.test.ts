import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { _clearRateLimits } from '@/lib/guardrails/rate-limit'
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * The cover Instagram fetches by itself once the database is ours: storage answers nobody without our gateway's key,
 * so the address is on our own site. What is pinned: while the database is Supabase's the address is its signed one;
 * after, the ticket in the address opens one publication's JPEG cover for six hours and nothing else, and a clip's
 * ticket never opens a cover nor the other way round.
 */

const KEY = Buffer.alloc(32, 7)
const ORG = '11111111-1111-4111-8111-111111111111'
const PUBLICATION = '42f72757-5cb3-4978-b88b-1c857a97dc8f'
const DASHBOARD = 'https://dashboard.uwumat9.com'
const NOW = Date.UTC(2026, 11, 18, 3, 0, 0)
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3, 4, 5, 6, 7])
const PATH = `covers/${ORG}/${PUBLICATION}.jpg`

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }))

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))
vi.mock('@/lib/env', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/env')>()), getEncryptionKey: () => KEY }))

const { keptCoverAddress } = await import('./kept-covers')
const { answerCoverFetch } = await import('./cover-fetch')
const { mintCoverTicket, verifyCoverTicket } = await import('./cover-ticket')
const { mintClipTicket, verifyClipTicket } = await import('./clip-ticket')

const secret = new Uint8Array(KEY)
const coverTicket = (at = NOW) => mintCoverTicket(secret, { orgId: ORG, publicationId: PUBLICATION }, at)
const fetchOf = (ticket: string | null, method: 'GET' | 'HEAD' = 'GET', range: string | null = null, at = NOW) =>
  answerCoverFetch(method, ticket, { userAgent: 'meta-externalagent/1.1', range }, at)

beforeEach(() => {
  _clearRateLimits()
  state.db = fakeDatabase()
  state.db.objects[PATH] = { bytes: JPEG.slice(), contentType: 'image/jpeg' }
  vi.stubEnv('DASHBOARD_URL', DASHBOARD)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('the address of a kept cover', () => {
  it('is Supabase’s signed address while the database is Supabase’s', async () => {
    const address = await keptCoverAddress(ORG, PUBLICATION)
    expect(address).not.toContain(DASHBOARD)
    expect(state.db.calls.map((call) => call.fn)).toContain('storage.createSignedUrl')
  })

  it('is on our own site once the database is ours, and opens the cover', async () => {
    vi.stubEnv('DATABASE_PHASE', 'own')
    const address = new URL((await keptCoverAddress(ORG, PUBLICATION))!)
    expect(`${address.origin}${address.pathname}`).toBe(`${DASHBOARD}/api/clip-fetch/cover.jpg`)
    const answered = await answerCoverFetch('GET', address.searchParams.get('t'), { userAgent: null, range: null })
    expect(new Uint8Array(await answered.arrayBuffer())).toEqual(JPEG)
  })

  it('is none where no cover was kept, or what was kept is no JPEG, or the site names no address', async () => {
    vi.stubEnv('DATABASE_PHASE', 'own')
    state.db.objects[PATH] = { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), contentType: 'image/png' }
    expect(await keptCoverAddress(ORG, PUBLICATION)).toBeNull()
    state.db.objects = {}
    expect(await keptCoverAddress(ORG, PUBLICATION)).toBeNull()
    state.db.objects[PATH] = { bytes: JPEG, contentType: 'image/jpeg' }
    vi.stubEnv('DASHBOARD_URL', '')
    vi.stubEnv('APP_URL', '')
    expect(await keptCoverAddress(ORG, PUBLICATION)).toBeNull()
  })
})

describe('a cover fetched from its address', () => {
  it('is handed over whole, as a JPEG nobody keeps or indexes', async () => {
    const answered = await fetchOf(await coverTicket())
    expect(answered.status).toBe(200)
    expect([answered.headers.get('content-type'), answered.headers.get('content-length'), answered.headers.get('accept-ranges'), answered.headers.get('cache-control')]).toEqual(['image/jpeg', '10', 'bytes', 'private, no-store'])
    expect(answered.headers.get('x-robots-tag')).toContain('noindex')
  })

  it('answers Meta’s first asks: a HEAD with no body, and the first byte with where it lies', async () => {
    const head = await fetchOf(await coverTicket(), 'HEAD')
    expect([head.status, head.headers.get('content-length'), await head.text()]).toEqual([200, '10', ''])
    const first = await fetchOf(await coverTicket(), 'GET', 'bytes=0-0')
    expect([first.status, first.headers.get('content-range'), first.headers.get('content-length')]).toEqual([206, 'bytes 0-0/10', '1'])
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(JPEG.subarray(0, 1))
    expect((await fetchOf(await coverTicket(), 'GET', 'bytes=10-')).status).toBe(416)
  })

  it('lasts six hours', async () => {
    const ticket = await coverTicket()
    expect((await fetchOf(ticket, 'GET', null, NOW + 6 * 3600_000 - 1000)).status).toBe(200)
    expect((await fetchOf(ticket, 'GET', null, NOW + 6 * 3600_000 + 1000)).status).toBe(404)
  })

  it('is a 404 for no ticket, a bent one, a cover that is gone and one that is no JPEG', async () => {
    const ticket = await coverTicket()
    expect((await fetchOf(null)).status).toBe(404)
    expect((await fetchOf(`${ticket}x`)).status).toBe(404)
    state.db.objects[PATH] = { bytes: new Uint8Array([1, 2, 3]), contentType: 'image/jpeg' }
    expect((await fetchOf(ticket)).status).toBe(404)
    // a PNG is a picture the bucket may hold, and still not what this address hands out
    state.db.objects[PATH] = { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), contentType: 'image/png' }
    expect((await fetchOf(ticket)).status).toBe(404)
    state.db.objects = {}
    expect((await fetchOf(ticket)).status).toBe(404)
  })

  it('stops past ten fetches in ten minutes of one publication', async () => {
    const ticket = await coverTicket()
    for (let i = 0; i < 10; i += 1) expect((await fetchOf(ticket)).status).toBe(200)
    expect((await fetchOf(ticket)).status).toBe(429)
  })

  it('is opened by its own kind of ticket alone, and opens no clip', async () => {
    const clip = await mintClipTicket(secret, { orgId: ORG, publicationId: PUBLICATION, bytes: 10 }, NOW)
    expect(await verifyCoverTicket(secret, clip, NOW)).toBeNull()
    expect(await verifyClipTicket(secret, await coverTicket(), NOW)).toBeNull()
    expect((await fetchOf(clip)).status).toBe(404)
  })
})
