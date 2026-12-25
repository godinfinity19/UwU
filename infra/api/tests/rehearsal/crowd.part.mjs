// Many people at once, as no single one of them ever sees the server.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { before, test } from 'node:test'

import { HOMES, ask, container } from './scene.mjs'
import { makeWorkspace } from './workspace.mjs'

const PAGES = [
  '/overview', '/engines', '/workflows', '/workflows/long-to-shorts', '/runs', '/servers',
  '/publishing', '/team', '/billing', '/settings', '/account', '/help',
]
const PEOPLE = 10
const SIDE_BY_SIDE = 40
/** What an answered page may leave behind, in KiB. It was 230 before `app/origin/finished-renders.ts`. */
const LEFT_BEHIND_MAX = 40

let people
before(async () => {
  people = []
  while (people.length < PEOPLE) people.push(await makeWorkspace())
})

/** So many of the dashboard's pages, forty side by side, each whole. */
async function askPages(count) {
  let asked = 0
  const asker = async () => {
    while (asked < count) {
      const turn = asked++
      const headers = { cookie: people[turn % PEOPLE].cookie, accept: 'text/html' }
      const { status, text } = await ask(HOMES.ovh, { path: PAGES[turn % PAGES.length], headers })
      assert.deepEqual([status, text.endsWith('</html>')], [200, true])
    }
  }
  await Promise.all(Array.from({ length: SIDE_BY_SIDE }, asker))
}

/** The heap in use once all garbage is collected, in KiB, asked before the database's connections are let go of. */
const heap = () => {
  const input = readFileSync(new URL('heap.mjs', import.meta.url))
  return Number(execFileSync('docker', ['exec', '--interactive', container(), 'node', '--input-type=module', '-'], { input })) / 1024
}

test('forty pages side by side, for a minute: what was answered is let go of', async (t) => {
  await askPages(2 * SIDE_BY_SIDE)
  const start = heap()
  const count = PAGES.length * SIDE_BY_SIDE
  await askPages(count)
  const kept = (heap() - start) / count
  t.diagnostic(`${kept.toFixed(1)} KiB kept of each of ${count} pages, over ${Math.round(start / 1024)} MiB`)
  assert.ok(kept < LEFT_BEHIND_MAX, `${kept.toFixed(1)} KiB kept of each page`)
})
