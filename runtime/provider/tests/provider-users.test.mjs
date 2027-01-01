// The program that makes the gateway's two users at the provider, run against a stand-in that keeps what it is sent.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { USERS, makeUsers } from '../deploy/provider-users.mjs'

/** The file itself, for the tests that start it as a person does. */
const PROGRAM = fileURLToPath(new URL('../deploy/provider-users.mjs', import.meta.url))
// The provider's names for the calls the two users are for.
const INSTANCES = '/v1/compute/instances'
const ONE = `${INSTANCES}/{instanceId}`
const CANCEL = `${ONE}/cancel`
/** What the owner of the account types, secrets that must be seen nowhere but in the sign-in. */
const OWNER = { clientId: 'client', clientSecret: 's3cret-of-client', user: 'owner@company.example', password: 'p4ss-of-owner' }
/** Where each user gets the link its password is set by. */
const MAILBOXES = { reader: 'reader@company.example', orderer: 'orderer@company.example' }

/** Every name the provider lists, each with the four actions, unless a test says otherwise. */
const named = (...names) => names.map((apiName) => ({ apiName, actions: ['CREATE', 'READ', 'UPDATE', 'DELETE'] }))
// Every call our users need, and two that they must not be given.
const WHOLE_LIST = named(INSTANCES, ONE, `${INSTANCES}/audits`, '/v1/compute/images', CANCEL, '/v1/users', '/v1/roles')

/**
 * The provider: what it lists, what stands there already, and every request it was sent. It keeps what it is sent, so that
 * reading it back shows it. As its reference says, the list of names comes without a count of the whole.
 */
function provider({ offered = WHOLE_LIST, largestPage = 100, unseen = 0, countsOn = () => true, roles = [], users = [], refuse = () => null, keeps = (one) => one } = {}) {
  const sent = []
  const there = { roles: [...roles], users: [...users] }
  // One page of a list, as large as the provider lets it be.
  const page = (all, url) => {
    const [number, size] = [Number(url.searchParams.get('page')), Math.min(Number(url.searchParams.get('size')), largestPage)]
    return all.slice((number - 1) * size, number * size)
  }
  // The same with the count of the whole, on the pages that carry one.
  const counted = (all, url) => {
    const data = page(all, url)
    return countsOn(Number(url.searchParams.get('page'))) ? { data, _pagination: { totalElements: all.length + unseen } } : { data }
  }
  // A role is kept as it came and gets the next number.
  const keepRole = (role) => {
    const roleId = 101 + there.roles.length
    there.roles.push(keeps({ ...role, roleId }))
    return { data: [{ roleId }] }
  }
  // A user is kept with the numbers of its roles, as the provider lists it.
  const keepUser = ({ roles: held, ...user }) => {
    there.users.push(keeps({ ...user, owner: false, roles: held.map((roleId) => ({ roleId })) }))
    return { data: [{ userId: 'a-user' }] }
  }
  // What each address is answered with. One that nobody asked for before fails the test.
  const answer = (method, url, body) => {
    if (url.host === 'auth.contabo.com') return { access_token: 't0ken-of-owner', expires_in: 300 }
    if (method === 'POST' && url.pathname === '/v1/roles') return keepRole(body)
    if (method === 'POST' && url.pathname === '/v1/users') return keepUser(body)
    if (url.pathname === '/v1/roles/api-permissions') return { data: page(offered, url), _links: {} }
    if (url.pathname === '/v1/roles') return counted(there.roles, url)
    if (url.pathname === '/v1/users') return counted(there.users, url)
    throw new Error(`nobody answers ${method} ${url}`)
  }
  // Stands where the program's own `fetch` does, and notes every request before it is answered or refused.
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
  // What was sent to be made under a path, or anywhere at the provider's API.
  const written = (path = '') => sent.filter(isWritten(path)).map(({ body }) => body)
  return { fetch, sent, written, there }
}

/** The program with its questions answered: how it ended, what it said, and what had been done by the time it asked. */
async function run(there, { owner = OWNER, mailboxes = MAILBOXES, agrees = true } = {}) {
  const said = []
  const asked = []
  const agree = async () => {
    asked.push({ said: said.join('\n'), written: there.written().length })
    return agrees
  }
  const make = makeUsers({ owner, mailboxes, fetch: there.fetch, say: (line) => said.push(line), agree })
  const failed = await make.then(() => null, (error) => error)
  return { failed, asked, said: [...said, failed?.message ?? ''].join('\n') }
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
        { apiName: ONE, actions: ['READ'] },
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

test('the whole plan is said, and nothing is made before a yes to it', async () => {
  const there = provider()
  const { failed, asked } = await run(there, { agrees: false })
  assert.match(failed.message, /Nothing was made/)
  assert.deepEqual(there.written(), [])
  assert.equal(asked.length, 1)
  for (const part of ['uwu-reader', 'uwu-orderer', MAILBOXES.reader, MAILBOXES.orderer, 'READ', 'CREATE', ONE, CANCEL]) {
    assert.ok(asked[0].said.includes(part), part)
  }
})

test('a reading without a name of its own is asked under the one for its whole kind, and that is said', async () => {
  const there = provider({ offered: WHOLE_LIST.filter(({ apiName }) => apiName !== ONE) })
  const { failed, asked } = await run(there)
  assert.equal(failed, null)
  assert.deepEqual(there.written('/v1/roles')[0].permissions[0], { apiName: INSTANCES, actions: ['READ'] })
  assert.match(asked[0].said, /\{instanceId\} has no name of its own/)
})

/** What the provider lets be done to a server that neither of our two users is for, as its reference names each. */
const NOT_OURS = [
  'actions/resetPassword', 'actions/rescue', 'actions/stop', 'actions/shutdown', 'actions/restart',
  'snapshots', 'snapshots/{snapshotId}/rollback', 'regionChange', 'upgrade',
].map((what) => `${ONE}/${what}`)

test('what a server allows that is none of ours is said where the provider has no name for it', async () => {
  const whole = [...WHOLE_LIST, ...named(...NOT_OURS)]
  const withAll = await run(provider({ offered: whole }))
  assert.doesNotMatch(withAll.asked[0].said, /Careful/)
  for (const without of NOT_OURS) {
    const { asked } = await run(provider({ offered: whole.filter(({ apiName }) => apiName !== without) }))
    const careful = asked[0].said.split('\n').filter((line) => line.includes('Careful'))
    assert.equal(careful.length, 1, without)
    assert.ok(careful[0].includes(`CREATE on ${without}.`), careful[0])
  }
})

test("a name is a call's own, whatever its placeholder is called", async () => {
  const near = `${INSTANCES}/{id}`
  const offered = named(INSTANCES, near, `${INSTANCES}/audits`, '/v1/compute/images', CANCEL)
  const there = provider({ offered })
  await run(there)
  assert.deepEqual(there.written('/v1/roles')[0].permissions[1], { apiName: near, actions: ['READ'] })
})

test('a write without a name of its own is never asked under a wider one', async () => {
  const there = provider({ offered: WHOLE_LIST.filter(({ apiName }) => apiName !== CANCEL) })
  const { failed } = await run(there)
  assert.match(failed.message, /CREATE on .*cancel/)
  assert.deepEqual(there.written(), [])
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

/** The provider that answers every page of one list from this one on with a number alone: 404 is its "no results were found". */
const endingAt = (page, list, status = 404) => (method, { pathname, searchParams }) =>
  pathname === list && Number(searchParams.get('page')) >= page ? { status } : null

test('a page past the end may be answered "none found" where a list has no count', async () => {
  const { failed } = await run(provider({ refuse: endingAt(2, '/v1/roles/api-permissions') }))
  assert.equal(failed, null)
})

test('"none found" is no end for a first page, nor for a list that counted more', async () => {
  const others = Array.from({ length: 150 }, (_, at) => ({ roleId: 500 + at, name: `other-${at}`, admin: false }))
  for (const there of [
    provider({ refuse: endingAt(1, '/v1/roles/api-permissions') }),
    provider({ roles: others, refuse: endingAt(2, '/v1/roles') }),
  ]) {
    const { failed } = await run(there)
    assert.match(failed.message, /\(404\).*Nothing was made/)
    assert.deepEqual(there.written(), [])
  }
})

test('a list that counted itself once is held to that count on every later page', async () => {
  const others = Array.from({ length: 250 }, (_, at) => ({ roleId: 500 + at, name: `other-${at}`, admin: false }))
  const there = provider({ roles: others, countsOn: (page) => page === 1, refuse: endingAt(3, '/v1/roles') })
  const { failed } = await run(there)
  assert.match(failed.message, /\(404\).*Nothing was made/)
  assert.deepEqual(there.written(), [])
})

test('a page past the end that is refused for another reason stops everything before anything is made', async () => {
  const there = provider({ refuse: endingAt(2, '/v1/roles/api-permissions', 500) })
  const { failed } = await run(there)
  assert.match(failed.message, /\(500\).*Nothing was made/)
  assert.deepEqual(there.written(), [])
})

test('an answer without a list in it stops everything before anything is made', async () => {
  const there = provider({ refuse: (method, { pathname }) => (pathname === '/v1/users' ? { status: 200 } : null) })
  const { failed } = await run(there)
  assert.match(failed.message, /no list.*Nothing was made/)
  assert.deepEqual(there.written(), [])
})

test('what was asked for counts as made even where no answer came', async () => {
  const there = provider()
  const { failed } = await run({ ...there, fetch: async (address, request) => {
    const answer = await there.fetch(address, request)
    if (request.method === 'POST' && address.endsWith('/v1/roles')) throw new TypeError('the line was lost')
    return answer
  } })
  assert.match(failed.message, /Asked for already: uwu-reader\./)
})

test('a list that gives the same page again and again ends', async () => {
  const { failed } = await run(provider({ offered: WHOLE_LIST, largestPage: Infinity }))
  assert.equal(failed, null)
})

test('a list shorter than its own count is not taken for the whole one', async () => {
  const there = provider({ unseen: 1 })
  const { failed } = await run(there)
  assert.match(failed.message, /does not add up/)
  assert.deepEqual(there.written(), [])
})

/** The reader's role as an earlier try left it, in the provider's own order and with a member we never sent. */
const READER_ROLE = {
  roleId: 7,
  name: 'uwu-reader',
  admin: false,
  accessAllResources: true,
  permissions: [`${INSTANCES}/audits`, '/v1/compute/images', ONE, INSTANCES].map((apiName) => ({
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

test('a third try finds everything there, and asks nothing', async () => {
  const there = provider()
  await run(there)
  const made = there.written().length
  const { failed, asked } = await run(there)
  assert.equal(failed, null)
  assert.deepEqual([made, there.written().length, asked.length], [4, 4, 0])
})

for (const [how, role] of Object.entries({
  'holds more': { ...READER_ROLE, permissions: named(INSTANCES) },
  'says nothing of what it allows': { roleId: READER_ROLE.roleId, name: READER_ROLE.name },
  'names a call and nothing it may do there': { ...READER_ROLE, permissions: [{ apiName: INSTANCES }] },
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

/** A user that holds that role and no other. */
const HOLDS_OURS = [{ roleId: READER_ROLE.roleId }]
for (const [how, user] of Object.entries({
  'another role': { email: MAILBOXES.reader, roles: [{ roleId: 1 }] },
  'ours and one more': { email: MAILBOXES.reader, roles: [...HOLDS_OURS, { roleId: 1 }] },
  'the rights of an owner': { email: MAILBOXES.reader, owner: true, roles: HOLDS_OURS },
  'our role under another address': { email: 'stranger@elsewhere.example', roles: HOLDS_OURS },
})) {
  test(`a user who stands there with ${how} is said, and nothing is made`, async () => {
    const there = provider({ roles: [READER_ROLE], users: [user] })
    const { failed } = await run(there)
    assert.ok(failed.message.includes(user.email))
    assert.match(failed.message, /Nothing was made/)
    assert.deepEqual(there.written(), [])
  })
}

for (const [what, keeps] of Object.entries({
  'a wider role than it was asked for': (one) => (one.permissions ? { ...one, permissions: named(INSTANCES) } : one),
  'an administrator': (one) => (one.permissions ? { ...one, admin: true } : one),
  'a user with more than one role': (one) => (one.email ? { ...one, roles: [...one.roles, { roleId: 1 }] } : one),
  'no user at all': (one) => (one.email ? { ...one, email: 'nobody@elsewhere.example', roles: [] } : one),
})) {
  test(`what was made is read back: ${what} is said`, async () => {
    const there = provider({ keeps })
    const { failed } = await run(there)
    assert.ok(failed)
    assert.match(failed.message, /asked for already.*uwu-reader/i)
    assert.doesNotMatch(failed.message, /Nothing was made/)
  })
}

test('a role that comes back without its number makes no user', async () => {
  for (const roleId of [undefined, null, '101']) {
    const there = provider()
    const { failed } = await run({ ...there, fetch: async (address, request) => {
      const answer = await there.fetch(address, request)
      return request.method === 'POST' && address.endsWith('/v1/roles') ? Response.json({ data: [{ roleId }] }) : answer
    } })
    assert.ok(failed)
    assert.deepEqual(there.written('/v1/users'), [])
  }
})

for (const [why, mailboxes] of Object.entries({
  'the same twice': { reader: 'one@company.example', orderer: 'ONE@company.example' },
  "the owner's own": { reader: 'Owner@company.example', orderer: MAILBOXES.orderer },
  'no address': { reader: 'a-s3cret-pasted-late', orderer: MAILBOXES.orderer },
})) {
  test(`mailboxes that are ${why} are refused before anything is sent`, async () => {
    const there = provider()
    const { failed } = await run(there, { mailboxes })
    assert.ok(failed)
    assert.deepEqual(there.sent, [])
    assert.doesNotMatch(failed.message, /s3cret/)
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
  const [instances, history, images] = ['INSTANCES', 'HISTORY', 'IMAGES'].map(constant)
  const [ending] = [...source.matchAll(/at\(id, "([^"]*)"\)/g)].map(([, what]) => what).filter(Boolean)
  assert.match(source, /at\(id, ""\)/)
  assert.deepEqual(USERS.reader.calls, [instances, `${instances}/{instanceId}`, history, images].map((path) => ['READ', path]))
  assert.deepEqual(USERS.orderer.calls, [['CREATE', instances], ['CREATE', `${instances}/{instanceId}${ending}`]])
})

test('it starts through a link to it too, and asks nothing where it is no terminal', () => {
  const link = join(mkdtempSync(join(tmpdir(), 'users-')), 'make-users.mjs')
  symlinkSync(PROGRAM, link)
  for (const program of [PROGRAM, link]) {
    const { status, stdout, stderr } = spawnSync(process.execPath, [program], { input: 'client\ns3cret\n', encoding: 'utf8' })
    assert.deepEqual([status, stdout], [1, ''])
    assert.match(stderr, /no terminal/)
  }
})

test('it does not start where certificates are not checked', () => {
  const env = { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED: '0' }
  const { status, stderr } = spawnSync(process.execPath, [PROGRAM], { input: '', encoding: 'utf8', env })
  assert.equal(status, 1)
  assert.match(stderr, /NODE_TLS_REJECT_UNAUTHORIZED/)
})
