import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { META_SCOPES, authorizeUrl, exchangeCode, listPages, mayPublish } from './login'

type Call = { url: URL; init: RequestInit | undefined }
let calls: Call[]

function respond(handler: (url: URL) => Response) {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    calls.push({ url, init })
    return Promise.resolve(handler(url))
  })
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  calls = []
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('authorizeUrl', () => {
  const base = { appId: '123456789', redirectUri: 'https://dashboard.uwumat9.com/auth/facebook/callback', state: 'state-1' }

  it('opens the dialog with the app’s Facebook Login for Business configuration, and no scope, when it has one', () => {
    const url = new URL(authorizeUrl({ ...base, loginConfigId: '987654321' }))
    expect(url.origin + url.pathname).toBe('https://www.facebook.com/v25.0/dialog/oauth')
    expect(url.searchParams.get('config_id')).toBe('987654321')
    expect(url.searchParams.get('override_default_response_type')).toBe('true')
    expect(url.searchParams.has('scope')).toBe(false)
    expect(url.searchParams.get('state')).toBe('state-1')
    expect(url.searchParams.get('redirect_uri')).toBe(base.redirectUri)
    expect(url.searchParams.get('response_type')).toBe('code')
  })

  it('asks for the six permissions itself when the app has no configuration', () => {
    const url = new URL(authorizeUrl({ ...base, loginConfigId: null }))
    expect(url.searchParams.get('scope')).toBe(META_SCOPES.join(','))
    expect(url.searchParams.has('config_id')).toBe(false)
  })
})

describe('exchangeCode', () => {
  const input = {
    appId: '123456789',
    appSecret: 'app-secret',
    redirectUri: 'https://dashboard.uwumat9.com/auth/facebook/callback',
    code: 'the-code',
    now: new Date('2026-11-13T00:00:00.000Z'),
  }

  it('turns the code into a short-lived token, and that into a long-lived one with its end', async () => {
    respond((url) =>
      url.searchParams.get('grant_type') === 'fb_exchange_token'
        ? json({ access_token: 'long-token', expires_in: 5_184_000 })
        : json({ access_token: 'short-token', expires_in: 3600 }),
    )
    const answer = await exchangeCode(input)
    expect(answer).toEqual({ ok: true, value: { token: 'long-token', expiresAt: '2027-01-12T00:00:00.000Z' } })
    expect(calls[0]?.url.searchParams.get('code')).toBe('the-code')
    expect(calls[0]?.url.searchParams.get('redirect_uri')).toBe(input.redirectUri)
    expect(calls[1]?.url.searchParams.get('fb_exchange_token')).toBe('short-token')
  })

  it('stops at a refused code, and never asks for a long-lived token', async () => {
    respond(() => json({ error: { message: 'This authorization code has been used.', code: 100 } }, 400))
    const answer = await exchangeCode(input)
    expect(answer).toMatchObject({ ok: false, error: { kind: 'rejected', code: 100 } })
    expect(calls).toHaveLength(1)
  })
})

describe('listPages and mayPublish', () => {
  it('reads each Page with its token and linked Instagram account', async () => {
    respond(() =>
      json({
        data: [
          { id: '111', name: 'Page one', access_token: 'p1', tasks: ['CREATE_CONTENT', 'MANAGE'], instagram_business_account: { id: '17841', username: 'one' } },
          { id: '222', name: 'Page two', access_token: 'p2', tasks: ['ANALYZE'] },
          { id: '333', name: 'Page three' },
        ],
      }),
    )
    const answer = await listPages({ token: 'user-token', appSecret: 'app-secret' })
    expect(answer.ok).toBe(true)
    const pages = answer.ok ? answer.value : []
    expect(pages.map((page) => [page.id, mayPublish(page)])).toEqual([
      ['111', true],
      ['222', false],
      ['333', false],
    ])
    expect(pages[0]?.instagram_business_account).toEqual({ id: '17841', username: 'one' })
    expect(calls[0]?.url.searchParams.get('fields')).toContain('instagram_business_account{id,username}')
  })

  it('refuses a Page id that is not a number rather than build a path from it', async () => {
    respond(() => json({ data: [{ id: '../me', access_token: 'p1' }] }))
    expect((await listPages({ token: 'user-token', appSecret: 'app-secret' })).ok).toBe(false)
  })
})
