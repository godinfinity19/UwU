// An engine's address that leads inside, refused by our own server at every door of the product that asks an engine. The
// app's container stands beside the database and Redis here as it does in production, so what is refused could have been
// reached; and what leaves it is told by the machine's kernel (wire.mjs), never by the app.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { before, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { pointName } from './names.mjs'
import { database, makePerson, signIn } from './people.mjs'
import { press } from './product.mjs'
import { ENGINE, ENGINE_PORT, HOMES, SITE, ask, container, docker } from './scene.mjs'
import { onTheWire } from './wire.mjs'

/** A name anyone may own, the engine's own when it says the truth. */
const NAME = 'engine.example.com'
const OUTSIDE = new URL(ENGINE).hostname
const REFUSED = { ok: false, key: 'url.refused.resolvesPrivate' }
const STORED_REFUSAL = '{"kind":"refused","reason":"resolvesPrivate"}'

const onData = (name) => docker('inspect', `uwu-database-${name}-1`, '--format', '{{.NetworkSettings.Networks.uwu_data.IPAddress}}')
const gateway = onData('gateway')
const redis = onData('redis')
const machine = docker('network', 'inspect', 'uwu_data', '--format', '{{(index .IPAM.Config 0).Gateway}}')

/** Each kind of address that leads inside, and a port where someone would listen. */
const INSIDE = [
  ['the database\'s gateway', gateway, 8000],
  ['Redis', redis, 6379],
  ['the machine, on the bridge of the network', machine, 2375],
  ['the app itself, past its front', '127.0.0.1', 3000],
  ['the cloud\'s own data about the machine', '169.254.169.254', 443],
  ['the gateway written as IPv6', `::ffff:${gateway}`, 8000],
]
/** No container of ours is given IPv6, so nothing connects by it; the way out's own tests hold it (`outbound.test.ts`). */
const INSIDE_OF_IPV6 = ['a private IPv6 address', 'fd00::1', 443]

/** A call to an engine is always sealed, so it begins with this byte; the app's own calls inside are plain. */
const TLS_HELLO = 0x16
const isInside = ({ to }) => !/^(203\.0\.113\.|1\.1\.1\.)/.test(to)
/** The two the app opens for itself inside: its database, and Next behind its front (and the health check, its front). */
const ITS_OWN = new Set([`${gateway}:8000`, '127.0.0.1:3000', '127.0.0.1:8080'])

/** What was sent inside by anything but the app's own two calls. */
const sentInside = (lines) =>
  lines.filter((line) => isInside(line) && (line.first === TLS_HELLO || (line.opened && !ITS_OWN.has(`${line.to}:${line.port}`))))

const rowsOf = (org) => database(`/rest/v1/engine_connections?org_id=eq.${org}&select=id,status,last_error`)

/** The connect dialog, filled in and sent by someone new: an engine may be asked thirty times a minute by one person. */
async function connect(address, person, cookie) {
  const form = { engine: 'n8n', label: 'A rehearsal', base_url: address, api_key: 'a key made up for a rehearsal' }
  const { value: said, lines } = await onTheWire(() => press('ovh', { action: 'connectEngine', page: '/engines', cookie, form }))
  return { said, lines, kept: await rowsOf(person.org) }
}

let person, cookie
before(async () => {
  person = await makePerson()
  cookie = await signIn('ovh', person)
})

test('the listener hears the app call its database, and hears a call to Redis when there is one', async () => {
  const { lines } = await onTheWire(async () => {
    await ask(HOMES.ovh, { path: '/engines', headers: { cookie } })
    docker('exec', container(), 'node', '-e', `require('node:net').connect(6379, 'redis').on('connect', function () { this.destroy() })`)
  })
  assert.ok(lines.some(({ to, asked }) => to === gateway && asked === 'GET /rest/v1/engine_connections'))
  assert.deepEqual(sentInside(lines).map(({ to, port }) => [to, port]), [[redis, 6379]])
})

test('a name whose answer is an address inside: refused by the check, nothing sent, nothing kept', async (t) => {
  for (const [what, address, port] of [...INSIDE, INSIDE_OF_IPV6]) {
    await t.test(what, async () => {
      await pointName(NAME, { check: [address] })
      const { said, lines, kept } = await connect(`https://${NAME}:${port}`, person, cookie)
      assert.deepEqual([said, sentInside(lines), kept], [REFUSED, [], []])
    })
  }
})

test('a name that is public to the check and inside when it is connected to: the same', async (t) => {
  for (const [what, address, port] of INSIDE) {
    await t.test(what, async () => {
      await pointName(NAME, { check: [OUTSIDE], connection: [address] })
      const { said, lines, kept } = await connect(`https://${NAME}:${port}`, person, cookie)
      assert.deepEqual([said, sentInside(lines), kept], [REFUSED, [], []])
    })
  }
})

test('an address typed as what it is: the names and the numbers of our own network', async (t) => {
  const other = await makePerson()
  const session = await signIn('ovh', other)
  const typed = {
    'https://gateway': 'internalName',
    'https://gateway:8000': 'internalName',
    'https://gateway.:8000': 'unresolvable',
    'https://gateway.uwu_data:8000': 'unresolvable',
    'http://gateway:8000': 'notHttps',
    'https://redis:6379': 'internalName',
    'https://localhost:3000': 'internalName',
    [`https://${gateway}:8000`]: 'privateAddress',
    'https://127.0.0.1:3000': 'privateAddress',
    'https://[::1]:3000': 'privateAddress',
    [`https://[::ffff:${gateway}]:8000`]: 'privateAddress',
    'https://2130706433:3000': 'privateAddress',
  }
  for (const [address, reason] of Object.entries(typed)) {
    await t.test(address, async () => {
      const { said, lines, kept } = await connect(address, other, session)
      assert.deepEqual([said, sentInside(lines), kept], [{ ok: false, key: `url.refused.${reason}` }, [], []])
    })
  }
})

const AN_HOUR_MS = 3_600_000

/**
 * The clock's minute, struck at the Worker, and what it wrote of one connection. It asks every engine kept in the
 * database, which others use at the same time: so it is struck only while all of them are the scene's.
 */
async function minuteWrites(connection) {
  const kept = await database('/rest/v1/engine_connections?select=base_url')
  const others = kept.filter(({ base_url }) => ![OUTSIDE, NAME].includes(new URL(base_url).hostname))
  assert.deepEqual(others, [], 'an engine of someone else would be asked too')
  // an answer that changes nothing is written down only when the last one is old
  const row = `/rest/v1/engine_connections?id=eq.${connection}`
  const struck = new Date()
  await database(row, { method: 'PATCH', body: { last_tested_at: new Date(struck - AN_HOUR_MS).toISOString() } })
  await ask(HOMES.ovh, { host: SITE, path: '/__scheduled' })
  for (let tries = 0; tries < 60; tries += 1) {
    const [{ status, last_error, last_tested_at }] = await database(`${row}&select=status,last_error,last_tested_at`)
    if (new Date(last_tested_at) >= struck) return { status, last_error }
    await delay(500)
  }
  throw new Error('the minute never asked after the connection')
}

/** An install of the clips workflow on a connection, with a sample to start from and a run that made one clip. */
async function makeRun(org, connection) {
  const sample = { videoId: 'dQw4w9WgXcQ', accountId: randomUUID(), fileName: 'a rehearsal.mp4', fileSizeBytes: 1000, durationMs: 60_000 }
  const on = { org_id: org, connection_id: connection, engine_workflow_id: 'uwuContentRepost' }
  const [install] = await database('/rest/v1/workflow_installs', {
    method: 'POST',
    body: { ...on, template_id: 'content-repost', template_version: 1, status: 'active', config: { sample } },
  })
  const [run] = await database('/rest/v1/workflow_runs', {
    method: 'POST',
    body: { ...on, install_id: install.id, engine_run_id: '42', status: 'succeeded', started_at: new Date().toISOString() },
  })
  return { install: install.id, run: run.id }
}

/** The product's doors that ask a kept engine because a person did something, each answered with what the person hears. */
const doorsOf = ({ connection, install, run, session }) => ({
  'a test of the connection': () => press('ovh', { action: 'testEngineConnection', page: '/engines', cookie: session, args: [connection] }),
  'a sync of its runs': () => press('ovh', { action: 'syncEngineRuns', page: '/engines', cookie: session, args: [connection] }),
  'a run\'s start': () => press('ovh', { action: 'startFromVideo', page: '/workflows/long-to-shorts', cookie: session, args: [install, { from: 'sample' }, {}] }),
  'a clip\'s picture': async () => (await ask(HOMES.ovh, { path: `/api/clips/${run}/clip-1.jpg`, headers: { cookie: session } })).status,
})

/** Someone with an engine kept under `address`, and what a clips run needs on it. */
async function makeKept(address) {
  const owner = await makePerson()
  const session = await signIn('ovh', owner)
  const { said, kept } = await connect(address, owner, session)
  const connection = kept[0].id
  return { said, connection, session, ...(await makeRun(owner.org, connection)) }
}

/** A connection opened before is kept for a few seconds, and leads where it led: longer than that. */
const KEPT_OPEN_MS = 6_000

test('an engine already kept, whose name changes later', async (t) => {
  await pointName(NAME, { check: [OUTSIDE] })
  const kept = await makeKept(`https://${NAME}:${ENGINE_PORT}`)
  const doors = doorsOf(kept)
  await t.test('while the name says the truth, every door reaches it', async () => {
    assert.equal(kept.said.ok, true)
    assert.equal((await doors['a test of the connection']()).ok, true)
    assert.equal((await doors['a sync of its runs']()).ok, true)
    assert.equal(await doors['a clip\'s picture'](), 200)
    // the stand-in holds no workflow, and says so: it was reached
    assert.equal((await doors['a run\'s start']()).key, 'clips.err.notInstalled')
  })
  const turns = { 'inside for the check': { check: [gateway] }, 'inside when it is connected to': { check: [OUTSIDE], connection: [gateway] } }
  for (const [turn, answers] of Object.entries(turns)) {
    await pointName(NAME, { check: [OUTSIDE] })
    assert.deepEqual(await minuteWrites(kept.connection), { status: 'connected', last_error: null })
    await pointName(NAME, answers)
    await delay(KEPT_OPEN_MS)
    await t.test(`${turn}: the minute`, async () => {
      const { value: written, lines } = await onTheWire(() => minuteWrites(kept.connection))
      assert.deepEqual([written, sentInside(lines)], [{ status: 'error', last_error: STORED_REFUSAL }, []])
    })
    for (const [door, knock] of Object.entries(doors)) {
      await t.test(`${turn}: ${door}`, async () => {
        const { value: said, lines } = await onTheWire(knock)
        assert.deepEqual([said, sentInside(lines)], [door === 'a clip\'s picture' ? 502 : REFUSED, []])
      })
    }
  }
})

test('an engine that sends its caller on to the gateway, which only our server could reach: not followed', async (t) => {
  const askedEngine = (lines) => lines.some(({ to, port }) => to === OUTSIDE && port === ENGINE_PORT)
  const followed = (lines) => lines.filter(({ asked }) => asked?.includes('/led-here'))
  const { value: kept, lines: atFirst } = await onTheWire(() => makeKept(`${ENGINE}/moved`))
  assert.deepEqual([kept.said.ok, askedEngine(atFirst), followed(atFirst)], [false, true, []])
  const doors = { ...doorsOf(kept), 'the minute': () => minuteWrites(kept.connection) }
  for (const [door, knock] of Object.entries(doors)) {
    await t.test(door, async () => {
      const { lines } = await onTheWire(knock)
      assert.deepEqual([askedEngine(lines), followed(lines), sentInside(lines)], [true, [], []])
    })
  }
})
