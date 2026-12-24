import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CONTABO_API, CONTABO_TOKEN_URL, contaboHosting } from './adapter'

/** Ubuntu 22.04, the image Contabo's reference names as its default: a server is ordered and reinstalled on the same one. */
const UBUNTU_22_04 = 'afecbb85-e2fc-46f0-9684-b46b1faf00bb'

/**
 * Tested at its boundary: a fake `fetch` plays Contabo's identity server and
 * its API. What is asserted is what the hosting port promises — results, never
 * throws; the four credentials only ever in the token request's body, the token
 * only ever in a header, and nothing sent anywhere but Contabo's two hosts;
 * nothing ordered that is not on the adapter's lists.
 */

const credentials = { clientId: 'client-1', clientSecret: 'client-secret', apiUser: 'owner@example.com', apiPassword: 'api-password' }
const provider = contaboHosting(credentials)

type Call = { url: URL; init: RequestInit | undefined }
let calls: Call[]

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const instance = (id: number, status: string, ip?: string) => ({ instanceId: id, status, ...(ip ? { ipConfig: { v4: { ip } } } : {}) })

/** A Contabo that issues a token and answers the API with `api`. */
function contabo(api: (url: URL, init: RequestInit | undefined) => Response, token: () => Response = () => json({ access_token: 'tok-abc', expires_in: 300 })) {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    calls.push({ url, init })
    return Promise.resolve(url.href === CONTABO_TOKEN_URL ? token() : api(url, init))
  })
}

const apiCalls = () => calls.filter((c) => c.url.origin === CONTABO_API)
const header = (call: Call | undefined, name: string) => new Headers(call?.init?.headers).get(name)
const sentBody = (call: Call | undefined) => JSON.parse(String(call?.init?.body ?? 'null'))

beforeEach(() => {
  calls = []
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('signing in', () => {
  it('sends the four credentials as a password grant in the token request’s body, and nowhere else', async () => {
    contabo(() => json({ data: [], _pagination: { totalElements: 3 } }))
    expect(await provider.probe()).toEqual({ ok: true, value: { servers: 3 } })

    const tokenCall = calls[0]
    expect(tokenCall?.url.href).toBe(CONTABO_TOKEN_URL)
    expect(header(tokenCall, 'content-type')).toBe('application/x-www-form-urlencoded')
    expect(Object.fromEntries(new URLSearchParams(String(tokenCall?.init?.body)))).toEqual({
      grant_type: 'password',
      client_id: 'client-1',
      client_secret: 'client-secret',
      username: 'owner@example.com',
      password: 'api-password',
    })

    const apiCall = apiCalls()[0]
    expect(header(apiCall, 'authorization')).toBe('Bearer tok-abc')
    expect(header(apiCall, 'x-request-id')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    for (const call of calls) {
      expect(['https://auth.contabo.com', CONTABO_API]).toContain(call.url.origin)
      expect(call.url.href).not.toMatch(/client-secret|api-password|tok-abc/)
    }
  })

  it('reads a wrong user or password (400) and a wrong client (401) as refused credentials, and calls nothing else', async () => {
    contabo(() => json({}), () => json({ error: 'invalid_grant', error_description: 'Invalid user credentials' }, 400))
    expect(await provider.probe()).toEqual({ ok: false, error: { kind: 'unauthorized' } })
    contabo(() => json({}), () => json({ error: 'invalid_client' }, 401))
    expect(await provider.probe()).toEqual({ ok: false, error: { kind: 'unauthorized' } })
    expect(apiCalls()).toEqual([])
  })

  it('takes a fresh request id for every API call', async () => {
    contabo(() => json({ data: [instance(7, 'running')] }))
    await provider.getServer('7')
    await provider.getServer('7')
    const ids = apiCalls().map((call) => header(call, 'x-request-id'))
    expect(new Set(ids).size).toBe(2)
  })
})

describe('ordering a server', () => {
  it('orders month by month, as the ordinary user, with the cloud-init it was given', async () => {
    contabo(() => json({ data: [instance(9001, 'provisioning')] }, 201))
    const result = await provider.createServer({ productId: 'V153', region: 'EU', name: '  acme-bakery  ', cloudInit: '#cloud-config\n' })
    expect(result).toEqual({ ok: true, value: { providerId: '9001', status: 'provisioning', ipv4: null, endsOn: null } })

    const order = apiCalls()[0]
    expect(order?.url.pathname).toBe('/v1/compute/instances')
    expect(order?.init?.method).toBe('POST')
    expect(sentBody(order)).toEqual({ productId: 'V153', region: 'EU', period: 1, displayName: 'acme-bakery', imageId: UBUNTU_22_04, defaultUser: 'admin', userData: '#cloud-config\n' })
  })

  it('sends no user data when there is none, and cuts a long name at Contabo’s limit', async () => {
    contabo(() => json({ data: [instance(1, 'installing')] }, 201))
    await provider.createServer({ productId: 'V154', region: 'US-east', name: 'x'.repeat(300) })
    const body = sentBody(apiCalls()[0])
    expect(body).not.toHaveProperty('userData')
    expect(body.displayName).toHaveLength(255)
  })

  it('refuses a product, a region or a name it does not know — before anything is sent', async () => {
    contabo(() => json({ data: [instance(1, 'running')] }))
    for (const server of [
      { productId: 'V999', region: 'EU', name: 'a' },
      { productId: 'V153', region: 'MARS', name: 'a' },
      { productId: 'V153', region: 'EU', name: '   ' },
    ]) {
      const result = await provider.createServer(server)
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.kind).toBe('rejected')
    }
    expect(calls).toEqual([])
  })
})

describe('reading and ending a server', () => {
  it('says what state a server is in, in the product’s words, with its address once it has one', async () => {
    const statuses: Record<string, string> = { '1': 'running', '2': 'pending_payment', '3': 'product_not_available', '4': 'manual_provisioning', '5': 'something_new', '6': 'constructor' }
    contabo((url) => {
      const id = url.pathname.split('/').pop() ?? ''
      return json({ data: [instance(Number(id), statuses[id] ?? 'unknown', id === '1' ? '203.0.113.7' : undefined)] })
    })
    const read = async (id: string) => {
      const result = await provider.getServer(id)
      return result.ok ? [result.value.status, result.value.ipv4] : result.error.kind
    }
    expect(await read('1')).toEqual(['running', '203.0.113.7'])
    expect(await read('2')).toEqual(['needsAction', null])
    expect(await read('3')).toEqual(['failed', null])
    expect(await read('4')).toEqual(['provisioning', null])
    expect(await read('5')).toEqual(['unknown', null])
    expect(await read('6')).toEqual(['unknown', null])
  })

  it('never puts an id that is not a number into a path', async () => {
    contabo(() => json({ data: [instance(1, 'running')] }))
    for (const id of ['1/../../secrets', '', 'abc', '12 34', '1?x=1']) {
      expect((await provider.getServer(id)).ok).toBe(false)
      expect((await provider.cancelServer(id)).ok).toBe(false)
    }
    expect(calls).toEqual([])
  })

  it('ends a contract at Contabo’s earliest date and says when', async () => {
    contabo(() => json({ data: [{ tenantId: 'DE', instanceId: 42, cancelDate: '2026-11-24' }] }, 201))
    expect(await provider.cancelServer('42')).toEqual({ ok: true, value: { endsOn: '2026-11-24' } })
    const call = apiCalls()[0]
    expect(call?.url.pathname).toBe('/v1/compute/instances/42/cancel')
    expect(call?.init?.method).toBe('POST')

    contabo(() => json({ data: [{ tenantId: 'DE', instanceId: 42, cancelDate: '2026-11-24T00:00:00.000+0000' }] }, 201))
    expect(await provider.cancelServer('42')).toEqual({ ok: true, value: { endsOn: '2026-11-24' } })
  })

  // Contabo's schema writes the day `yyyy-mm-dd`, and its examples with a time after it; a server nothing ends has ''
  it('says the day Contabo ends a cancelled server on, and no day while nothing ends it', async () => {
    const dates: Record<string, unknown> = { '1': '2027-01-31', '2': '2024-02-29T00:00:00.000+0000', '3': '', '4': null }
    contabo((url) => {
      const id = url.pathname.split('/').pop() ?? ''
      return json({ data: [{ ...instance(Number(id), 'running'), cancelDate: dates[id] }] })
    })
    const endsOn = async (id: string) => {
      const result = await provider.getServer(id)
      return result.ok ? result.value.endsOn : result.error.kind
    }
    expect(await endsOn('1')).toBe('2027-01-31')
    expect(await endsOn('2')).toBe('2024-02-29')
    expect(await endsOn('3')).toBeNull()
    expect(await endsOn('4')).toBeNull()
    expect(await endsOn('5')).toBeNull()
  })

  it('reads a cancel date that names no day as an answer it does not read', async () => {
    const longerThanAnyDate = `2027-01-31T${'0'.repeat(30)}`
    for (const cancelDate of ['soon', '31.01.2027', '2027-02-29', '2027-04-31', '2027-13-01', '2027-01-00', '2027-1-31', ' 2027-01-31', '2027-01-31 00:00', '2027-01-3\u0661', longerThanAnyDate, 20270131]) {
      contabo(() => json({ data: [{ ...instance(7, 'running'), cancelDate }] }))
      const result = await provider.getServer('7')
      expect({ cancelDate, read: result.ok ? result.value.endsOn : result.error.kind }).toEqual({ cancelDate, read: 'malformed' })
    }
  })
})

describe('installing a server anew', () => {
  const REQUEST = '3f2b8c1e-5d4a-4b6f-9e7c-0a1b2c3d4e5f'
  const reinstall = { requestId: REQUEST, cloudInit: '#cloud-config\n' }
  const taken = (id: number) => json({ data: [{ tenantId: 'INT', customerId: '1', instanceId: id, createdDate: '2026-12-22T00:00:00Z' }] })

  it('installs the system it orders servers on, as the ordinary user, under the name the reinstall was given', async () => {
    contabo(() => taken(42))
    expect(await provider.reinstallServer('42', reinstall)).toEqual({ ok: true, value: null })
    const [call] = apiCalls()
    expect(call?.url.pathname).toBe('/v1/compute/instances/42')
    expect(call?.init?.method).toBe('PUT')
    expect(header(call, 'x-request-id')).toBe(REQUEST)
    expect(sentBody(call)).toEqual({ imageId: UBUNTU_22_04, defaultUser: 'admin', userData: '#cloud-config\n' })
    expect(apiCalls()).toHaveLength(1)
  })

  it('sends no user data when there is none', async () => {
    contabo(() => taken(42))
    await provider.reinstallServer('42', { requestId: REQUEST })
    expect(sentBody(apiCalls()[0])).not.toHaveProperty('userData')
  })

  it('refuses an id or a name it cannot send, before anything is sent', async () => {
    contabo(() => taken(42))
    for (const id of ['42/cancel', '', 'abc']) expect((await provider.reinstallServer(id, reinstall)).ok).toBe(false)
    // a name Contabo could not be asked about later: not a version 4 UUID as it writes one
    for (const requestId of ['', 'reinstall-1', REQUEST.toUpperCase(), '3f2b8c1e-5d4a-1b6f-9e7c-0a1b2c3d4e5f']) {
      expect((await provider.reinstallServer('42', { ...reinstall, requestId })).ok).toBe(false)
      expect((await provider.tookReinstall('42', requestId)).ok).toBe(false)
    }
    expect((await provider.tookReinstall('42?x=1', REQUEST)).ok).toBe(false)
    expect(calls).toEqual([])
  })

  it('wipes once: whatever may have reached Contabo is unknown, never sent a second time, and a 4xx is refused', async () => {
    const kindAfter = async (answer: () => Response) => {
      calls = []
      contabo(answer)
      const result = await provider.reinstallServer('42', reinstall)
      expect(apiCalls()).toHaveLength(1)
      return result.ok ? 'taken' : result.error.kind
    }
    expect(
      await kindAfter(() => {
        throw new TypeError('fetch failed')
      }),
    ).toBe('unknown')
    expect(await kindAfter(() => json({ message: 'Internal error' }, 500))).toBe('unknown')
    expect(await kindAfter(() => json({ data: [] }))).toBe('unknown')
    // an answer that names another server is no answer about this one
    expect(await kindAfter(() => taken(43))).toBe('unknown')
    expect(await kindAfter(() => json({ message: 'Instance is not reinstallable' }, 409))).toBe('rejected')
  })

  const entry = (over: Record<string, unknown> = {}) => ({ id: 7, action: 'UPDATED', instanceId: 42, requestId: REQUEST, ...over })

  it('knows a reinstall was taken by its name in the server’s history', async () => {
    contabo(() => json({ data: [entry({ id: 6, requestId: 'another-request' }), entry()] }))
    expect(await provider.tookReinstall('42', REQUEST)).toEqual({ ok: true, value: true })
    const asked = apiCalls()[0]
    expect(asked?.init?.method).toBe('GET')
    expect(asked?.url.pathname).toBe('/v1/compute/instances/audits')
    expect(Object.fromEntries(asked?.url.searchParams ?? [])).toEqual({ instanceId: '42', requestId: REQUEST, page: '1', size: '10' })
  })

  it('takes no other entry for it, whatever Contabo’s filter let through', async () => {
    contabo(() => json({ data: [entry({ requestId: 'another-request' }), entry({ instanceId: 43 })] }))
    expect(await provider.tookReinstall('42', REQUEST)).toEqual({ ok: true, value: false })
    contabo(() => json({ data: [] }))
    expect(await provider.tookReinstall('42', REQUEST)).toEqual({ ok: true, value: false })
  })

  it('says it could not read the history, never that nothing is in it', async () => {
    contabo(() => json({ message: 'Service unavailable' }, 503))
    expect((await provider.tookReinstall('42', REQUEST)).ok).toBe(false)
    contabo(() => json({ data: [{ id: 'seven' }] }))
    const unread = await provider.tookReinstall('42', REQUEST)
    expect(unread.ok ? null : unread.error.kind).toBe('malformed')
  })
})

describe('a write whose answer was lost', () => {
  /** A Contabo whose connection drops on the first API request of `path`, after it may have acted, and answers after. */
  function droppingOnce(path: string, answer: () => Response) {
    let dropped = false
    contabo((url) => {
      if (url.pathname === path && !dropped) {
        dropped = true
        throw new TypeError('fetch failed')
      }
      return answer()
    })
  }

  it('orders once: a connection lost after the order left is unknown, never a second order', async () => {
    droppingOnce('/v1/compute/instances', () => json({ data: [instance(9002, 'provisioning')] }, 201))
    const result = await provider.createServer({ productId: 'V153', region: 'EU', name: 'uwu-1' })
    expect(result.ok ? null : result.error.kind).toBe('unknown')
    expect(apiCalls().filter((c) => c.init?.method === 'POST')).toHaveLength(1)
  })

  it('cancels once, for the same reason', async () => {
    droppingOnce('/v1/compute/instances/42/cancel', () => json({ data: [{ instanceId: 42, cancelDate: '2026-12-31' }] }))
    const result = await provider.cancelServer('42')
    expect(result.ok ? null : result.error.kind).toBe('unknown')
    expect(apiCalls()).toHaveLength(1)
  })

  it('reads a provider that failed after an order, or answered it unreadably, as unknown: it may have acted', async () => {
    contabo(() => json({ message: 'Internal error' }, 502))
    const failed = await provider.createServer({ productId: 'V153', region: 'EU', name: 'uwu-1' })
    expect(failed.ok ? null : failed.error.kind).toBe('unknown')
    contabo(() => json({ data: [{ instanceId: 'not-a-number', status: 'provisioning' }] }, 201))
    const unread = await provider.createServer({ productId: 'V153', region: 'EU', name: 'uwu-1' })
    expect(unread.ok ? null : unread.error.kind).toBe('unknown')
    contabo(() => json({ data: [] }, 201))
    const empty = await provider.createServer({ productId: 'V153', region: 'EU', name: 'uwu-1' })
    expect(empty.ok ? null : empty.error.kind).toBe('unknown')
    contabo(() => json({ message: 'Service unavailable' }, 503))
    const cancel = await provider.cancelServer('42')
    expect(cancel.ok ? null : cancel.error.kind).toBe('unknown')
    contabo(() => json({ data: [{ instanceId: 42, cancelDate: 'soon' }] }, 201))
    const undated = await provider.cancelServer('42')
    expect(undated.ok ? null : undated.error.kind).toBe('unknown')
  })

  it('still reads an order Contabo refused as refused: a 4xx orders nothing', async () => {
    contabo(() => json({ message: 'Product not available in region.' }, 400))
    expect(await provider.createServer({ productId: 'V153', region: 'EU', name: 'uwu-1' })).toEqual({
      ok: false,
      error: { kind: 'rejected', status: 400, detail: 'Product not available in region.' },
    })
  })

  it('reads a sign-in that never answered as unreachable, since no order was sent', async () => {
    contabo(
      () => json({ data: [instance(9002, 'provisioning')] }, 201),
      () => {
        throw new TypeError('fetch failed')
      },
    )
    const result = await provider.createServer({ productId: 'V153', region: 'EU', name: 'uwu-1' })
    expect(result.ok ? null : result.error.kind).toBe('unreachable')
    expect(apiCalls()).toHaveLength(0)
  }, 20_000)

  it('asks for a token again when its connection drops, since a token request orders nothing', async () => {
    let asked = 0
    contabo(
      () => json({ data: [instance(7, 'running')] }),
      () => {
        asked += 1
        if (asked === 1) throw new TypeError('fetch failed')
        return json({ access_token: 'tok-abc', expires_in: 300 })
      },
    )
    expect(await provider.getServer('7')).toEqual({ ok: true, value: { providerId: '7', status: 'running', ipv4: null, endsOn: null } })
    expect(asked).toBe(2)
  })

  it('still asks again when a read was lost, since a read changes nothing', async () => {
    droppingOnce('/v1/compute/instances/7', () => json({ data: [instance(7, 'running')] }))
    expect(await provider.getServer('7')).toEqual({ ok: true, value: { providerId: '7', status: 'running', ipv4: null, endsOn: null } })
    expect(apiCalls()).toHaveLength(2)
  })
})

describe('finding a server by its name', () => {
  const named = (id: number, displayName: string) => ({ ...instance(id, 'running', '203.0.113.9'), displayName })

  it('asks for the name alone and says nothing is there when nothing is', async () => {
    contabo(() => json({ data: [], _pagination: { totalElements: 0 } }))
    expect(await provider.findServer('uwu-a1')).toEqual({ ok: true, value: { kind: 'none' } })
    const asked = apiCalls()[0]?.url
    expect(asked?.pathname).toBe('/v1/compute/instances')
    expect(asked?.searchParams.get('displayName')).toBe('uwu-a1')
    expect(asked?.searchParams.get('size')).toBe('10')
  })

  it('answers the one server whose name is exactly the name, and passes over a longer name', async () => {
    contabo(() => json({ data: [named(5, 'uwu-a1-old'), named(6, 'uwu-a1')], _pagination: { totalElements: 2 } }))
    expect(await provider.findServer('uwu-a1')).toEqual({
      ok: true,
      value: { kind: 'one', server: { providerId: '6', status: 'running', ipv4: '203.0.113.9', endsOn: null } },
    })
  })

  it('says several when two servers answer to the name, or when more answer than one page holds', async () => {
    contabo(() => json({ data: [named(5, 'uwu-a1'), named(6, 'uwu-a1')], _pagination: { totalElements: 2 } }))
    expect(await provider.findServer('uwu-a1')).toEqual({ ok: true, value: { kind: 'several' } })
    contabo(() => json({ data: [named(6, 'uwu-a1')], _pagination: { totalElements: 11 } }))
    expect(await provider.findServer('uwu-a1')).toEqual({ ok: true, value: { kind: 'several' } })
  })

  it('refuses a name it could not have given, before anything is sent', async () => {
    contabo(() => json({ data: [] }))
    for (const name of ['', '   ', 'x'.repeat(256)]) {
      expect((await provider.findServer(name)).ok).toBe(false)
    }
    expect(calls).toHaveLength(0)
  })
})

describe('when Contabo says no', () => {
  it('passes its own line through, and reads an answer of the wrong shape as malformed', async () => {
    contabo(() => json({ statusCode: 429, message: 'Rate-limit reached.' }, 429))
    expect(await provider.getServer('1')).toEqual({ ok: false, error: { kind: 'rejected', status: 429, detail: 'Rate-limit reached.' } })

    contabo(() => json({ data: [{ instanceId: 'not-a-number', status: 'running' }] }))
    const result = await provider.getServer('1')
    expect(result.ok ? null : result.error.kind).toBe('malformed')

    contabo(() => json({ data: [] }))
    const empty = await provider.getServer('1')
    expect(empty.ok ? null : empty.error.kind).toBe('malformed')
  })

  it('reads a refusal of the token itself as forbidden, not as a wrong password', async () => {
    contabo(() => json({}), () => json({ message: 'API access disabled for this account' }, 403))
    expect(await provider.probe()).toEqual({ ok: false, error: { kind: 'forbidden', detail: 'API access disabled for this account' } })
  })
})
