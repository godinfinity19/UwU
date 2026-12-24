import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeRooms, type FakeRooms } from '@/test/fake-rooms'

/**
 * An organisation's allowance at its boundary: one count in the organisation's room however many isolates its requests
 * reach, one organisation's never another's, and this isolate's own window wherever the room cannot be asked.
 */

const state = vi.hoisted(() => ({ env: null as Record<string, unknown> | null, told: [] as unknown[][] }))

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }))
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => {
    if (!state.env) throw new Error('not running on a Worker')
    return { env: state.env }
  },
}))

type Allowance = typeof import('./org-allowance')
/** Another isolate of the Worker: the same code with a memory of its own. */
async function isolate(): Promise<Allowance['withinAllowance']> {
  vi.resetModules()
  return (await import('./org-allowance')).withinAllowance
}

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '22222222-2222-4222-8222-222222222222'
const COVERS = { limit: 3, windowMs: 60_000 } as const
let rooms: FakeRooms

beforeEach(() => {
  rooms = fakeRooms()
  state.env = { LIVE_ROOM: rooms.binding }
  state.told = []
  vi.useRealTimers()
})

describe('withinAllowance', () => {
  it('is one count however many isolates an organisation’s requests reach', async () => {
    const answers: boolean[] = []
    for (let request = 0; request < 5; request++) answers.push(await (await isolate())(ORG, 'cover', COVERS))
    expect(answers).toEqual([true, true, true, false, false])
  })

  it('lets one of two simultaneous requests have the last place', async () => {
    const [first, second] = [await isolate(), await isolate()]
    await first(ORG, 'cover', COVERS)
    await first(ORG, 'cover', COVERS)
    const answers = await Promise.all([first(ORG, 'cover', COVERS), second(ORG, 'cover', COVERS)])
    expect(answers.filter(Boolean)).toHaveLength(1)
  })

  it('never counts one organisation’s requests against another’s, nor one allowance’s against another', async () => {
    const within = await isolate()
    for (let request = 0; request < 3; request++) await within(ORG, 'cover', COVERS)
    expect(await within(ORG, 'cover', COVERS)).toBe(false)
    expect(await within(OTHER_ORG, 'cover', COVERS)).toBe(true)
    expect(await within(ORG, 'hook', COVERS)).toBe(true)
  })

  it('counts what an attempt costs, in the room and in this isolate alike', async () => {
    for (const env of [state.env, null]) {
      state.env = env
      const within = await isolate()
      expect(await within(ORG, 'cover', COVERS, 2)).toBe(true)
      expect(await within(ORG, 'cover', COVERS, 2)).toBe(false)
    }
  })

  it('opens again for everyone the moment the room’s window closes, however often it refused meanwhile', async () => {
    vi.useFakeTimers()
    const within = await isolate()
    for (let request = 0; request < 3; request++) await within(ORG, 'cover', COVERS)
    vi.advanceTimersByTime(40_000)
    const late = await isolate()
    for (let request = 0; request < 9; request++) expect(await late(ORG, 'cover', COVERS)).toBe(false)
    vi.advanceTimersByTime(20_000)
    expect(await late(ORG, 'cover', COVERS)).toBe(true)
  })

  it('is this isolate’s window off the Worker, where nothing is missing', async () => {
    state.env = null
    const within = await isolate()
    const answers: boolean[] = []
    for (let request = 0; request < 4; request++) answers.push(await within(ORG, 'cover', COVERS))
    expect(answers).toEqual([true, true, true, false])
    expect(state.told).toEqual([])
  })

  it('falls back to this isolate’s window when the room breaks, and tells what broke without naming the organisation', async () => {
    const broke = new Error('room unreachable')
    state.env = { LIVE_ROOM: { idFromName: (name: string) => name, get: () => ({ countAllowance: async () => Promise.reject(broke) }) } }
    const within = await isolate()
    const answers: boolean[] = []
    for (let request = 0; request < 4; request++) answers.push(await within(ORG, 'cover', COVERS))
    expect(answers).toEqual([true, true, true, false])
    expect(state.told[0]).toEqual(['worker.binding', expect.not.stringContaining(ORG), 'warning', { binding: 'LIVE_ROOM', why: 'broke' }, { cause: broke }])
  })

  it('waits two seconds for a room that says nothing, then decides alone', async () => {
    vi.useFakeTimers()
    state.env = { LIVE_ROOM: { idFromName: (name: string) => name, get: () => ({ countAllowance: () => new Promise(() => undefined) }) } }
    const answer = (await isolate())(ORG, 'cover', COVERS)
    await vi.advanceTimersByTimeAsync(2_000)
    await expect(answer).resolves.toBe(true)
    expect(state.told).toHaveLength(1)
  })

  it('tells of a Worker deployed without its rooms, and still holds this isolate to the allowance', async () => {
    state.env = {}
    const within = await isolate()
    for (let request = 0; request < 3; request++) expect(await within(ORG, 'cover', COVERS)).toBe(true)
    expect(await within(ORG, 'cover', COVERS)).toBe(false)
    expect(state.told[0]).toEqual(['worker.binding', expect.stringContaining('LIVE_ROOM'), 'error', { binding: 'LIVE_ROOM', why: 'missing' }])
  })
})
