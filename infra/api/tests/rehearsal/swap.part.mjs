// One copy of the app put in the place of another while people use it; and the container stopped by hand, started again,
// and its process killed.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { before, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'

import { database } from './people.mjs'
import { press } from './product.mjs'
import { CLIP_BYTES, HOMES, SITE, ask, clipSum, container, docker, open } from './scene.mjs'
import { makeWorkspace } from './workspace.mjs'

const swap = () => promisify(execFile)(`${process.env.REHEARSAL_DIR}/api/install.sh`, ['--again'])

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
  const asking = Object.entries(lanes).flatMap(([expected, lane]) => lane.map((askOnce) => ({ expected, stop: keepAsking(askOnce) })))
  await wait(1_000)
  await swap()
  await wait(1_000)
  for (const { expected, stop } of asking) {
    const answers = await stop()
    assert.deepEqual(answers.filter(({ answer }) => String(answer) !== expected), [])
    t.diagnostic(`${answers.length} asked, the slowest answered in ${Math.round(Math.max(...answers.map(({ ms }) => ms)))} ms`)
    if (expected === 'true') {
      const [{ full_name: kept }] = await database(`/rest/v1/profiles?id=eq.${own.person.id}&select=full_name`)
      assert.equal(kept, `Name ${answers.length}`)
    }
  }
  assert.notEqual(container(), first)
})

test('a clip begun before a swap goes on to its end on the copy it began on', async () => {
  const { answer } = await open(HOMES.ovh, { path: `/api/clips/${own.run}/clip-3.mp4`, headers: { cookie: own.cookie } })
  const sum = createHash('sha256')
  let read = 0
  let isRead = false
  const reading = (async () => {
    for await (const piece of answer) {
      sum.update(piece)
      read += piece.length
      // about twenty seconds for the whole of it
      if (read % (1024 * 1024) < piece.length) await wait(100)
    }
    isRead = true
  })()
  await swap()
  assert.equal(isRead, true, 'the old copy was gone before the clip had ended')
  await reading
  assert.deepEqual([read, sum.digest('hex')], [CLIP_BYTES, clipSum(CLIP_BYTES)])
})

/** Seconds until our server answers for itself again. */
async function secondsUntilItAnswers() {
  const started = performance.now()
  for (;;) {
    const { status, text } = await ask(HOMES.ovh, { path: '/api/health' })
    if (status === 200 && JSON.parse(text).servedBy === 'ovh') return ((performance.now() - started) / 1_000).toFixed(1)
    assert.ok(performance.now() - started < 90_000, 'it never answered again')
    await wait(100)
  }
}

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
  process.kill(Number(docker('inspect', id, '--format', '{{.State.Pid}}')), 'SIGKILL')
  await wait(50)
  t.diagnostic(`it answered ${await secondsUntilItAnswers()} s later`)
  assert.deepEqual([container(), restarts()], [id, already + 1])
})
