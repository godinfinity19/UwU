import { describe, expect, it } from 'vitest'

import { LOCALE_COOKIE } from '../i18n'

import { awayAnswer, RETRY_AFTER_SECONDS } from './away'

const ask = (headers: Record<string, string> = {}): Request =>
  new Request('https://dashboard.example.com/overview', { headers })

describe('the answer while our own server is out of reach', () => {
  it('is a 503 that says when to ask again, or a 502 when an answer was cut on its way', async () => {
    const answer = awayAnswer(ask())
    expect(answer.status).toBe(503)
    expect(answer.headers.get('retry-after')).toBe(String(RETRY_AFTER_SECONDS))
    expect(await answer.json()).toMatchObject({ error: 'away' })
    expect(awayAnswer(ask(), 502).status).toBe(502)
  })

  it('says the work is safe in both languages, and never names our machinery', async () => {
    const page = { accept: 'text/html' }
    const english = await awayAnswer(ask(page)).text()
    const arabic = await awayAnswer(ask({ ...page, cookie: `${LOCALE_COOKIE}=ar` })).text()
    expect(english).toContain('your work is safe')
    expect(arabic).toContain('عملك محفوظ')
    for (const words of [english, arabic])
      expect(words).not.toMatch(/server|cloudflare|tunnel|docker|خادم/i)
  })
})
