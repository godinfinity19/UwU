import { describe, expect, it, vi } from 'vitest'

import { fail, ok } from '@/lib/action-result'

import { answerOwnPage } from './own-page'

/**
 * What a route answers the dashboard's own page (ADR-169). Next asks of every server action that its own page sent it;
 * what left the actions for a route keeps that, a read included: one spends an engine's calls or a platform's quota.
 */

const from = (site?: string): Request => new Request('https://dashboard.shop.example.com/api/x', { headers: site ? { 'sec-fetch-site': site } : {} })

describe('answering the dashboard’s own page', () => {
  it('answers what was asked, a refusal included, as JSON no cache keeps', async () => {
    for (const answer of [ok({ n: 1 }), fail('err.notFound')]) {
      const res = await answerOwnPage(from('same-origin'), async () => answer)
      expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'private, no-store'])
      expect(await res.json()).toEqual(answer)
    }
  })

  it('answers a browser that does not say where the ask came from', async () => {
    expect(await (await answerOwnPage(from(), async () => ok(1))).json()).toEqual(ok(1))
  })

  it('asks nothing for a page of another origin, an engine on a name beside ours included', async () => {
    const ask = vi.fn(async () => ok(1))
    for (const site of ['same-site', 'cross-site', 'none']) {
      const res = await answerOwnPage(from(site), ask)
      expect([res.status, res.headers.get('cache-control')]).toEqual([403, 'private, no-store'])
      expect(await res.json()).toEqual(fail('err.forbidden'))
    }
    expect(ask).not.toHaveBeenCalled()
  })
})
