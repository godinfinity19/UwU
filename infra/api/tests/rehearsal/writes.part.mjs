// Many large bodies at once. The front takes each in whole before the app hears of it, and gives the app no more than it
// has room for (`app/origin/rooms.ts`): three hundred from one address may cost the server neither its life nor the clip
// beside them, nor may files for an engine that takes its time, since the app holds a stretch until its engine has taken
// it. Senders who send next to nothing may hold up nobody, and are ended.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import { before, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { bring, counted, mostAtTheEngine, seconds, slowDown, STRETCH_BYTES } from './bodies.mjs'
import { makePerson, signIn } from './people.mjs'
import { idOf, press } from './product.mjs'
import { CLIP_BYTES, DASHBOARD, HOMES, clipSum, container, logOf, open, restarts, watchMemory } from './scene.mjs'
import { makeWorkspace, waitForFile } from './workspace.mjs'

const MANY = 300
/** Just under the two megabytes a server action may carry. */
const ACTION_BYTES = 1950 * 1024
const STANDING_MS = 10_000
const LAST_BYTES = 64
/** The stretches the app has room for at once: 56 MiB of files (`IN_APP`, `app/origin/rooms.ts`), 8 each. */
const STRETCHES_IN_APP = 7
/** Whoever waits longer than this beside others was held up by them. */
const AT_ONCE_MS = 5_000

let own
before(async () => (own = await makeWorkspace()))

/** What a large write is answered, or how it broke. */
async function send({ path, address, body, headers = {} }) {
  const said = { 'cf-connecting-ip': address, origin: `https://${DASHBOARD}`, ...headers }
  try {
    const { answer, asked } = await open(HOMES.ovh, { path, method: 'POST', headers: said, body: Readable.from(body) })
    // a body that has no end is over with its answer
    answer.resume().once('end', () => asked.destroy())
    return answer.statusCode
  } catch ({ code }) {
    return code
  }
}

/** All of an action's bytes at once but for the last, which come after `standing`. */
async function* almostWhole(standing) {
  yield Buffer.concat([Buffer.from('["')], ACTION_BYTES - LAST_BYTES).fill('x', 2)
  await standing
  yield '"]'.padStart(LAST_BYTES, 'x')
}

/** A clip read slowly for as long as `isSlow` says, then to its end. Says whether it came whole. */
async function readClip(isSlow) {
  const { answer } = await open(HOMES.ovh, { path: `/api/clips/${own.run}/clip-1.mp4`, headers: { cookie: own.cookie } })
  const sum = createHash('sha256')
  for await (const piece of answer) {
    sum.update(piece)
    if (isSlow()) await wait(30)
  }
  return sum.digest('hex') === clipSum(CLIP_BYTES)
}

test('three hundred large writes at once from one address: the server lives, and a clip beside them ends whole', async (t) => {
  const already = restarts()
  let isSlow = true
  const clip = readClip(() => isSlow)
  for (const [path, action] of [
    ['/login', { 'next-action': idOf('loginAction'), 'content-type': 'text/plain;charset=UTF-8', accept: 'text/x-component' }],
    ['/api/health', {}],
    ['/api/nothing-here', {}],
  ]) {
    const standing = wait(STANDING_MS)
    const headers = { ...action, 'content-length': ACTION_BYTES }
    const watched = watchMemory()
    const answers = await Promise.all(
      Array.from({ length: MANY }, () => send({ path, headers, address: '198.51.100.77', body: almostWhole(standing) })),
    )
    t.diagnostic(`${path}: ${watched().most} MiB held at the most, answered ${counted(answers)}`)
    assert.equal(restarts(), already, `the server ended under ${path}`)
    assert.ok(answers.some((status) => status !== 503), 'some of them were heard')
  }
  isSlow = false
  assert.ok(await clip, 'the clip came whole')
})

test('files for an engine that takes its time: no more of them stand in the app than it has room for', async (t) => {
  const already = restarts()
  const people = []
  while (people.length < 4) people.push({ ...(await makeWorkspace()), address: `198.51.100.${1 + (people.length % 2)}`, of: 100 })
  for (const { run, of } of people) await waitForFile(run, of * STRETCH_BYTES)
  t.after(() => slowDown())
  await slowDown({ stretchMs: 50_000 })
  const until = performance.now() + 70_000
  const answers = []
  const bringer = async (person) => {
    while (performance.now() < until) {
      const status = await bring(person)
      answers.push(status)
      if (status !== 200) await wait(1_000)
    }
  }
  const watched = watchMemory()
  await Promise.all(people.flatMap((person) => Array.from({ length: 10 }, () => bringer(person))))
  const atOnce = await mostAtTheEngine()
  t.diagnostic(`${watched().most} MiB held at the most, ${atOnce} stretches at once, answered ${counted(answers)}`)
  assert.equal(restarts(), already)
  assert.ok(atOnce <= STRETCHES_IN_APP, `${atOnce} stood in the app at once`)
  assert.ok(answers.includes(200), 'what had a place was taken in')
})

/** A body that brings next to nothing for as long as anybody reads it. */
async function* dripping() {
  for (;;) {
    yield 'x'
    await wait(2_000)
  }
}

/** Eight of them from each of two addresses, to the door of a run's file; how each was ended, and when. */
function dripFrom(headers) {
  const path = `/api/clips/${own.run}/source?offset=0&total=${STRETCH_BYTES}`
  const started = performance.now()
  const sent = Array.from({ length: 16 }, async (_, i) => {
    const said = { 'content-length': STRETCH_BYTES, ...(headers.cookie && { cookie: `${headers.cookie}${i}` }) }
    const answer = await send({ path, headers: said, address: `198.51.100.${1 + (i % 2)}`, body: dripping() })
    return { answer, ms: performance.now() - started }
  })
  return Promise.all(sent)
}

/** A body in parts that is soon over: the Worker of this machine hands an answer on no sooner than that. */
async function* inParts() {
  for (let i = 0; i < 4; i += 1) {
    yield 'x'
    await wait(500)
  }
}

test('a large body that does not say how long it is, is refused', async () => {
  const answers = ['/api/engine-model', `/api/clips/${own.run}/source?offset=0`, '/login'].map((path) =>
    send({ path, address: '198.51.100.3', body: inParts() }),
  )
  assert.deepEqual(await Promise.all(answers), [411, 411, 411])
  const log = logOf(container())
  for (const kind of ['sound', 'file', 'write']) assert.match(log, new RegExp(`a ${kind} was refused: it does not say how long it is`))
})

for (const [who, headers] of Object.entries({
  'who are nobody': {},
  // a cookie is only a claim until the app has read it
  'who say they are signed in': { cookie: 'sb-made-up-auth-token=base64-' },
})) {
  test(`sixteen from two addresses, ${who}, who send next to nothing: nobody waits for them, and they are ended`, async (t) => {
    const already = restarts()
    const [person, uploader] = [await makePerson(), await makeWorkspace()]
    await waitForFile(uploader.run, STRETCH_BYTES)
    const slow = dripFrom(headers)
    await wait(3_000)
    for (const [what, goesThrough] of Object.entries({
      'a sign-in': () => signIn('ovh', person),
      'a press': () => press('ovh', { action: 'saveAccount', page: '/account', cookie: uploader.cookie, form: { fullName: 'Beside slow ones' } }),
      'a stretch of a file': async () => assert.equal(await bring(uploader), 200),
    })) {
      const from = performance.now()
      await goesThrough()
      const took = performance.now() - from
      t.diagnostic(`${what} took ${seconds(took)}`)
      assert.ok(took < AT_ONCE_MS, `${what} waited`)
    }
    const ended = await slow
    const after = ended.map(({ ms }) => ms).sort((a, b) => a - b)
    t.diagnostic(`the slow ones were answered ${counted(ended.map(({ answer }) => answer))}: half within ${seconds(after[after.length >> 1])}, all within ${seconds(after.at(-1))}`)
    const log = logOf(container())
    assert.match(log, /a file was ended: its body took too long to come/)
    assert.doesNotMatch(log, /MaxListenersExceededWarning/, 'no request brings a warning of its own')
    assert.equal(restarts(), already)
  })
}
