// Large bodies on their way in, as more than one part sends them.
import { ENGINE, HOMES, ask, clipPieces } from './scene.mjs'

/** What one request of an upload carries (`STRETCH_MAX_BYTES`). */
export const STRETCH_BYTES = 8 * 1024 * 1024

/** From now on the engine takes this long over each stretch it is brought, and the recogniser over each sound. */
export const slowDown = ({ stretchMs = 0, soundMs = 0 } = {}) =>
  fetch(`${ENGINE}/slow`, { method: 'POST', body: JSON.stringify({ stretchMs, soundMs }) })

/** One stretch of a run's file of so many, and what it was answered. The Worker on this machine now and then cuts one short. */
export async function bring({ run, cookie, address = '198.51.100.9', of = 1 }) {
  const path = `/api/clips/${run}/source?offset=0&total=${of * STRETCH_BYTES}`
  const headers = { cookie, 'cf-connecting-ip': address, 'content-type': 'application/octet-stream', 'content-length': STRETCH_BYTES }
  try {
    return await ask(HOMES.ovh, { path, method: 'POST', headers, body: Buffer.concat([...clipPieces(STRETCH_BYTES)]) })
  } catch ({ code }) {
    return { status: code, headers: {} }
  }
}

/** How often each answer came, for a line of the report. */
export const counted = (answers) =>
  [...new Set(answers)].map((answer) => `${answer} x${answers.filter((one) => one === answer).length}`).join(', ')

export const seconds = (ms) => `${(ms / 1_000).toFixed(1)} s`
