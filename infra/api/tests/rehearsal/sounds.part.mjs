// The most that comes to the app at one moment, and what the container holds of it. First what honest use brings: the
// thirty-six sounds of six hours of video, which its workflow sends all at once and never again, beside sixteen stretches
// of files whose engine takes its time; none may be lost. Then every room of the front (`app/origin/rooms.ts`) at its
// fullest. Whoever signs in meanwhile waits for nobody. The local Worker has no ear, so the app is told to ask the scene's
// (edge.mjs), and put back afterwards. It takes about seven minutes.
import assert from 'node:assert/strict'
import { createCipheriv, createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { bring, counted, seconds, slowDown, statusOf, STRETCH_BYTES } from './bodies.mjs'
import { sumOf } from './edge.mjs'
import { ENGINE, HOMES, ask, memory, restarts, swap, watchMemory } from './scene.mjs'
import { makeWorkspace, waitForFile } from './workspace.mjs'

/** Six hours of video. */
const PIECES = 36
/** Ten minutes of sound and two seconds of each neighbour's at 32 kbit/s (`addons/media/uwu_media/clips/hear.py`). */
const SOUND_BYTES = 2_416_000
/** What a piece took to be heard on a usual day (ISSUES `CL-292`); its engine gives up after five minutes. */
const HEARS_MS = 47_000
/** So the stretches stand in the app for as long as the sounds do. */
const TAKES_MS = 45_000
const PEOPLE = 7
/** Each sends a file in as many tabs. */
const TABS = 4
/** Just under the two megabytes a server action may carry. */
const WRITE_BYTES = 1950 * 1024
/** Whoever waits longer than this was held up by them: a place of theirs is free after forty-five seconds. */
const AT_ONCE_MS = 10_000

const { REHEARSAL_DIR: WORK } = process.env
const SETTINGS = `${WORK}/api/settings.env`
const settings = readFileSync(SETTINGS)

/** A run's pass (`app/src/lib/engine-model/pass.ts`), sealed as the product seals what it keeps. */
function passOf({ person, connection }) {
  const key = Buffer.from(readFileSync(`${WORK}/vault-key`, 'utf8'), 'base64')
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const said = JSON.stringify({ v: 1, org: person.org, connection, id: randomUUID(), exp: Date.now() + 3_600_000 })
  const data = Buffer.concat([cipher.update(said), cipher.final()])
  const parts = [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64url'))
  return ['v2', createHash('sha256').update(key).digest('hex').slice(0, 8), ...parts].join('.')
}

/** The pieces of one video, all from its engine's address. */
function piecesOf({ address, ...own }, count = PIECES) {
  const pass = passOf(own)
  return Array.from({ length: count }, (_, i) => ({ address, pass, n: i + 1 }))
}

/** One piece as the workflow's node sends it, and whether it was heard as what it is. */
async function hear(home, { address, pass, n, bytes = SOUND_BYTES, signal }) {
  const sound = Buffer.alloc(bytes, n)
  sound.write('ID3', 'latin1')
  const form = new FormData()
  for (const [name, value] of Object.entries({ pass, shape: 'words', n: String(n) })) form.append(name, value)
  form.append('sound', new Blob([sound]), `chunk-${n}.mp3`)
  const sent = new Response(form)
  const body = Buffer.from(await sent.arrayBuffer())
  const headers = { 'content-type': sent.headers.get('content-type'), 'content-length': body.length, 'cf-connecting-ip': address }
  const { status, text } = await ask(HOMES[home], { path: '/api/engine-model', method: 'POST', headers, body, signal })
  const said = JSON.parse(text)
  return said.words ? `${status} ${said.n === n && said.words[0].w === sumOf(sound)}` : `${status} ${said.refused ?? said.error}`
}

const stretchesOf = (people) => people.flatMap((person) => Array.from({ length: TABS }, () => bring(person)))

/** A large write nobody asked for, one of many from a few addresses and sessions; a few come each second. */
async function write(i) {
  await wait((i % 10) * 1_500)
  const headers = { 'content-length': WRITE_BYTES, 'cf-connecting-ip': `203.0.113.${100 + (i % 5)}`, cookie: `sb-made-up-auth-token=base64-${i % 25}` }
  return statusOf(ask(HOMES.ovh, { path: '/api/nothing-here', method: 'POST', headers, body: Buffer.alloc(WRITE_BYTES) }))
}

/** Asks for a page and for the health again and again until `over`; how long each of them took, the quickest first. */
async function timesBeside(over) {
  let isOver = false
  void over.finally(() => (isOver = true))
  const times = { '/login': [], '/api/health': [] }
  while (!isOver) {
    for (const [path, took] of Object.entries(times)) {
      const { status, ms } = await ask(HOMES.ovh, { path })
      assert.equal(status, 200, path)
      took.push(ms)
    }
    await wait(250)
  }
  for (const took of Object.values(times)) took.sort((a, b) => a - b)
  return times
}

/** What everything under way at once was answered, and that the container and whoever asked beside it came through. */
async function allOf(t, sent) {
  const already = restarts()
  const watched = watchMemory()
  const started = performance.now()
  const over = Promise.all(Object.values(sent).map((answers) => Promise.all(answers)))
  const beside = await timesBeside(over)
  const { start, most } = watched()
  const answers = Object.fromEntries(Object.entries(await over).map(([i, said]) => [Object.keys(sent)[i], said]))

  t.diagnostic(`${start} MiB held before, ${most} at the most; ${memory().peak} with the files it read`)
  for (const [what, said] of Object.entries(answers)) t.diagnostic(`the ${what} were answered ${counted(said)}`)
  t.diagnostic(`all were over after ${seconds(performance.now() - started)}`)
  for (const [path, times] of Object.entries(beside)) {
    t.diagnostic(`${path}, asked ${times.length} times meanwhile: half within ${times[times.length >> 1]} ms, the slowest ${seconds(times.at(-1))}`)
    assert.ok(times.at(-1) < AT_ONCE_MS, `${path} waited`)
  }
  assert.equal(restarts(), already)
  return answers
}

let people
before(async () => {
  people = []
  while (people.length < PEOPLE) people.push({ ...(await makeWorkspace()), address: `198.51.100.${1 + people.length}`, of: 100 })
  for (const { run, of } of people) await waitForFile(run, of * STRETCH_BYTES)
  writeFileSync(SETTINGS, `${settings}APP_URL=${ENGINE}\n`)
  await swap()
  await slowDown({ stretchMs: TAKES_MS, soundMs: HEARS_MS })
})
after(async () => {
  await slowDown()
  writeFileSync(SETTINGS, settings)
  await swap()
})

test('six hours of sound beside sixteen stretches of files: all are heard and taken in', async (t) => {
  const [runner, ...others] = people
  const sent = { sounds: piecesOf(runner).map((piece) => hear('ovh', piece)), stretches: stretchesOf(others.slice(0, 4)) }
  const { sounds, stretches } = await allOf(t, sent)
  assert.deepEqual(sounds, Array(PIECES).fill('200 true'))
  assert.deepEqual(stretches, Array(4 * TABS).fill(200))
})

test('every room of the front full at once: the container lives, and no sound of eighty is lost', async (t) => {
  const pieces = [27, 27, 26].flatMap((count, i) => piecesOf(people[i], count))
  const writes = Array.from({ length: 200 }, (_, i) => write(i))
  const { sounds } = await allOf(t, { sounds: pieces.map((piece) => hear('ovh', piece)), stretches: stretchesOf(people), writes })
  assert.deepEqual(sounds, Array(80).fill('200 true'))
})

test('the Worker turns none of six hours away at its gateway either', async () => {
  const [answered, leave] = [[], new AbortController()]
  for (const piece of piecesOf(people[1])) {
    hear('worker', { ...piece, bytes: 4_096, signal: leave.signal }).then((answer) => answered.push(answer), () => {})
  }
  // no model answers it on this machine, and it goes on asking one for minutes: whoever has an answer by now was turned away
  await wait(20_000)
  leave.abort()
  assert.deepEqual(answered, [])
})
