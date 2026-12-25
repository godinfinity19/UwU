import type { ServerResponse } from 'node:http'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { ORIGIN_HEADER, ORIGIN_MARK } from '../src/lib/origin/headers'
import { SESSION_COOKIE_NAME } from '../src/lib/supabase/session-cookie'

import { stopAll } from './stand-in'
import { ask, serve, until } from './stand-in-front'

/** What one session may have drawn at once, and how many more of its pages may wait (`crowd.ts`). */
const AT_ONCE = 3
const IN_LINE = 40
/** Longer than any test: a place comes back because it was given back, never because its time was over. */
const FOR_GOOD = { keepMs: 600_000 }

const mine = { headers: { cookie: `${SESSION_COOKIE_NAME}=base64-mine` } }
const yours = { headers: { cookie: `${SESSION_COOKIE_NAME}=base64-yours` } }

/** An app that answers a page only once it is told to, and everything else at once. */
async function serveSlowly(times?: Parameters<typeof serve>[1]) {
  const drawn: { url: string; res: ServerResponse }[] = []
  const front = await serve((req, res) => {
    const url = req.url ?? ''
    if (req.method === 'GET' && !url.startsWith('/api/')) drawn.push({ url, res })
    else res.end(`${req.method} ${url}`)
  }, times)
  const give = (page: { url: string; res: ServerResponse } | undefined): unknown =>
    page?.res.end(page.url)
  return { ...front, drawn, give }
}

/** One person's pages, asked for together. */
const tabs = (url: string, many: number, init: RequestInit = mine): Promise<Response>[] =>
  Array.from({ length: many }, (_, i) => {
    const asked = ask(url, `/tab-${i}`, init)
    // one that a test leaves unanswered is cut with its front, and that is no failure of the test
    asked.catch(() => undefined)
    return asked
  })
const markOf = (response: Response): string | null => response.headers.get(ORIGIN_HEADER)
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

afterEach(async () => {
  vi.restoreAllMocks()
  await stopAll()
})

describe('a crowd at the front', () => {
  it('has a few pages of one person drawn at a time, and the rest served whole as those are done', async () => {
    const { url, drawn, give } = await serveSlowly()
    const asked = tabs(url, AT_ONCE + 2)
    await until(() => drawn.length === AT_ONCE)
    await pause(30)
    expect(drawn).toHaveLength(AT_ONCE)
    for (let next = 0; next < asked.length; next++) {
      await until(() => drawn.length > next)
      give(drawn[next])
    }
    const pages = await Promise.all((await Promise.all(asked)).map((answer) => answer.text()))
    expect(pages).toEqual(asked.map((_, i) => `/tab-${i}`))
  })

  it('lets everyone else past the one who asks for forty', async () => {
    const { url, drawn, give } = await serveSlowly()
    const asked = tabs(url, IN_LINE)
    await until(() => drawn.length === AT_ONCE)
    const other = ask(url, '/yours', yours)
    await until(() => drawn.length === AT_ONCE + 1)
    give(drawn[AT_ONCE])
    expect(await (await other).text()).toBe('/yours')
    drawn.forEach(give)
    expect(asked).toHaveLength(IN_LINE)
  })

  it('never holds up what is no page: a write, a clip, the Worker’s own calls', async () => {
    const { url, drawn } = await serveSlowly()
    tabs(url, AT_ONCE + IN_LINE + 1)
    await until(() => drawn.length === AT_ONCE)
    for (const [method, target] of [
      ['POST', '/workflows/long-to-shorts'],
      ['GET', '/api/clips/a/clip-1.mp4'],
      ['POST', '/api/internal/publishing'],
    ] as const) {
      const answer = await ask(url, target, {
        ...mine,
        method,
        ...(method === 'POST' && { body: 'x' }),
      })
      expect([answer.status, await answer.text()]).toEqual([200, `${method} ${target}`])
    }
  })

  it('turns away whoever finds no room to wait, says so to the Worker, and asks the app nothing', async () => {
    const { url, seen, told, drawn, give } = await serveSlowly()
    const asked = tabs(url, AT_ONCE + IN_LINE + 1)
    const turnedAway = await Promise.race(asked)
    expect([turnedAway.status, markOf(turnedAway)]).toEqual([503, `${ORIGIN_MARK.refused}:busy`])
    for (let next = 0; next < AT_ONCE + IN_LINE; next++) {
      await until(() => drawn.length > next)
      give(drawn[next])
    }
    const statuses = (await Promise.all(asked)).map(({ status }) => status)
    expect(statuses.filter((status) => status === 200)).toHaveLength(AT_ONCE + IN_LINE)
    expect(seen).toHaveLength(AT_ONCE + IN_LINE)
    expect(told).toEqual(['a page was turned away: too many were asked for at once'])
  })

  it('turns away whoever has waited too long', async () => {
    const { url, drawn } = await serveSlowly({ waitMs: 40 })
    const asked = tabs(url, AT_ONCE + 1)
    await until(() => drawn.length === AT_ONCE)
    expect((await Promise.race(asked)).status).toBe(503)
  })

  it('gives a place on when a page takes too long, and cuts nothing of it', async () => {
    const { url, drawn, give } = await serveSlowly({ keepMs: 40 })
    const asked = tabs(url, AT_ONCE + 1)
    await until(() => drawn.length === AT_ONCE + 1)
    drawn.forEach(give)
    expect((await Promise.all(asked)).map(({ status }) => status)).toEqual([200, 200, 200, 200])
  })

  it('draws nothing for whoever left the line, and lets the next one in', async () => {
    const { url, seen, told, drawn, give } = await serveSlowly()
    tabs(url, AT_ONCE)
    await until(() => drawn.length === AT_ONCE)
    const leaving = new AbortController()
    const left = ask(url, '/left', { ...mine, signal: leaving.signal }).catch(() => 'left')
    await pause(30)
    leaving.abort()
    expect(await left).toBe('left')
    const next = ask(url, '/next', mine)
    await pause(30)
    give(drawn[0])
    await until(() => drawn.length === AT_ONCE + 1)
    give(drawn[AT_ONCE])
    expect(await (await next).text()).toBe('/next')
    expect(seen.map((req) => req.url)).not.toContain('/left')
    expect(told).toEqual([])
  })

  it('has a place again once somebody leaves in the middle of their page', async () => {
    const { url, drawn } = await serveSlowly(FOR_GOOD)
    const leaving = new AbortController()
    tabs(url, AT_ONCE, { ...mine, signal: leaving.signal })
    await until(() => drawn.length === AT_ONCE)
    tabs(url, 1)
    leaving.abort()
    await until(() => drawn.length === AT_ONCE + 1)
  })

  it('keeps no place for whoever left while their passage was still being read', async () => {
    const { url, drawn } = await serveSlowly(FOR_GOOD)
    const verify = crypto.subtle.verify.bind(crypto.subtle)
    let read = 0
    vi.spyOn(crypto.subtle, 'verify').mockImplementation(async (...asked) => {
      await pause(60)
      return verify(...asked).finally(() => (read += 1))
    })
    const leaving = new AbortController()
    tabs(url, AT_ONCE, { ...mine, signal: leaving.signal })
    await pause(30)
    leaving.abort()
    await until(() => read === AT_ONCE)
    tabs(url, AT_ONCE)
    await until(() => drawn.length === AT_ONCE)
  })
})
