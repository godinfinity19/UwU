import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

import { LOCALE_COOKIE } from '@/lib/i18n'
import { LIVE_SOCKET_PATH } from '@/lib/live/protocol'
import { APEX_ALLOWED } from '@/lib/site-paths'

import type { DatabasePhase } from './phase'
import { letGoWhilePaused, pausedAnswer, workerPhase } from './pause'

const APEX = 'https://uwumat9.com'
const DASHBOARD = 'https://dashboard.uwumat9.com'

type Ask = { method?: string; headers?: Record<string, string> }
const ask = (address: string, { method = 'GET', headers = {} }: Ask = {}) =>
  new Request(address, { method, headers: { accept: 'text/html,application/xhtml+xml', ...headers } })

const ACTION = { method: 'POST', headers: { 'next-action': 'abc', accept: 'text/x-component' } }

/** The phases of the move in their order; `supabase`, before it, holds nothing. */
const MOVE = ['moving', 'settling', 'own'] as const satisfies readonly DatabasePhase[]

/** Every kind of address the Worker is asked, on both hosts, and the first phase of the move that lets it through. */
const ADDRESSES: readonly [string, string, Ask, (typeof MOVE)[number]][] = [
  ['the landing', `${APEX}/`, {}, 'moving'],
  ['a public page', `${APEX}/pricing`, {}, 'moving'],
  ['a public page on the dashboard host, which redirects to the site', `${DASHBOARD}/pricing`, {}, 'moving'],
  ['a crawler file', `${APEX}/robots.txt`, {}, 'moving'],
  ['a crawler file of the dashboard', `${DASHBOARD}/robots.txt`, {}, 'moving'],
  ['a built asset', `${DASHBOARD}/_next/static/chunks/a.js`, {}, 'moving'],
  ['the logo', `${DASHBOARD}/brand/logo-96.png`, {}, 'moving'],
  ['the mascot', `${APEX}/uwu/uwu-status.js`, {}, 'moving'],
  ['health on the site', `${APEX}/api/health`, {}, 'moving'],
  ['health on the dashboard', `${DASHBOARD}/api/health`, {}, 'moving'],
  ['the dashboard’s root', `${DASHBOARD}/`, {}, 'settling'],
  ['a dashboard page', `${DASHBOARD}/overview`, {}, 'settling'],
  ['a path that climbs out of the assets', `${DASHBOARD}/_next/../overview`, {}, 'settling'],
  ['an invitation, which a look does not accept', `${DASHBOARD}/invite/token`, {}, 'settling'],
  ['a sign-in page', `${DASHBOARD}/login`, {}, 'settling'],
  ['a sign-in page asked of the site', `${APEX}/signup`, {}, 'settling'],
  ['the sign-in itself', `${DASHBOARD}/login`, ACTION, 'settling'],
  ['the sign-in return', `${APEX}/auth/callback?code=c`, {}, 'settling'],
  ['a mail’s link', `${DASHBOARD}/auth/verify?token=t&type=signup`, {}, 'settling'],
  ['a new account', `${DASHBOARD}/signup`, ACTION, 'own'],
  ['a server action on a dashboard page', `${DASHBOARD}/workflows`, ACTION, 'own'],
  ['a server action sent to a public page', `${APEX}/pricing`, ACTION, 'own'],
  ['any write to a public page', `${APEX}/`, { method: 'POST' }, 'own'],
  ['a platform’s callback, which keeps an account', `${DASHBOARD}/auth/youtube/callback?code=c`, {}, 'own'],
  ['a run’s place, which a read keeps', `${DASHBOARD}/api/clips/x`, {}, 'own'],
  ['what a publish window reads, which renews a sign-in', `${DASHBOARD}/api/publishing-accounts/facts`, {}, 'own'],
  ['a clip', `${DASHBOARD}/api/clips/x/clip-1.mp4`, {}, 'own'],
  ['a route under api named like a picture', `${DASHBOARD}/api/clips/x/poster.jpg`, {}, 'own'],
  ['an engine’s word of a run', `${DASHBOARD}/api/hooks/runs/c`, { method: 'POST' }, 'own'],
  ['an agent’s ask', `${DASHBOARD}/api/ops/agent`, { method: 'POST' }, 'own'],
  ['a command of the operator', `${DASHBOARD}/api/ops/hosting`, { method: 'POST' }, 'own'],
  ['a Vault consumer’s call', `${DASHBOARD}/api/vault/calls`, { method: 'POST' }, 'own'],
  ['the live socket', `${DASHBOARD}${LIVE_SOCKET_PATH}`, { headers: { upgrade: 'websocket' } }, 'own'],
  ['the sign-out route', `${APEX}/api/auth/signout`, { method: 'POST' }, 'own'],
]

describe('the pause, over every phase and address', () => {
  it.each(ADDRESSES)('%s', async (_what, address, asked, opens) => {
    expect(pausedAnswer(ask(address, asked), 'supabase'), 'supabase').toBeNull()
    for (const phase of MOVE) {
      const paused = pausedAnswer(ask(address, asked), phase)
      if (MOVE.indexOf(phase) >= MOVE.indexOf(opens)) {
        expect(paused, phase).toBeNull()
        continue
      }
      expect(paused?.status, phase).toBe(503)
      expect(Number(paused?.headers.get('retry-after'))).toBeGreaterThan(0)
      expect(paused?.headers.get('cache-control')).toBe('no-store')
    }
  })

  it('leaves open exactly what the site answers itself, but for its endpoints', () => {
    for (const path of APEX_ALLOWED) {
      const open = pausedAnswer(ask(`${APEX}${path}`), 'moving') === null
      expect(open, path).toBe(path === '/api/health' || (!path.startsWith('/api/') && !path.startsWith('/auth/')))
    }
  })
})

describe('what a paused visitor reads', () => {
  const page = async (cookie?: string) => {
    const paused = pausedAnswer(ask(`${DASHBOARD}/overview`, { headers: cookie ? { cookie } : {} }), 'moving')
    return { headers: paused!.headers, html: await paused!.text() }
  }

  it('is a page in English when no language was chosen', async () => {
    const { headers, html } = await page()
    expect(headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(html).toContain('<html lang="en" dir="ltr">')
    expect(html).toContain('Back in a few minutes')
    expect(html).toContain('http-equiv="refresh" content="30"')
    expect(html).toContain('/brand/logo-96.png')
  })

  it('is Arabic, right to left, when the visitor chose Arabic', async () => {
    const { html } = await page(`a=b; ${LOCALE_COOKIE}=ar`)
    expect(html).toContain('<html lang="ar" dir="rtl">')
    expect(html).not.toContain('Back in a few')
  })

  it('never explains our machinery', async () => {
    for (const cookie of [undefined, `${LOCALE_COOKIE}=ar`]) {
      const { html } = await page(cookie)
      expect(html).not.toMatch(/supabase|database|server|cloudflare|postgres|قاعدة|خادم/i)
    }
  })

  it('has a strict policy of its own, with the site’s security headers', async () => {
    const { headers, html } = await page()
    const policy = headers.get('content-security-policy') ?? ''
    const nonce = /style-src 'nonce-([^']+)'/.exec(policy)?.[1]
    expect(policy).toContain("default-src 'none'")
    expect(policy).toContain("img-src 'self'")
    expect(policy).not.toContain('unsafe')
    expect(html).toContain(`<style nonce="${nonce}">`)
    const config = readFileSync(fileURLToPath(new URL('../../../next.config.mjs', import.meta.url)), 'utf8')
    for (const name of ['X-Frame-Options', 'X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy', 'Strict-Transport-Security']) {
      const value = headers.get(name)
      expect(value, name).toBeTruthy()
      expect(config, name).toContain(value)
    }
  })

  it('is a sentence in plain text to a server action, so the page can word it', async () => {
    const paused = pausedAnswer(ask(`${DASHBOARD}/workflows`, ACTION), 'moving')!
    expect(paused.headers.get('content-type')).toBe('text/plain')
    expect(await paused.text()).toContain('Back in a few minutes')
  })

  it('is JSON to a request for data, in the visitor’s language', async () => {
    const paused = pausedAnswer(ask(`${DASHBOARD}/api/clips/x`, { headers: { accept: '*/*', cookie: `${LOCALE_COOKIE}=ar` } }), 'moving')!
    const body = (await paused.json()) as { error: string; message: string }
    expect(body.error).toBe('paused')
    expect(body.message).toMatch(/[\u0600-\u06FF]/)
  })

  it('has no body for HEAD', async () => {
    const paused = pausedAnswer(ask(`${DASHBOARD}/overview`, { method: 'HEAD' }), 'moving')!
    expect([paused.status, await paused.text()]).toEqual([503, ''])
  })
})

describe('the Worker’s reading of the phase', () => {
  it('reads its own env, and tells of an unreadable word once', () => {
    const tell = vi.fn()
    expect(workerPhase({}, tell)).toBe('supabase')
    expect(workerPhase({ DATABASE_PHASE: 'own' }, tell)).toBe('own')
    expect(workerPhase({ DATABASE_PHASE: 'settling' }, tell)).toBe('settling')
    expect(workerPhase({ DATABASE_PHASE: 'onw' }, tell)).toBe('moving')
    expect(workerPhase({ DATABASE_PHASE: 'onw' }, tell)).toBe('moving')
    expect(tell).toHaveBeenCalledOnce()
  })
})

describe('the queue while paused', () => {
  it('lets every message go: the minute after the pause makes each again from the database', () => {
    const messages = [{ ack: vi.fn(), retry: vi.fn() }, { ack: vi.fn(), retry: vi.fn() }]
    letGoWhilePaused(messages)
    for (const message of messages) {
      expect(message.ack).toHaveBeenCalledOnce()
      expect(message.retry).not.toHaveBeenCalled()
    }
  })
})
