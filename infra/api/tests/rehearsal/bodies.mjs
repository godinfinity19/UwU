// Large bodies on their way in, as more than one part sends them, and whoever asks for a page beside them.
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'

import { ENGINE, HOMES, ask, clipPieces } from './scene.mjs'

/** What one request of an upload carries (`STRETCH_MAX_BYTES`). */
export const STRETCH_BYTES = 8 * 1024 * 1024

/** From now on the engine takes this long over each stretch it is brought, and the recogniser over each sound. */
export const slowDown = ({ stretchMs = 0, soundMs = 0 } = {}) =>
  fetch(`${ENGINE}/slow`, { method: 'POST', body: JSON.stringify({ stretchMs, soundMs }) })

/** What was answered, or how the connection broke: the Worker on this machine now and then cuts a large body short. */
export const statusOf = (asked) => asked.then(({ status }) => status, ({ code }) => code)

/** One stretch of a run's file of so many, and what it was answered. */
export function bring({ run, cookie, address = '198.51.100.9', of = 1 }) {
  const path = `/api/clips/${run}/source?offset=0&total=${of * STRETCH_BYTES}`
  const headers = { cookie, 'cf-connecting-ip': address, 'content-type': 'application/octet-stream', 'content-length': STRETCH_BYTES }
  return statusOf(ask(HOMES.ovh, { path, method: 'POST', headers, body: Buffer.concat([...clipPieces(STRETCH_BYTES)]) }))
}

/** How often each answer came, for a line of the report. */
export const counted = (answers) =>
  [...new Set(answers)].map((answer) => `${answer} x${answers.filter((one) => one === answer).length}`).join(', ')

export const seconds = (ms) => `${(ms / 1_000).toFixed(1)} s`

/** Asks for a page and for the health again and again until `over`; how long each of them took, the quickest first. */
export async function timesBeside(over) {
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
