import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Publishing at its boundary: after a write, the organisation's own room hears
 * what changed and when; off the Worker nothing happens; and a room that cannot
 * be reached never fails the write that came before it.
 */

const state = vi.hoisted(() => ({ env: null as Record<string, unknown> | null }))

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
    vi.restoreAllMocks()
  })

  it('does nothing off the Worker', async () => {
    await expect(publishLive(ORG, 'runs', AT)).resolves.toBeUndefined()
  })

  it("tells the organisation's own room what changed and when", async () => {
    const publish = vi.fn(async () => 1)
    const room = rooms(publish)
    state.env = { LIVE_ROOM: room.namespace }

    await publishLive(ORG, 'connections', AT)

    expect(room.named).toEqual([ORG])
    expect(publish).toHaveBeenCalledWith({ topic: 'connections', at: '2026-10-26T12:00:00.000Z' })
  })

  it('never throws when the room cannot be reached, and says so in the log', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    state.env = {
      LIVE_ROOM: rooms(async () => {
        throw new Error('room unreachable')
      }).namespace,
    }

    await expect(publishLive(ORG, 'runs', AT)).resolves.toBeUndefined()
    expect(logged).toHaveBeenCalled()
  })

  it('reports a Worker that has no room binding', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    state.env = {}

    await publishLive(ORG, 'runs', AT)

    expect(logged).toHaveBeenCalledWith(expect.stringContaining('LIVE_ROOM'))
  })
})
