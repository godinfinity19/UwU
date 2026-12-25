import { afterEach, describe, expect, it, vi } from 'vitest'

import type { UrlRefusal } from '@/lib/net/safe-url'

import { openStored, type StoredEngine } from './stored'

/**
 * A stored connection before anything is sent to it: its engine has an adapter here, and its address still passes the
 * check, since a row may predate the check. The person's gate and the minute's jobs both pass through this.
 */

const state = vi.hoisted(() => ({ refusal: null as UrlRefusal | null, asked: [] as string[] }))

vi.mock('@/lib/net/safe-url', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/safe-url')>()),
  assertPublicHttpUrl: async (url: string) => {
    state.asked.push(url)
    return state.refusal ? { ok: false, reason: state.refusal } : { ok: true }
  },
}))

const stored = (engine: string) => ({ engine: engine as StoredEngine['engine'], base_url: 'https://engine.shop.example.com' })

afterEach(() => {
  state.refusal = null
  state.asked.length = 0
})

describe('a stored connection, opened', () => {
  it('gives the adapter of its engine once its address passed the check', async () => {
    const opened = await openStored(stored('n8n'))
    expect(opened).toMatchObject({ ok: true })
    expect(opened.ok && opened.adapter.probe).toBeTypeOf('function')
    expect(state.asked).toEqual(['https://engine.shop.example.com'])
  })

  it('names an engine it has never heard of, and one it has no adapter for, without looking at the address', async () => {
    expect(await openStored(stored('nonsense'))).toEqual({ ok: false, why: 'unknown' })
    expect(await openStored(stored('zapier'))).toEqual({ ok: false, why: 'unsupported' })
    expect(state.asked).toEqual([])
  })

  it('says why an address no longer passes, and gives no adapter', async () => {
    state.refusal = 'resolvesPrivate'
    expect(await openStored(stored('n8n'))).toEqual({ ok: false, why: 'refused', reason: 'resolvesPrivate' })
  })
})
