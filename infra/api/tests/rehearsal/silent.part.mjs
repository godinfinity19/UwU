// Engines under names whose server answers the product's check and is silent to us, as anyone may own one. Node by itself
// would look names up two at a time for the whole app, and two of these would keep it from its database (`app/origin/names.ts`).
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { seconds } from './bodies.mjs'
import { askDocker, askTheScene, pointNames } from './names.mjs'
import { database } from './people.mjs'
import { press } from './product.mjs'
import { ENGINE, HOMES, ask } from './scene.mjs'
import { makeWorkspace } from './workspace.mjs'

const OUTSIDE = new URL(ENGINE).hostname
/** Each asks after as many engines at once as it may in a minute, less a few (`ENGINE_CALLS`, thirty). */
const PEOPLE = 2
const EACH = 20
const PAGES = 10
/** Every one of them asks where its name leads by then, and goes on asking until the product gives it up (15 s). */
const ALL_ASKED_MS = 12_000

/** Someone with twenty engines under names nobody will ever answer for. */
async function makeSilent() {
  const own = await makeWorkspace()
  const { org } = own.person
  const [{ api_key_ciphertext: key }] = await database(`/rest/v1/engine_connections?id=eq.${own.connection}&select=api_key_ciphertext`)
  const names = Array.from({ length: EACH }, (_, i) => `engine-${i}.${org}.example.com`)
  await pointNames(Object.fromEntries(names.map((name) => [name, { check: [OUTSIDE], connection: 'silence' }])))
  const body = names.map((name, i) => ({ org_id: org, engine: 'n8n', label: `Silent ${i}`, base_url: `https://${name}`, api_key_ciphertext: key }))
  const engines = await database('/rest/v1/engine_connections', { method: 'POST', body })
  return { cookie: own.cookie, names, engines: engines.map(({ id }) => id) }
}

let people, other
before(async () => {
  await askTheScene()
  people = await Promise.all(Array.from({ length: PEOPLE }, makeSilent))
  other = await makeWorkspace()
})
/** The minute asks every engine there is, and is struck only while each of them is the scene's (minute.mjs). */
after(async () => {
  askDocker()
  for (const [i, id] of people.flatMap(({ engines }) => engines).entries()) {
    await database(`/rest/v1/engine_connections?id=eq.${id}`, { method: 'PATCH', body: { base_url: `${ENGINE}/silent/${i}` } })
  }
})

/** Waits until every one of these names was asked for; those that were not in time. */
async function notAsked(names) {
  const until = performance.now() + ALL_ASKED_MS
  for (;;) {
    const asked = new Set(await (await fetch(`${ENGINE}/asked`)).json())
    const missing = names.filter((name) => !asked.has(name))
    if (missing.length === 0 || performance.now() > until) return missing
    await wait(100)
  }
}

/** So many pages side by side, which open connections to the database of their own; the slowest of them. */
async function slowestPage() {
  const asked = Array.from({ length: PAGES }, () => ask(HOMES.ovh, { path: '/engines', headers: { cookie: other.cookie, accept: 'text/html' } }))
  const answers = await Promise.all(asked)
  for (const { status, text } of answers) assert.ok(status === 200 && text.endsWith('</html>'), `answered ${status}`)
  return Math.max(...answers.map(({ ms }) => ms))
}

test('forty of them asked after at once: whoever asks for a page meanwhile notices nothing', async (t) => {
  const before = await slowestPage()
  const tried = people.flatMap(({ cookie, engines }) =>
    engines.map((engine) => press('ovh', { action: 'testEngineConnection', page: '/engines', cookie, args: [engine] })),
  )
  const missing = await notAsked(people.flatMap(({ names }) => names))
  const beside = await slowestPage()
  const said = await Promise.all(tried)
  t.diagnostic(`the slowest of ${PAGES} pages took ${seconds(before)} before and ${seconds(beside)} beside ${PEOPLE * EACH} silent names`)
  assert.ok(beside < before + 2_000, 'a page waited for them')
  assert.deepEqual(missing, [], 'some had to wait for others')
  assert.deepEqual([...new Set(said.map(({ ok, key }) => `${ok} ${key}`))], ['false engine.err.unreachable'])
})
