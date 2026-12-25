// The heaviest things the app hands on: a clip of 199 MiB to somebody whose line is slow, its small copy in parts, and a
// customer's own file on its way to their engine. None of them may be held whole, and none may lose a byte.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { before, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { CLIP_BYTES, ENGINE, HOMES, ask, clipPieces, clipSum, container, memory, open, smallCopy } from './scene.mjs'
import { makeWorkspace, waitForFile } from './workspace.mjs'

const MIB = 1024 * 1024
/** A stretch of a brought file (`STRETCH_MAX_BYTES`). */
const STRETCH = 8 * MIB

const engineSays = async (path) => (await fetch(`${ENGINE}${path}`)).json()

let own
before(async () => {
  own = await makeWorkspace()
})
const clip = (name, run = own.run) => ({ path: `/api/clips/${run}/${name}`, headers: { cookie: own.cookie } })

/** What the container holds, looked at twice a second until it is asked for the most it saw, in MiB over the start. */
function watchMemory() {
  const id = container()
  const start = memory(id).held
  let most = start
  const looking = setInterval(() => { most = Math.max(most, memory(id).held) }, 500)
  return () => {
    clearInterval(looking)
    return { start, more: most - start }
  }
}

test('a clip to somebody who stops for twenty seconds and then reads slowly: whole, and never held', async (t) => {
  const watched = watchMemory()
  const { answer } = await open(HOMES.ovh, clip('clip-1.mp4'))
  assert.deepEqual([answer.statusCode, answer.headers['content-type']], [200, 'video/mp4'])
  const sum = createHash('sha256')
  let read = 0
  let hasStopped = false
  for await (const piece of answer) {
    sum.update(piece)
    read += piece.length
    if (!hasStopped && read > 16 * MIB) {
      hasStopped = true
      await wait(20_000)
    }
    // about ten MiB a second
    if (read % MIB < piece.length) await wait(100)
  }
  const { start, more } = watched()
  t.diagnostic(`held ${start} MiB before and ${more} MiB more at the most`)
  assert.deepEqual([read, sum.digest('hex')], [CLIP_BYTES, clipSum(CLIP_BYTES)])
  assert.ok(more < 64, `${more} MiB more were held`)
})

test('somebody who leaves in the middle of a clip: the engine is let go of too', async () => {
  const { answer } = await open(HOMES.ovh, clip('clip-2.mp4'))
  for await (const piece of answer) if (piece.length > 0) break
  answer.destroy()
  await wait(3_000)
  const [asked] = (await engineSays('/given')).filter(({ name }) => name === 'clip-2.mp4')
  assert.equal(asked?.toItsEnd, false)
})

test('a small copy, whole and in the parts a player asks for: the same through both homes', async (t) => {
  const file = smallCopy()
  const last = file.length - 1
  const parts = {
    whole: { status: 200, from: 0, to: last },
    'bytes=0-1': { status: 206, from: 0, to: 1 },
    'bytes=5000000-5999999': { status: 206, from: 5_000_000, to: 5_999_999 },
    [`bytes=${last - 99}-`]: { status: 206, from: last - 99, to: last },
  }
  for (const [range, { status, from, to }] of Object.entries(parts)) {
    for (const [home, where] of Object.entries(HOMES)) {
      await t.test(`${range}, ${home}`, async () => {
        const { path, headers } = clip('clip-1-preview.mp4')
        const answer = await ask(where, { path, headers: range === 'whole' ? headers : { ...headers, range } })
        // no length in either home: Next takes away the one a route says (its send-response.js), and a player goes by the range
        assert.deepEqual([answer.status, answer.headers['content-length'], answer.headers['accept-ranges']], [status, undefined, 'bytes'])
        assert.equal(answer.headers['content-range'], status === 206 ? `bytes ${from}-${to}/${file.length}` : undefined)
        assert.ok(answer.body.equals(file.subarray(from, to + 1)), 'its bytes are not the file\'s')
      })
    }
  }
  await t.test('a part past its end is refused', async () => {
    const { path, headers } = clip('clip-1-preview.mp4')
    assert.equal((await ask(HOMES.ovh, { path, headers: { ...headers, range: `bytes=${file.length}-` } })).status, 416)
  })
})

test('a file somebody brings to their run, a stretch after another: whole at the engine', async (t) => {
  const file = Buffer.concat([...clipPieces(2 * STRETCH + 5 * MIB)])
  await waitForFile(own.run, file.length)
  const watched = watchMemory()
  for (let offset = 0; offset < file.length; offset += STRETCH) {
    const { path, headers } = clip('source')
    const answer = await ask(HOMES.ovh, {
      path: `${path}?offset=${offset}&total=${file.length}`,
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/octet-stream', 'content-length': Math.min(STRETCH, file.length - offset) },
      body: file.subarray(offset, offset + STRETCH),
    })
    const received = Math.min(offset + STRETCH, file.length)
    assert.deepEqual([answer.status, JSON.parse(answer.text || 'null')], [200, { received, total: file.length, complete: received === file.length }])
  }
  const { start, more } = watched()
  t.diagnostic(`held ${start} MiB before and ${more} MiB more at the most`)
  assert.equal(await engineSays('/brought/42'), createHash('sha256').update(file).digest('hex'))
})
