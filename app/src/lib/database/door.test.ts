import { describe, expect, it, vi } from 'vitest'

import { DOOR_HEADER, doorHeaders, keptOnItsHost } from './door'

describe('the door key of our own database', () => {
  it('is a header of every request, and no header where there is no key', () => {
    expect(doorHeaders({ doorKey: 'k-1' })).toEqual({ [DOOR_HEADER]: 'k-1' })
    expect(doorHeaders({})).toEqual({})
  })

  it('never follows a redirect with it, whatever way the headers were given', async () => {
    const sent = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response())
    const fetcher = keptOnItsHost(sent as unknown as typeof fetch)
    for (const headers of [{ [DOOR_HEADER]: 'k' }, new Headers({ 'X-Uwu-Door': 'k' }), [[DOOR_HEADER, 'k']] as [string, string][]]) {
      await fetcher('https://data.example.com/rest/v1/x', { headers })
      expect(sent.mock.lastCall?.[1]?.redirect).toBe('manual')
    }
  })

  it('leaves a request without the key exactly as it came', async () => {
    const sent = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response())
    const init = { headers: { apikey: 'a' } }
    await keptOnItsHost(sent as unknown as typeof fetch)('https://x.supabase.co/rest/v1/x', init)
    expect(sent.mock.lastCall?.[1]).toBe(init)
  })
})
