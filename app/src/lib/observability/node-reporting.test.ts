import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'

import { captureException, close, flush, getClient } from '@sentry/nextjs'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { startNodeReporting } from './node-reporting'

const DSN = 'https://0123456789abcdef0123456789abcdef@errors.example.com/7'
const SETTINGS = { dsn: DSN, environment: 'production', release: 'a360b22f' }
const TOKEN = 'a-platform-token-that-must-never-leave'

/** What a client was asked to send: the kinds of its items, and all of it as text. */
const sent: { kinds: string[]; events: Record<string, unknown>[]; text: string }[] = []

const servers: http.Server[] = []

/** A visitor's own fetch, which the app's tracker knows nothing of. */
const visit = globalThis.fetch

async function listen(handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler)
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** A platform the app asks, which says what headers came with a request. */
let platform = ''
const asked: http.IncomingHttpHeaders[] = []

/** The app: writes a line, asks the platform, and breaks, as `/break?who=a` says. */
let app = ''

beforeAll(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  startNodeReporting(SETTINGS)
  const transport = getClient()?.getTransport()
  if (!transport) throw new Error('no client was started')
  vi.spyOn(transport, 'send').mockImplementation(async (envelope) => {
    const items = envelope[1] as [{ type: string }, Record<string, unknown>][]
    const events = items.filter(([{ type }]) => type === 'event').map(([, event]) => event)
    sent.push({ kinds: items.map(([{ type }]) => type), events, text: JSON.stringify(envelope) })
    return {}
  })
  platform = await listen((req, res) => {
    asked.push(req.headers)
    res.end('ok')
  })
  app = await listen((req, res) => {
    void (async () => {
      const who = new URL(req.url ?? '/', 'http://app').searchParams.get('who') ?? ''
      console.warn(`${who} began`, { email: 'owner@example.com' })
      await delay(20)
      await (await fetch(`${platform}/v1/${who}?access_token=${TOKEN}`)).text()
      await delay(20)
      if (req.url?.startsWith('/break')) captureException(new Error(`${who} broke`))
      res.end('answered')
    })()
  })
})

afterEach(() => {
  sent.length = 0
  asked.length = 0
})

afterAll(async () => {
  await close()
  for (const server of servers) server.close()
})

const ask = (path: string): Promise<string> =>
  visit(`${app}${path}`, {
    method: 'POST',
    headers: {
      cookie: 'session=secret-cookie',
      'user-agent': 'a visitor',
      'x-forwarded-for': '203.0.113.9',
    },
    body: 'password=hunter2',
  }).then((answer) => answer.text())

const eventOf = (who: string) => {
  const event = sent
    .flatMap(({ events }) => events)
    .find((each) => JSON.stringify(each).includes(`${who} broke`))
  if (!event) throw new Error(`nothing was told about ${who}`)
  return event as {
    breadcrumbs: { category: string; message?: string; data?: Record<string, unknown> }[]
    exception: { values: { stacktrace?: { frames: { filename: string }[] } }[] }
  } & Record<string, unknown>
}

describe('the tracker on our own server', () => {
  it('sends nothing while nothing breaks, and puts nothing on a request the app sends', async () => {
    await Promise.all([ask('/fine?who=a'), ask('/fine?who=b')])
    await flush(500)
    expect(sent).toEqual([])
    expect(asked).toHaveLength(2)
    for (const headers of asked) {
      expect(Object.keys(headers).filter((name) => /trace|baggage/.test(name))).toEqual([])
    }
  })

  it('sends a failure with its release and its environment, and nothing of the visitor or of the machine', async () => {
    await ask('/break?who=a')
    await flush(500)
    expect(sent.flatMap(({ kinds }) => kinds)).toEqual(['event'])
    const event = eventOf('a')
    expect(event).toMatchObject({ release: 'a360b22f', environment: 'production' })
    for (const kept of ['user', 'server_name', 'modules', 'extra'])
      expect(event, kept).not.toHaveProperty(kept)
    expect(Object.keys(event.contexts as object).sort()).toEqual(['runtime', 'trace'])
    const all = sent.map(({ text }) => text).join('\n')
    for (const secret of [
      TOKEN,
      'secret-cookie',
      'a visitor',
      '203.0.113.9',
      '127.0.0.1:1',
      'hunter2',
      'owner@example.com',
    ])
      expect(all, secret).not.toContain(secret)
  })

  it('tells with a failure what its own request did before it, and nothing of another’s', async () => {
    // two who broke nothing yet: the SDK leaves out a failure that repeats the one before it
    await Promise.all([ask('/break?who=c'), ask('/break?who=d')])
    await flush(500)
    for (const [who, other] of [
      ['c', 'd'],
      ['d', 'c'],
    ] as const) {
      const { breadcrumbs } = eventOf(who)
      expect(breadcrumbs.map(({ category }) => category)).toEqual(['console', 'fetch'])
      expect(breadcrumbs[0]?.message).toContain(`${who} began`)
      expect(breadcrumbs[1]?.data).toEqual({
        method: 'GET',
        url: `${platform}/v1/${who}`,
        status_code: 200,
      })
      expect(JSON.stringify(breadcrumbs)).not.toContain(`/v1/${other}`)
      expect(JSON.stringify(breadcrumbs)).not.toContain(`${other} began`)
    }
  })
})
