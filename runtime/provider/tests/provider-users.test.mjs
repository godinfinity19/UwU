import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { USERS, makeUsers } from '../deploy/provider-users.mjs'

const INSTANCES = '/v1/compute/instances'
const CANCEL = `${INSTANCES}/{instanceId}/cancel`
const OWNER = { clientId: 'client', clientSecret: 's3cret-of-client', user: 'owner@company.example', password: 'p4ss-of-owner' }
const MAILBOXES = { reader: 'reader@company.example', orderer: 'orderer@company.example' }

/** Every name the provider lists, each with the four actions, unless a test says otherwise. */
const named = (...names) => names.map((apiName) => ({ apiName, actions: ['CREATE', 'READ', 'UPDATE', 'DELETE'] }))
const WHOLE_LIST = named(INSTANCES, `${INSTANCES}/audits`, '/v1/compute/images', CANCEL, '/v1/users', '/v1/roles')

/** The provider: what it lists, what stands there already, and every request it was sent. */
function provider({ offered = WHOLE_LIST, largestPage = 100, unseen = 0, roles = [], users = [], refuse = () => null } = {}) {
  const sent = []
  const page = (all, url) => {
    const [number, size] = [Number(url.searchParams.get('page')), Math.min(Number(url.searchParams.get('size')), largestPage)]
    return { data: all.slice((number - 1) * size, number * size), _pagination: { totalElements: all.length + unseen } }
  }
  const answer = (method, url, body) => {
    if (url.host === 'auth.contabo.com') return { access_token: 't0ken-of-owner', expires_in: 300 }
    if (method === 'POST' && url.pathname === '/v1/roles') return { data: [{ roleId: 100 + written('/v1/roles').length }] }
    if (method === 'POST' && url.pathname === '/v1/users') return { data: [{ userId: 'a-user' }] }
    if (url.pathname === '/v1/roles/api-permissions') return page(offered, url)
    if (url.pathname === '/v1/roles') return page(roles, url)
    if (url.pathname === '/v1/users') return page(users, url)
    throw new Error(`nobody answers ${method} ${url}`)
  }
  const fetch = async (address, { method = 'GET', headers, body, redirect, signal } = {}) => {
    const url = new URL(address)
    const read = body instanceof URLSearchParams ? Object.fromEntries(body) : body && JSON.parse(body)
    sent.push({ method, url, headers, body: read, redirect, signal })
    const refusal = refuse(method, url)
    if (refusal) return Response.json(refusal.body ?? {}, { status: refusal.status })
    return Response.json(answer(method, url, read), { status: method === 'POST' ? 201 : 200 })
  }
  const isWritten = (path) => ({ method, url }) =>
    method === 'POST' && url.host === 'api.contabo.com' && url.pathname.startsWith(path)
  const written = (path = '') => sent.filter(isWritten(path)).map(({ body }) => body)
  return { fetch, sent, written }
}

async function run(there, owner = OWNER, mailboxes = MAILBOXES) {
  const said = []
  const make = makeUsers({ owner, mailboxes, fetch: there.fetch, say: (line) => said.push(line) })
  const failed = await make.then(() => null, (error) => error)
  return { failed, said: [...said, failed?.message ?? ''].join('\n') }
}

test('two users are made, each with a role that holds its own calls and nothing else', async () => {
  const there = provider()
  const { failed } = await run(there)
  assert.equal(failed, null)
  assert.deepEqual(there.written('/v1/roles'), [
    {
      name: 'uwu-reader',
      admin: false,
      accessAllResources: true,
      permissions: [
        { apiName: INSTANCES, actions: ['READ'] },
        { apiName: `${INSTANCES}/audits`, actions: ['READ'] },
        { apiName: '/v1/compute/images', actions: ['READ'] },
      ],
    },
    {
      name: 'uwu-orderer',
      admin: false,
      accessAllResources: true,
      permissions: [
        { apiName: INSTANCES, actions: ['CREATE'] },
        { apiName: CANCEL, actions: ['CREATE'] },
      ],
    },
  ])
  assert.deepEqual(there.written('/v1/users').map(({ email, roles, enabled }) => ({ email, roles, enabled })), [
    { email: MAILBOXES.reader, roles: [101], enabled: true },
    { email: MAILBOXES.orderer, roles: [102], enabled: true },
  ])
})

test('a call without a name of its own is asked under the nearest name above it, and that is said', async () => {
  const there = provider({ offered: WHOLE_LIST.filter(({ apiName }) => apiName !== CANCEL) })
  const { failed, said } = await run(there)
  assert.equal(failed, null)
  assert.deepEqual(there.written('/v1/roles')[1].permissions, [{ apiName: INSTANCES, actions: ['CREATE'] }])
  assert.match(said, /cancel.* has no name of its own .*\/v1\/compute\/instances/)
})

test('a list without one of the calls stops everything before anything is made', async () => {
  const there = provider({ offered: named(INSTANCES, '/v1/users') })
  const { failed } = await run(there)
  assert.match(failed.message, /\/v1\/compute\/images/)
  assert.deepEqual(there.written(), [])
})

test('a name wider than the kind of thing a call is about is never asked for', async () => {
  const there = provider({ offered: [...named('', '/v1', '/v1/compute'), ...named('/v1/compute/images')] })
  const { failed } = await run(there)
  assert.match(failed.message, /READ on \/v1\/compute\/instances/)
  assert.deepEqual(there.written(), [])
})

test('an action the provider does not list for a name is not taken for granted', async () => {
  const offered = WHOLE_LIST.map((one) => (one.apiName === INSTANCES ? { ...one, actions: ['READ'] } : one))
  const there = provider({ offered })
  const { failed } = await run(there)
  assert.match(failed.message, /CREATE on \/v1\/compute\/instances/)
  assert.deepEqual(there.written(), [])
})

test('the whole list is read, however many pages it has', async () => {
  const many = Array.from({ length: 230 }, (_, at) => ({ apiName: `/v1/other-${at}`, actions: ['READ'] }))
  for (const largestPage of [100, 50]) {
    const { failed } = await run(provider({ offered: [...many, ...WHOLE_LIST], largestPage }))
    assert.equal(failed, null)
  }
})

test('a list shorter than its own count is not taken for the whole one', async () => {
  const there = provider({ unseen: 1 })
  const { failed } = await run(there)
  assert.match(failed.message, /does not add up/)
  assert.deepEqual(there.written(), [])
})

const READER_ROLE = {
  roleId: 7,
  name: 'uwu-reader',
  admin: false,
  accessAllResources: true,
  permissions: [`${INSTANCES}/audits`, '/v1/compute/images', INSTANCES].map((apiName) => ({
    apiName,
    actions: ['READ'],
    resources: [],
  })),
}

test('a second try uses the role and the user the first one made', async () => {
  const there = provider({ roles: [READER_ROLE], users: [{ email: 'Reader@Company.example', roles: [{ roleId: 7 }] }] })
  const { failed } = await run(there)
  assert.equal(failed, null)
  assert.deepEqual(there.written('/v1/roles').map(({ name }) => name), ['uwu-orderer'])
  assert.deepEqual(there.written('/v1/users').map(({ email }) => email), [MAILBOXES.orderer])
})

for (const [how, role] of Object.entries({
  'holds more': { ...READER_ROLE, permissions: named(INSTANCES) },
  'is an administrator': { ...READER_ROLE, admin: true },
  'sees no server': { ...READER_ROLE, accessAllResources: false },
})) {
  test(`a role under our name that ${how} is never used`, async () => {
    const there = provider({ roles: [role] })
    const { failed } = await run(there)
    assert.match(failed.message, /uwu-reader/)
    assert.deepEqual(there.written(), [])
  })
}

for (const [how, held] of Object.entries({ 'another role': [1], 'ours and one more': [READER_ROLE.roleId, 1] })) {
  test(`a user who stands there with ${how} is said, and nothing is made`, async () => {
    const users = [{ email: MAILBOXES.reader, roles: held.map((roleId) => ({ roleId })) }]
    const there = provider({ roles: [READER_ROLE], users })
    const { failed } = await run(there)
    assert.match(failed.message, /reader@company\.example/)
    assert.deepEqual(there.written(), [])
  })
}

for (const [why, mailboxes] of Object.entries({
  'the same twice': { reader: 'one@company.example', orderer: 'ONE@company.example' },
  "the owner's own": { reader: 'Owner@company.example', orderer: MAILBOXES.orderer },
  'no address': { reader: 'reader', orderer: MAILBOXES.orderer },
})) {
  test(`mailboxes that are ${why} are refused before anything is sent`, async () => {
    const there = provider()
    const { failed } = await run(there, OWNER, mailboxes)
    assert.ok(failed)
    assert.deepEqual(there.sent, [])
  })
}

test('what the owner typed goes to the sign-in alone, and is never said', async () => {
  const echo = { message: `bad ${OWNER.password} ${OWNER.clientSecret} t0ken-of-owner` }
  const refuse = (method, url) => method === 'POST' && url.pathname === '/v1/users' && { status: 400, body: echo }
  const there = provider({ refuse })
  const { failed, said } = await run(there)
  assert.ok(failed)
  for (const secret of [OWNER.password, OWNER.clientSecret, 't0ken-of-owner']) assert.ok(!said.includes(secret))
  const [signIn, ...rest] = there.sent
  assert.equal(signIn.url.href, 'https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token')
  for (const { url, body, redirect, signal } of there.sent) {
    assert.equal(url.protocol, 'https:')
    assert.equal(redirect, 'error')
    assert.ok(signal instanceof AbortSignal)
    if (url !== signIn.url) assert.ok(!JSON.stringify(body ?? {}).includes(OWNER.password))
  }
  assert.deepEqual([...new Set(rest.map(({ url }) => url.host))], ['api.contabo.com'])
})

test('a wrong password is said as one, and nothing is made', async () => {
  const there = provider({ refuse: (_, url) => url.host === 'auth.contabo.com' && { status: 401 } })
  const { failed } = await run(there)
  assert.match(failed.message, /did not accept/)
  assert.deepEqual(there.written(), [])
})

test('the calls are the ones the gateway makes', () => {
  const source = readFileSync(new URL('../src/contabo.rs', import.meta.url), 'utf8')
  const constant = (name) => source.match(new RegExp(`const ${name}: &str = "([^"]+)"`))[1]
  assert.deepEqual(USERS.reader.calls, ['INSTANCES', 'HISTORY', 'IMAGES'].map((name) => ['READ', constant(name)]))
  const ending = source.match(/at\(id, "(\/cancel)"\)/)[1]
  assert.deepEqual(USERS.orderer.calls, [['CREATE', constant('INSTANCES')], ['CREATE', `${constant('INSTANCES')}/{instanceId}${ending}`]])
})
