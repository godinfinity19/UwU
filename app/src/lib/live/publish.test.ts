import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Publishing at its boundary: after a write, the organisation's own room hears
 * what changed and when; off the Worker nothing happens; and a room that cannot
 * be reached never fails the write that came before it.
 */

const state = vi.hoisted(() => ({ env: null as Record<string, unknown> | null, told: [] as unknown[][] }))

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }))
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => {
    if (!state.env) throw new Error('not running on a Worker')
    return { env: state.env }
  },
}))

const { publishLive } = await import('./publish')

const ORG = '11111111-1111-4111-8111-111111111111'
const AT = new Date('2026-10-26T12:00:00.000Z')

function rooms(publish: (event: unknown) => Promise<number>): { named: string[]; namespace: object } {
  const named: string[] = []
  return {
    named,
    namespace: {
      idFromName: (name: string) => {
        named.push(name)
        return `id:${name}`
      },
      get: (id: unknown) => ({ id, publish }),
    },
  }
}

describe('publishLive', () => {
  beforeEach(() => {
    state.env = null
    state.told = []
  })

  it('does nothing off the Worker', async () => {
    await expect(publishLive(ORG, 'runs', AT)).resolves.toBeUndefined()
    expect(state.told).toEqual([])
  })

  it("tells the organisation's own room what changed and when", async () => {
    const publish = vi.fn(async () => 1)
    const room = rooms(publish)
    state.env = { LIVE_ROOM: room.namespace }

    await publishLive(ORG, 'connections', AT)

    expect(room.named).toEqual([ORG])
    expect(publish).toHaveBeenCalledWith({ topic: 'connections', at: '2026-10-26T12:00:00.000Z' })
  })

  it('never throws when the room cannot be reached, and tells what broke', async () => {
    const broke = new Error('room unreachable')
    state.env = {
      LIVE_ROOM: rooms(async () => {
        throw broke
      }).namespace,
    }

    await expect(publishLive(ORG, 'runs', AT)).resolves.toBeUndefined()
    expect(state.told).toEqual([['worker.binding', expect.any(String), 'warning', { binding: 'LIVE_ROOM', why: 'broke' }, { cause: broke }]])
  })

  it('never throws when the room cannot even be named', async () => {
    const broke = new Error('no such room')
    state.env = {
      LIVE_ROOM: {
        idFromName: () => {
          throw broke
        },
        get: () => ({}),
      },
    }
    await expect(publishLive(ORG, 'runs', AT)).resolves.toBeUndefined()
    expect(state.told).toHaveLength(1)
  })

  it('reports a Worker that has no room binding', async () => {
    state.env = {}

    await publishLive(ORG, 'runs', AT)

    expect(state.told).toEqual([['worker.binding', expect.stringContaining('LIVE_ROOM'), 'error', { binding: 'LIVE_ROOM', why: 'missing' }]])
  })
})
