import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TROUBLE_QUIET_MS } from '../observability/quiet'

import { HEAD_WAIT_MS } from './forward'
import { OWN_CALL_MAX_MS, PROBE_WAIT_MS } from './gate'
import { ORIGIN_HEADER, ORIGIN_MARK, PASSAGE_HEADER } from './headers'
import { noteKey } from './note'
import { readPassage } from './passage'

const VAULT_KEY = Buffer.from(Uint8Array.from({ length: 32 }, (_, i) => i)).toString('base64')
const OVH = {
  API_HOME: 'ovh',
  API_ORIGIN_URL: 'https://origin.example.com',
  TOKEN_ENCRYPTION_KEY: VAULT_KEY,
}

const from = (host: string, path: string, init: RequestInit = {}): Request =>
  new Request(`https://${host}${path}`, {
    ...init,
    headers: { host, ...(init.headers as Record<string, string>) },
  })

const dashboard = (path: string, init?: RequestInit): Request =>
  from('dashboard.example.com', path, init)

/** A fresh isolate: what the gate has already told lives as long as one does. */
async function openGate(env: object) {
  vi.resetModules()
  const { answerFromOrigin, callOrigin } = await import('./gate')
  const told: string[] = []
  const gate = { env, tell: (line: string) => void told.push(line) }
  return {
    told,
    visit: (request: Request) => answerFromOrigin(request, gate),
    call: (request: Request) => callOrigin(request, gate),
  }
}

const network = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()
const fromApp = (body: string): Response =>
  new Response(body, { headers: { [ORIGIN_HEADER]: ORIGIN_MARK.app } })

beforeEach(() => {
  network.mockReset().mockImplementation(async () => fromApp('from our server'))
  vi.stubGlobal('fetch', network)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('the one switch', () => {
  it('leaves every request to the Worker while it is unset or says so', async () => {
    for (const env of [{}, { ...OVH, API_HOME: 'worker' }, { ...OVH, API_HOME: '' }]) {
      const { visit, call, told } = await openGate(env)
      expect(await visit(dashboard('/overview'))).toBeNull()
      expect(await call(dashboard('/api/internal/health', { method: 'POST' }))).toBeNull()
      expect(told).toEqual([])
    }
    expect(network).not.toHaveBeenCalled()
  })

  it('leaves them there, and tells of it, when it or what it needs cannot be read', async () => {
    const cases: [object, string][] = [
      [{ ...OVH, API_HOME: 'ohv' }, 'API_HOME'],
      [{ ...OVH, API_ORIGIN_URL: 'ftp://x' }, 'API_ORIGIN_URL'],
      [{ ...OVH, TOKEN_ENCRYPTION_KEY: 'short' }, 'TOKEN_ENCRYPTION_KEY'],
    ]
    for (const [env, name] of cases) {
      const { visit, told } = await openGate(env)
      expect(await visit(dashboard('/overview'))).toBeNull()
      expect(told).toEqual([expect.stringContaining(name)])
      expect(told[0]).not.toContain('short')
    }
    expect(network).not.toHaveBeenCalled()
  })

  it('sends on what belongs to the API, and leaves the public site to the Worker', async () => {
    const { visit, told } = await openGate(OVH)
    expect(await (await visit(dashboard('/overview?tab=runs')))?.text()).toBe('from our server')
    expect(network).toHaveBeenCalledWith(
      'https://origin.example.com/overview?tab=runs',
      expect.objectContaining({ method: 'GET' }),
    )
    expect(await (await visit(from('example.com', '/auth/callback?code=1')))?.text()).toBe(
      'from our server',
    )
    network.mockClear()
    for (const request of [
      from('example.com', '/pricing'),
      from('example.com', '/api/health'),
      dashboard('/api/monitoring'),
      dashboard('/%zz'),
    ]) {
      expect(await visit(request)).toBeNull()
    }
    expect(network).not.toHaveBeenCalled()
    expect(told).toEqual([])
  })

  it('keeps the internal routes shut from outside, and carries the Worker’s own calls to them', async () => {
    const { visit, call } = await openGate(OVH)
    const request = dashboard('/api/internal/health', { method: 'POST', body: '{}' })
    expect(await visit(request.clone())).toBeNull()
    expect(await (await call(request))?.text()).toBe('from our server')
    expect(network).toHaveBeenCalledWith(
      'https://origin.example.com/api/internal/health',
      expect.objectContaining({ method: 'POST' }),
    )
  })
})

describe('the Worker’s own calls', () => {
  const plan = (): Request =>
    dashboard('/api/internal/health', { method: 'POST', body: '{"op":"plan"}' })

  /** The platform's own clock of a signal, on the test's. */
  function fakeClock(): void {
    vi.useFakeTimers()
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const limit = new AbortController()
      setTimeout(() => limit.abort(new DOMException('it took too long', 'TimeoutError')), ms)
      return limit.signal
    })
  }

  /** Our server when nothing ever comes of a request, which only its signal ends. Settles once it was asked. */
  function neverAnswers(): Promise<void> {
    return new Promise((asked) => {
      network.mockImplementation((_url, { signal }) => {
        asked()
        return new Promise((_, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason as Error))
        })
      })
    })
  }

  it('are given up on before the platform would cut them off, and told of', async () => {
    fakeClock()
    const asked = neverAnswers()
    const { call, told } = await openGate(OVH)
    const settled = vi.fn()
    const answer = call(plan())
    void answer.then(settled)
    await asked
    await vi.advanceTimersByTimeAsync(OWN_CALL_MAX_MS - 1)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect((await answer)?.status).toBe(503)
    expect(told).toEqual(['our server could not be reached: it took too long'])
    // a cron and a queue's delivery are ended after a quarter of an hour, without a word
    expect(OWN_CALL_MAX_MS).toBeLessThan(15 * 60_000)
  })

  it('are given up on while their answer is still coming, too', async () => {
    fakeClock()
    network.mockImplementation(async (_url, { signal }) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"due":['))
          signal?.addEventListener('abort', () => controller.error(signal.reason))
        },
      })
      return new Response(body, { headers: { [ORIGIN_HEADER]: ORIGIN_MARK.app } })
    })
    const { call } = await openGate(OVH)
    const reading = (await call(plan()))?.json()
    const told = expect(reading).rejects.toThrow('it took too long')
    await vi.advanceTimersByTimeAsync(OWN_CALL_MAX_MS)
    await told
  })

  it('leave a visitor’s upload as long as their line takes', async () => {
    fakeClock()
    const asked = neverAnswers()
    const { visit, told } = await openGate(OVH)
    const settled = vi.fn()
    void visit(dashboard('/api/clips/run/source', { method: 'POST', body: 'a film' })).then(settled)
    await asked
    await vi.advanceTimersByTimeAsync(2 * OWN_CALL_MAX_MS)
    expect(settled).not.toHaveBeenCalled()
    expect(told).toEqual([])
  })

  it('leave a visitor’s page, which brings nothing, only so long as our server may be silent', async () => {
    fakeClock()
    const asked = neverAnswers()
    const { visit } = await openGate(OVH)
    const answer = visit(dashboard('/overview'))
    await asked
    await vi.advanceTimersByTimeAsync(HEAD_WAIT_MS)
    expect((await answer)?.status).toBe(503)
  })
})

describe('our server out of reach', () => {
  it('is a calm answer to the asker, told once in ten minutes with how many more there were', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    network.mockImplementation(async () => new Response('<html>cloudflare</html>', { status: 530 }))
    const { visit, call, told } = await openGate(OVH)
    const page = await visit(dashboard('/overview', { headers: { accept: 'text/html' } }))
    expect(page?.status).toBe(503)
    expect(await page?.text()).toContain('Back in a few minutes')
    expect(
      (await call(dashboard('/api/internal/health', { method: 'POST', body: '{}' })))?.status,
    ).toBe(503)
    expect(told).toEqual(['our server did not answer: a 530 that is not its own'])
    vi.setSystemTime(Date.now() + TROUBLE_QUIET_MS)
    await visit(dashboard('/overview'))
    expect(told).toHaveLength(2)
    expect(told[1]).toBe(
      'our server did not answer: a 530 that is not its own (1 more since it was last told)',
    )
  })
})

describe('one signed health request, while the API is still on the Worker', () => {
  const PROBE = '/api/health?home=ovh'
  /** What our server says of itself, and whether a body comes to it whole. */
  const QUESTIONS: RequestInit[] = [{ method: 'GET' }, { method: 'POST', body: 'a film' }]
  const onWorker = { ...OVH, API_HOME: 'worker' }
  const answeredBy = (answer: Response | Error) =>
    network.mockImplementation(async () => {
      if (answer instanceof Error) throw answer
      return answer
    })

  it('is sent to our server as every request is after the switch, on either host', async () => {
    for (const host of ['dashboard.example.com', 'example.com']) {
      for (const env of [onWorker, { ...OVH, API_HOME: '' }, OVH]) {
        const { visit } = await openGate(env)
        for (const question of QUESTIONS) {
          network.mockClear()
          expect(await (await visit(from(host, PROBE, question)))?.text()).toBe('from our server')
          const [url, init] = network.mock.calls[0] as [string, RequestInit]
          expect([init.method, url]).toEqual([
            question.method,
            `https://origin.example.com${PROBE}`,
          ])
          expect(new Headers(init.headers).get(PASSAGE_HEADER)).toMatch(/^v1\./)
        }
      }
    }
  })

  it('leaves every other request where API_HOME says', async () => {
    const { visit } = await openGate(onWorker)
    for (const request of [
      from('example.com', '/api/health'),
      from('example.com', '/api/health?home=worker'),
      from('example.com', '/api/healthz?home=ovh'),
      dashboard('/overview?home=ovh'),
      dashboard(PROBE, { method: 'PUT', body: '{}' }),
      dashboard('/api/health', { method: 'POST', body: '{}' }),
    ])
      expect(await visit(request)).toBeNull()
    expect(network).not.toHaveBeenCalled()
  })

  it('is the Worker’s ordinary answer without a usable address or a key to sign with', async () => {
    for (const env of [
      { ...onWorker, API_ORIGIN_URL: '' },
      { ...onWorker, API_ORIGIN_URL: 'http://origin.example.com' },
      { ...onWorker, TOKEN_ENCRYPTION_KEY: 'short' },
    ]) {
      const { visit } = await openGate(env)
      expect(await visit(from('example.com', PROBE))).toBeNull()
    }
    expect(network).not.toHaveBeenCalled()
  })

  it('says in one word why our server gave no answer, and never the calm page', async () => {
    const refusal = (why: string): Response =>
      new Response('Forbidden', {
        status: 403,
        headers: { [ORIGIN_HEADER]: `${ORIGIN_MARK.refused}:${why}` },
      })
    const cases: [Response | Error, number, string][] = [
      [refusal('missing'), 503, 'missing'],
      [refusal('stale'), 503, 'stale'],
      [refusal('altered'), 503, 'altered'],
      [refusal('<b>10.0.0.1</b>'), 503, 'away'],
      [new TypeError('connect ECONNREFUSED 10.0.0.1'), 503, 'away'],
      [new Response('<html>cloudflare</html>', { status: 530 }), 503, 'away'],
      [new Response('', { headers: { [ORIGIN_HEADER]: ORIGIN_MARK.envelope } }), 502, 'away'],
    ]
    for (const [answer, status, why] of cases) {
      answeredBy(answer)
      const { visit } = await openGate(onWorker)
      const given = await visit(dashboard(PROBE, { headers: { accept: 'text/html' } }))
      expect(given?.status).toBe(status)
      expect(given?.headers.get('cache-control')).toBe('no-store')
      expect(await given?.json()).toEqual({ status: 'unavailable', why })
    }
  })

  it.each(QUESTIONS)('gives up on a $method before the script stops waiting', async (question) => {
    vi.useFakeTimers()
    network.mockImplementation(
      (_url, init) =>
        new Promise((_, reject) =>
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error)),
        ),
    )
    const { visit } = await openGate(onWorker)
    const given = visit(dashboard(PROBE, question))
    // the key is derived off the clock, so the wait starts only once the question is out
    await vi.waitFor(() => expect(network).toHaveBeenCalled())
    await vi.advanceTimersByTimeAsync(PROBE_WAIT_MS)
    expect((await given)?.status).toBe(503)
    expect(PROBE_WAIT_MS).toBeLessThan(10_000)
  })

  it('says “altered” when our server holds another vault key than the Worker', async () => {
    // our server's door as `origin/front.ts` judges a request, with a key of its own
    const behindTheDoor = (vaultKey: Uint8Array) =>
      network.mockImplementation(async (url, init) => {
        const reading = await readPassage(
          await noteKey(vaultKey, 'forward'),
          new Headers(init.headers).get(PASSAGE_HEADER),
          { method: init.method ?? '', target: url.slice(OVH.API_ORIGIN_URL.length), now: Date.now() },
        )
        if (reading.ok) return fromApp('from our server')
        const headers = { [ORIGIN_HEADER]: `${ORIGIN_MARK.refused}:${reading.why}` }
        return new Response('Forbidden', { status: 403, headers })
      })
    const { visit } = await openGate(onWorker)
    behindTheDoor(new Uint8Array(Buffer.from(VAULT_KEY, 'base64')))
    expect(await (await visit(dashboard(PROBE)))?.text()).toBe('from our server')
    behindTheDoor(new Uint8Array(32).fill(9))
    expect(await (await visit(dashboard(PROBE)))?.json()).toEqual({
      status: 'unavailable',
      why: 'altered',
    })
  })
})
