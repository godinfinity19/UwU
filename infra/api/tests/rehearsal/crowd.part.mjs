// Many pages at once: ten people who ask for forty, then one person who asks for more than their share. The first must
// all be served, the second may hold up nobody and nothing else, and neither may cost the server its life.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { before, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { minuteWrites } from './minute.mjs'
import { press } from './product.mjs'
import { HOMES, ask, clipPieces, container, docker, memory, smallCopy } from './scene.mjs'
import { makeWorkspace, waitForFile } from './workspace.mjs'

const PAGES = [
  '/overview', '/engines', '/workflows', '/workflows/long-to-shorts', '/runs', '/servers',
  '/publishing', '/team', '/billing', '/settings', '/account', '/help',
]
const PEOPLE = 10
const SIDE_BY_SIDE = 40
/** What an answered page may leave behind, in KiB. It was 230 before `app/origin/finished-renders.ts`. */
const LEFT_BEHIND_MAX = 40
/** More than one session may have at once and in line together (`app/origin/crowd.ts`). */
const TOO_MANY = 60
const STRETCH = 1024 * 1024

let people
let already
before(async () => {
  people = []
  while (people.length < PEOPLE) people.push(await makeWorkspace())
  already = restarts()
})

const restarts = () => Number(docker('inspect', container(), '--format', '{{.RestartCount}}'))
const seconds = (ms) => `${(ms / 1_000).toFixed(1)} s`
const askPage = ({ cookie }, path, more = {}) => ask(HOMES.ovh, { path, headers: { cookie, accept: 'text/html', ...more } })
const isWhole = ({ status, text }) => status === 200 && text.endsWith('</html>')

/** So many of the dashboard's pages, forty side by side, every one of them served whole. Gives back how long each took. */
async function askPages(count) {
  const took = []
  let asked = 0
  const asker = async () => {
    while (asked < count) {
      const turn = asked++
      const answer = await askPage(people[turn % PEOPLE], PAGES[turn % PAGES.length])
      assert.ok(isWhole(answer), `${answer.status} for ${PAGES[turn % PAGES.length]}`)
      took.push(answer.ms)
    }
  }
  await Promise.all(Array.from({ length: SIDE_BY_SIDE }, asker))
  return took
}

/** The heap in use once all garbage is collected, in KiB, asked before the database's connections are let go of. */
const heap = () => {
  const input = readFileSync(new URL('heap.mjs', import.meta.url))
  return Number(execFileSync('docker', ['exec', '--interactive', container(), 'node', '--input-type=module', '-'], { input })) / 1024
}

test('forty pages side by side, for a minute: all are served, and what was answered is let go of', async (t) => {
  await askPages(2 * SIDE_BY_SIDE)
  const start = heap()
  const count = PAGES.length * SIDE_BY_SIDE
  const took = await askPages(count)
  const kept = (heap() - start) / count
  t.diagnostic(`${kept.toFixed(1)} KiB kept of each of ${count} pages, over ${Math.round(start / 1024)} MiB`)
  t.diagnostic(`none turned away, the longest wait ${seconds(Math.max(...took))}, ${memory().peak} MiB in the container at the most`)
  assert.ok(kept < LEFT_BEHIND_MAX, `${kept.toFixed(1)} KiB kept of each page`)
  assert.equal(restarts(), already)
})

/** Somebody who goes on asking for more pages at once than one person has room for, until told to stop. */
function askForTooMuch(person) {
  const served = []
  let turnedAway = 0
  let isOver = false
  const asker = async () => {
    while (!isOver) {
      const answer = await askPage(person, '/overview')
      if (isWhole(answer)) served.push(answer.ms)
      else {
        assert.equal(answer.status, 503)
        turnedAway += 1
        await wait(1_000)
      }
    }
  }
  const askers = Array.from({ length: TOO_MANY }, asker)
  return async () => {
    isOver = true
    await Promise.all(askers)
    return { served: served.sort((one, other) => one - other), turnedAway }
  }
}

/** What has its own way past the pages, all of it for the very person whose line is full. */
const besidesPages = ({ run, connection, cookie }) => ({
  'a write': async () => {
    const form = { fullName: 'One of a crowd' }
    assert.equal((await press('ovh', { action: 'saveAccount', page: '/account', cookie, form })).ok, true)
  },
  'a clip handed on': async () => {
    const { body } = await ask(HOMES.ovh, { path: `/api/clips/${run}/clip-1-preview.mp4`, headers: { cookie } })
    assert.ok(body.equals(smallCopy()))
  },
  'a file on its way up': async () => {
    await waitForFile(run, STRETCH)
    const headers = { cookie, 'content-type': 'application/octet-stream', 'content-length': STRETCH }
    const path = `/api/clips/${run}/source?offset=0&total=${STRETCH}`
    const { status } = await ask(HOMES.ovh, { path, method: 'POST', headers, body: Buffer.concat([...clipPieces(STRETCH)]) })
    assert.equal(status, 200)
  },
  'the Worker\'s own minute': async () => assert.equal((await minuteWrites(connection)).status, 'connected'),
})

/** The first of several tries that is turned away: now and then a place comes free just as one asks. */
async function untilTurnedAway(person, more) {
  for (let tries = 0; tries < 20; tries += 1) {
    const answer = await askPage(person, '/overview', more)
    if (answer.status !== 200) return answer
  }
  throw new Error('there was room every time')
}

test('one person asks for more than their share: they alone wait, and only for pages', async (t) => {
  const [greedy, other] = people
  const stop = askForTooMuch(greedy)
  await wait(2_000)
  const waited = []
  for (const [what, goesThrough] of Object.entries(besidesPages(greedy))) {
    const started = performance.now()
    await goesThrough()
    t.diagnostic(`${what} took ${seconds(performance.now() - started)}`)
    const page = await askPage(other, '/overview')
    assert.ok(isWhole(page), `somebody else was answered ${page.status}`)
    waited.push(page.ms)
  }
  const refused = { page: await untilTurnedAway(greedy), move: await untilTurnedAway(greedy, { rsc: '1' }) }
  const { served, turnedAway } = await stop()
  const median = served[Math.floor(served.length / 2)]
  t.diagnostic(`${served.length} pages of theirs were served, half of them within ${seconds(median)} and the last after ${seconds(served.at(-1))}`)
  t.diagnostic(`${turnedAway} were turned away; ${memory().peak} MiB in the container at the most`)
  t.diagnostic(`a page of somebody else took ${seconds(Math.max(...waited))} at the most`)
  assert.ok(Math.max(...waited) < median, 'somebody else waited as long as they did')
  for (const { status, headers } of Object.values(refused)) {
    assert.deepEqual([status, headers['retry-after'], headers['cache-control']], [503, '60', 'no-store'])
  }
  assert.match(refused.page.text, /Back in a few minutes/)
  assert.equal(JSON.parse(refused.move.text).error, 'away')
  assert.equal(restarts(), already)
})
