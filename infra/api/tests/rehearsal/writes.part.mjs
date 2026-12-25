// Many large bodies at once, which the app takes into memory before it judges who sent them. Three hundred from one
// address may cost the server neither its life nor the clip beside them; nor may files for an engine that takes its time,
// since the app holds a stretch until its engine has taken it. Slow senders who fill every place there is
// (`app/origin/crowd.ts`) may hold up nobody who signs in or presses something, and may not keep those places.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import { after, before, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { makePerson, signIn } from './people.mjs'
import { idOf, press } from './product.mjs'
import { CLIP_BYTES, DASHBOARD, ENGINE, HOMES, ask, clipPieces, clipSum, container, docker, logOf, memory, open } from './scene.mjs'
import { makeWorkspace, waitForFile } from './workspace.mjs'

const MANY = 300
/** Just under the two megabytes a server action may carry. */
const ACTION_BYTES = 1950 * 1024
/** What one request of an upload carries. */
const STRETCH_BYTES = 8 * 1024 * 1024
const STANDING_MS = 10_000
const LAST_BYTES = 64
/** Every place there is for a large body, and how many send from each of two addresses: twice what each may have. */
const PLACES = 16
const FROM_EACH = 16
/** A place is waited for this long, and a body that has one comes whole within three minutes. */
const WAIT_MS = 20_000
const BODY_MS = 180_000

/** From now on the engine takes this long over each stretch it is brought. */
const tellEngine = (ms) => fetch(`${ENGINE}/slow`, { method: 'POST', body: String(ms) })

let own
before(async () => (own = await makeWorkspace()))
after(() => tellEngine(0))

const restarts = () => Number(docker('inspect', container(), '--format', '{{.RestartCount}}'))
const seconds = (ms) => `${(ms / 1_000).toFixed(1)} s`

/** What a large write is answered: all of it goes at once but for its last bytes, which `last` hands over in its time. */
async function send({ path, address, bytes, last, headers = {} }) {
  const body = Readable.from((async function* () {
    yield Buffer.concat([Buffer.from('["')], bytes - LAST_BYTES).fill('x', 2)
    yield* last()
  })())
  const said = { 'content-length': bytes, 'cf-connecting-ip': address, origin: `https://${DASHBOARD}`, ...headers }
  try {
    const { answer } = await open(HOMES.ovh, { path, method: 'POST', headers: said, body })
    answer.resume()
    return answer.statusCode
  } catch ({ code }) {
    return code
  }
}

/** Never silent, and never done: a byte every twenty seconds. */
async function* dripping() {
  for (;;) {
    await wait(20_000, null, { ref: false })
    yield 'x'
  }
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

/** The most the container held until `over`, in MiB. */
async function mostHeld(over) {
  let most = 0
  let isOver = false
  void over.finally(() => (isOver = true))
  while (!isOver) {
    most = Math.max(most, memory().held)
    await wait(500)
  }
  return most
}

const counted = (words) => JSON.stringify(Object.fromEntries([...new Set(words)].map((word) => [word, words.filter((one) => one === word).length])))

test('three hundred large writes at once from one address: the server lives, and a clip beside them ends whole', async (t) => {
  const already = restarts()
  let isSlow = true
  const clip = readClip(() => isSlow)
  for (const [path, headers] of [
    ['/login', { 'next-action': idOf('loginAction'), 'content-type': 'text/plain;charset=UTF-8', accept: 'text/x-component' }],
    ['/api/health', {}],
    ['/api/nothing-here', {}],
  ]) {
    const standing = wait(STANDING_MS)
    const last = async function* () {
      await standing
      yield '"]'.padStart(LAST_BYTES, 'x')
    }
    const sent = Promise.all(Array.from({ length: MANY }, () => send({ path, headers, last, address: '198.51.100.77', bytes: ACTION_BYTES })))
    const most = await mostHeld(sent)
    const answers = await sent
    t.diagnostic(`${path}: ${most} MiB held at the most, answered ${counted(answers)}`)
    assert.equal(restarts(), already, `the server ended under ${path}`)
    assert.ok(answers.some((status) => status !== 503), 'some of them were heard')
  }
  isSlow = false
  assert.ok(await clip, 'the clip came whole')
})

/** One stretch of a file to a run, and what it was answered. The Worker on this machine now and then cuts one short. */
const bring = async ({ run, cookie, address = '198.51.100.9', of = 1 }) => {
  const path = `/api/clips/${run}/source?offset=0&total=${of * STRETCH_BYTES}`
  const headers = { cookie, 'cf-connecting-ip': address, 'content-type': 'application/octet-stream', 'content-length': STRETCH_BYTES }
  try {
    return await ask(HOMES.ovh, { path, method: 'POST', headers, body: Buffer.concat([...clipPieces(STRETCH_BYTES)]) })
  } catch ({ code }) {
    return { status: code, headers: {} }
  }
}

test('files for an engine that takes its time: no more of them stand in the app than there are places', async (t) => {
  const already = restarts()
  const people = []
  while (people.length < 4) people.push({ ...(await makeWorkspace()), address: `198.51.100.${1 + (people.length % 2)}`, of: 100 })
  for (const { run, of } of people) await waitForFile(run, of * STRETCH_BYTES)
  await tellEngine(50_000)
  const until = performance.now() + 70_000
  const answers = []
  const bringer = async (person) => {
    while (performance.now() < until) {
      const { status } = await bring(person)
      answers.push(status)
      if (status !== 200) await wait(1_000)
    }
  }
  const all = Promise.all(people.flatMap((person) => Array.from({ length: 10 }, () => bringer(person))))
  const most = await mostHeld(all)
  await tellEngine(0)
  t.diagnostic(`${most} MiB held at the most, answered ${counted(answers)}`)
  assert.equal(restarts(), already)
  assert.ok(answers.includes(200), 'what had a place was taken in')
})

test('slow senders of large bodies who fill every place: they hold up no sign-in and no press, and are ended', async (t) => {
  const already = restarts()
  const [person, uploader] = [await makePerson(), await makeWorkspace()]
  await waitForFile(uploader.run, STRETCH_BYTES)
  const started = performance.now()
  for (let i = 0; i < 2 * FROM_EACH; i += 1) {
    void send({ path: '/api/nothing-here', address: `198.51.100.${1 + (i % 2)}`, bytes: STRETCH_BYTES, last: dripping })
  }
  await wait(5_000)
  t.diagnostic(`${memory().held} MiB held with ${PLACES} bodies of ${STRETCH_BYTES / 1024 / 1024} MiB in it, and as many in line`)

  for (const [what, goesThrough] of Object.entries({
    'a sign-in': () => signIn('ovh', person),
    'a press': () => press('ovh', { action: 'saveAccount', page: '/account', cookie: uploader.cookie, form: { fullName: 'Beside slow ones' } }),
  })) {
    const from = performance.now()
    await goesThrough()
    const took = performance.now() - from
    t.diagnostic(`${what} took ${seconds(took)}`)
    assert.ok(took < WAIT_MS / 2, `${what} waited`)
  }

  const first = await bring(uploader)
  assert.deepEqual([first.status, first.headers['retry-after']], [503, '60'], 'a large one is told to come back')
  while ((await bring(uploader)).status !== 200) assert.ok(performance.now() - started < BODY_MS + WAIT_MS, 'the slow ones keep their places')
  const letIn = performance.now() - started
  t.diagnostic(`a large one was let in after ${seconds(letIn)}, once the slow ones had been ended`)
  assert.ok(letIn >= BODY_MS, 'they had their three minutes')
  const log = logOf(container())
  assert.match(log, /a write was ended: its body took too long to come/)
  assert.doesNotMatch(log, /MaxListenersExceededWarning/, 'no request brings a warning of its own')
  assert.equal(restarts(), already)
})
