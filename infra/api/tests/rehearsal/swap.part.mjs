// One copy of the app put in the place of another while people use it, and the line dropped in the middle of that; and the
// container stopped by hand, started again, and its process killed.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { before, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'

import { database } from './people.mjs'
import { press } from './product.mjs'
import { CLIP_BYTES, HOMES, SITE, ask, clipSum, container, containers, docker, lastWordOf, open, secondsUntilItAnswers } from './scene.mjs'
import { makeWorkspace } from './workspace.mjs'

const INSTALL = `${process.env.REHEARSAL_DIR}/api/install.sh`
const DOOR = `${process.env.REHEARSAL_PROJECT}-door`
const swap = () => promisify(execFile)(INSTALL, ['--again'])

let own
before(async () => {
  own = await makeWorkspace()
})

/** Asks one thing after another until it is told to stop; gives back how each was answered. */
function keepAsking(askOnce) {
  let isOver = false
  const answers = []
  const asking = (async () => {
    for (let times = 1; !isOver; times += 1) {
      const started = performance.now()
      const answer = await askOnce(times).catch((error) => `failed: ${error.message}`)
      answers.push({ answer, ms: performance.now() - started })
      await wait(50)
    }
  })()
  return async () => {
    isOver = true
    await asking
    return answers
  }
}

test('a swap while people ask all the time: each of them is answered, and nothing they wrote is lost', async (t) => {
  const page = (path, headers) => async () => (await ask(HOMES.ovh, { path, headers })).status
  const rename = async (times) => {
    const said = await press('ovh', { action: 'saveAccount', page: '/account', cookie: own.cookie, form: { fullName: `Name ${times}` } })
    return said.ok
  }
  const lanes = { 200: [page('/login'), page('/overview', { cookie: own.cookie })], true: [rename] }
  const first = container()
  const from = Date.now()
  const asking = Object.entries(lanes).flatMap(([expected, lane]) => lane.map((askOnce) => ({ expected, stop: keepAsking(askOnce) })))
  await wait(1_000)
  await swap()
  await wait(1_000)
  for (const { expected, stop } of asking) {
    const answers = await stop()
    assert.deepEqual(answers.filter(({ answer }) => String(answer) !== expected), [])
    t.diagnostic(`${answers.length} asked, the slowest answered in ${Math.round(Math.max(...answers.map(({ ms }) => ms)))} ms`)
    if (expected === 'true') {
      const [{ full_name: kept }] = await database(`/rest/v1/profiles?user_id=eq.${own.person.id}&select=full_name`)
      assert.equal(kept, `Name ${answers.length}`)
    }
  }
  assert.notEqual(container(), first)
  assert.deepEqual(happenedTo(container(), from), ['healthy', 'at the door'])
})

/** What Docker says of a container since then, in order: when it first answered, and when it could first be asked. */
function happenedTo(id, from) {
  const format = '{{.Type}} {{.Action}} {{.Actor.Attributes.name}} {{.Actor.ID}} {{.Actor.Attributes.container}}'
  const lines = docker('events', '--since', String(from / 1_000), '--until', String(Date.now() / 1_000), '--format', format).split('\n')
  const known = { 'container health_status: healthy': 'healthy', [`network connect ${DOOR}`]: 'at the door' }
  const seen = lines.filter((line) => line.includes(id)).map((line) => known[Object.keys(known).find((start) => line.startsWith(start))])
  return [...new Set(seen.filter(Boolean))]
}

test('the line drops while the new copy is being waited for: only the old one is left, and it answers throughout', async (t) => {
  const old = container()
  const asking = keepAsking(async () => (await ask(HOMES.ovh, { path: '/login' })).status)
  const line = spawn(INSTALL, ['--again'], { detached: true, stdio: 'ignore' })
  while (containers().length < 2) await wait(50)
  process.kill(-line.pid, 'SIGHUP')
  assert.deepEqual(await once(line, 'exit'), [129, null])
  assert.deepEqual(containers(), [old])
  const answers = await asking()
  assert.deepEqual(answers.filter(({ answer }) => answer !== 200), [])
  t.diagnostic(`${answers.length} asked`)
})

test('a clip begun before a swap goes on to its end on the copy it began on', async (t) => {
  const old = container()
  const { answer } = await open(HOMES.ovh, { path: `/api/clips/${own.run}/clip-3.mp4`, headers: { cookie: own.cookie } })
  const sum = createHash('sha256')
  let read = 0
  const reading = (async () => {
    for await (const piece of answer) {
      sum.update(piece)
      read += piece.length
      // about twenty seconds for the whole of it
      if (read % (1024 * 1024) < piece.length) await wait(100)
    }
  })()
  await swap()
  t.diagnostic(`${Math.round(read / 1024 / 1024)} MiB had arrived when the old copy ended`)
  assert.equal(lastWordOf(old), 'uwu-app: stopped')
  await reading
  assert.deepEqual([read, sum.digest('hex')], [CLIP_BYTES, clipSum(CLIP_BYTES)])
})

test('somebody left a clip in the middle: the old copy does not wait for them', async (t) => {
  const { answer } = await open(HOMES.ovh, { path: `/api/clips/${own.run}/clip-3.mp4`, headers: { cookie: own.cookie } })
  for await (const piece of answer) if (piece.length > 0) break
  answer.destroy()
  await wait(1_000)
  const old = container()
  const started = performance.now()
  await swap()
  t.diagnostic(`swapped in ${Math.round((performance.now() - started) / 1_000)} s`)
  assert.ok(performance.now() - started < 60_000)
  assert.equal(lastWordOf(old), 'uwu-app: stopped')
})

test('while it is stopped each asker is told when to come back, and the public site stands', async (t) => {
  const id = container()
  docker('stop', id)
  const { cookie } = own
  const page = await ask(HOMES.ovh, { path: '/overview', headers: { cookie, accept: 'text/html' } })
  assert.deepEqual([page.status, page.headers['content-type'], page.headers['retry-after']], [503, 'text/html; charset=utf-8', '60'])
  assert.match(page.text, /back in a few minutes/i)
  const program = await ask(HOMES.ovh, { path: `/api/clips/${own.run}`, headers: { cookie } })
  assert.deepEqual([program.status, program.headers['retry-after'], JSON.parse(program.text).error], [503, '60', 'away'])
  await assert.rejects(press('ovh', { action: 'saveAccount', page: '/account', cookie, form: { fullName: 'Lost' } }), /answered 503: Back in a few minutes/i)
  assert.equal((await ask(HOMES.ovh, { host: SITE, path: '/' })).status, 200)

  docker('start', id)
  t.diagnostic(`it answered ${await secondsUntilItAnswers()} s after it was started`)
})

test('its process killed: Docker starts it again by itself', async (t) => {
  const id = container()
  const restarts = () => Number(docker('inspect', id, '--format', '{{.RestartCount}}'))
  const already = restarts()
  docker('exec', id, 'sh', '-c', 'kill -KILL "$(cat /tmp/uwu-app.pid)"')
  await wait(50)
  t.diagnostic(`it answered ${await secondsUntilItAnswers()} s later`)
  assert.deepEqual([container(), restarts()], [id, already + 1])
})
