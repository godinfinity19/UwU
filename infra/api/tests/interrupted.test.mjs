// Run with `npm run deploy:test` (app/). What is left on the server when install.sh is ended in the middle: by Ctrl-C, by
// a signal, by the line of whoever typed it dropping. Two copies that both serve is the one thing it must never leave.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { pack, server } from './stand-in-server.mjs'
import { read } from './stand-ins.mjs'

const ONE = 'a1'.repeat(20)
const TWO = 'b2'.repeat(20)
const SIGNALS = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 }

/** A server where one release runs and the next is being put in its place. */
function midSwap(t, change) {
  const at = server(t)
  at.install(pack(at.work, ONE))
  at.set(change)
  return { at, next: pack(at.work, TWO) }
}
const points = (at) => read(at.home, 'release.env')

for (const [signal, status] of Object.entries(SIGNALS)) {
  for (const moment of ['compose up', 'inspect', 'exec']) {
    test(`${signal} at \`${moment}\`: the new one is taken away and the old one serves on`, async (t) => {
      const { at, next } = midSwap(t, { drops: [{ at: moment, signal }] })
      assert.equal((await at.installOnALine(next)).status, status)
      assert.deepEqual(at.containers().map(({ id, running }) => [id, running]), [['c1', true]])
      assert.deepEqual(at.journal().slice(2), ['up b2b2', 'rm c2'])
      assert.equal(points(at), `UWU_RELEASE=${at.folderOf(ONE)}\n`)
    })
  }

  test(`${signal} once more while the new one is being taken away: it goes all the same`, async (t) => {
    const { at, next } = midSwap(t, { drops: [{ at: 'inspect', signal }, { at: 'compose ps', signal }] })
    assert.equal((await at.installOnALine(next)).status, status)
    assert.deepEqual(at.containers().map(({ id }) => id), ['c1'])
  })

  for (const moment of ['network connect', 'stop']) {
    test(`${signal} at \`${moment}\`: it is accepted, so the old one is stopped all the same`, async (t) => {
      const { at, next } = midSwap(t, { drops: [{ at: moment, signal }] })
      const { status, said } = await at.installOnALine(next)
      assert.equal(status, 0, said)
      assert.deepEqual(at.running(), ['c2'])
      assert.equal(points(at), `UWU_RELEASE=${at.folderOf(TWO)}\n`)
    })
  }
}

test('ended by its number alone, it does not first wait out a release that never answers', async (t) => {
  const { at, next } = midSwap(t, { releases: { [TWO]: { state: 'running starting 0' } } })
  const line = at.installOnALine(next)
  while (at.running().length < 2) await wait(20)
  const from = performance.now()
  process.kill(line.pid, 'SIGTERM')
  assert.equal((await line).status, 143)
  assert.ok(performance.now() - from < 3_000)
  assert.deepEqual(at.running(), ['c1'])
})

test('nobody reads any more what it says: it goes on to its end', async (t) => {
  const { at, next } = midSwap(t, {})
  assert.equal((await at.installOnALine(next, false)).status, 0)
  assert.deepEqual(at.running(), ['c2'])
  assert.equal(points(at), `UWU_RELEASE=${at.folderOf(TWO)}\n`)
})
