import { describe, expect, it } from 'vitest'

import { LOCALE_COOKIE } from '../i18n'

import { backSoonAnswer, type BackSoon } from './back-soon'

const PAGE = 'https://dashboard.example.com/overview'
const SAID: BackSoon = {
  reason: { en: 'We are painting the walls.', ar: 'نطلي الجدران.' },
  error: 'painting',
  status: 503,
  retryAfterSeconds: 90,
}
const asPage = { accept: 'text/html,application/xhtml+xml', 'sec-fetch-dest': 'document' }

describe('back in a few minutes', () => {
  it('is one calm page for a person, which tries again by itself', async () => {
    const answer = backSoonAnswer(new Request(PAGE, { headers: asPage }), SAID)
    expect(answer.status).toBe(503)
    expect(answer.headers.get('retry-after')).toBe('90')
    expect(answer.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(answer.headers.get('cache-control')).toBe('no-store')
    expect(answer.headers.get('content-language')).toBe('en')
    const page = await answer.text()
    expect(page).toContain('Back in a few minutes')
    expect(page).toContain('We are painting the walls.')
    expect(page).toContain('<meta http-equiv="refresh" content="30">')
  })

  it('is in the visitor’s language, by the cookie the product keeps it in', async () => {
    const answer = backSoonAnswer(
      new Request(PAGE, { headers: { ...asPage, cookie: `a=b; ${LOCALE_COOKIE}=ar; c=d` } }),
      SAID,
    )
    expect(answer.headers.get('content-language')).toBe('ar')
    const page = await answer.text()
    expect(page).toContain('<html lang="ar" dir="rtl">')
    expect(page).toContain('نعود بعد دقائق قليلة')
    expect(page).toContain('نطلي الجدران.')
  })

  it('loads our own picture and nothing else: its policy names one nonce, and a new one each time', async () => {
    const policies = await Promise.all(
      [1, 2].map(async () => {
        const answer = backSoonAnswer(new Request(PAGE, { headers: asPage }), SAID)
        const policy = answer.headers.get('content-security-policy') ?? ''
        const nonce = /style-src 'nonce-([^']+)'/.exec(policy)?.[1] as string
        expect(policy).toContain("default-src 'none'")
        expect(policy).toContain("img-src 'self'")
        expect(await answer.text()).toContain(`<style nonce="${nonce}">`)
        return nonce
      }),
    )
    expect(policies[0]).not.toBe(policies[1])
    const answer = backSoonAnswer(new Request(PAGE, { headers: asPage }), SAID)
    expect(answer.headers.get('x-frame-options')).toBe('DENY')
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff')
    expect(answer.headers.get('strict-transport-security')).toContain('max-age=')
  })

  it('is one sentence for a server action, which the page shows as the error it is', async () => {
    const request = new Request(PAGE, {
      method: 'POST',
      headers: { ...asPage, 'next-action': 'a1' },
      body: 'x',
    })
    const answer = backSoonAnswer(request, SAID)
    expect(answer.status).toBe(503)
    // Next's client compares the type whole, and words any other one "an unexpected response"
    expect(answer.headers.get('content-type')).toBe('text/plain')
    expect(await answer.text()).toBe('Back in a few minutes. We are painting the walls.')
  })

  it('is JSON for everything else that asks: a page’s own reads, a platform, a script', async () => {
    const asked = [
      new Request('https://dashboard.example.com/api/clips/r1'),
      new Request(PAGE, { headers: { ...asPage, rsc: '1' } }),
      new Request('https://dashboard.example.com/api/auth/signout', {
        method: 'POST',
        headers: asPage,
      }),
    ]
    for (const request of asked) {
      const answer = backSoonAnswer(request, SAID)
      expect(answer.status).toBe(503)
      expect(answer.headers.get('retry-after')).toBe('90')
      expect(answer.headers.get('content-type')).toBe('application/json')
      expect(await answer.json()).toEqual({
        error: 'painting',
        message: 'Back in a few minutes. We are painting the walls.',
      })
    }
  })

  it('has no body for HEAD, and the status it is given', async () => {
    const answer = backSoonAnswer(new Request(PAGE, { method: 'HEAD', headers: asPage }), {
      ...SAID,
      status: 502,
    })
    expect(answer.status).toBe(502)
    expect(answer.body).toBeNull()
  })
})
