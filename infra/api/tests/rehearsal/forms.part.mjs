// Forms that cost more to take apart than to send (`app/src/lib/engine-model/form.ts`), from somebody without a pass, as
// many a minute as one address may send. Every page is drawn on the thread that would do it, and may not wait for them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { counted, statusOf, timesBeside } from './bodies.mjs'
import { HOMES, ask } from './scene.mjs'

/** What one address may ask of the model's gateway (`KNOCKS_A_MINUTE`), and a little under the most of one ask. */
const A_MINUTE = 120
const FORM_BYTES = 4.4 * 1024 * 1024
const FOR_MS = 30_000
/**
 * A page beside them takes this much longer than without them, at the most: half of them, and the slowest. The dearest of
 * these forms, taken apart, holds the thread longer than the second, and two come a second.
 */
const HALF_MS = 50
const SLOWEST_MS = 300

const filled = (piece) => piece.repeat(Math.floor(FORM_BYTES / piece.length))
const MULTIPART = 'multipart/form-data; boundary=b'
const part = (head) => `--b\r\nContent-Disposition: form-data; name="a"${head}\r\n\r\n\r\n`
// looked for in a body of its own letter, this costs its length times the body's: seconds for one form
const LONG = `x${'-'.repeat(3_999)}`
const FORMS = {
  'of empty fields': { type: 'application/x-www-form-urlencoded', body: filled('&a') },
  'of empty parts': { type: MULTIPART, body: `${filled(part(''))}--b--\r\n` },
  'of one part with a head of many lines': { type: MULTIPART, body: `${part(`\r\n${filled('a:\r\n')}b:`)}--b--\r\n` },
  'with a boundary of any length': { type: `multipart/form-data; boundary=${LONG}`, body: `--${LONG}\r\n\r\n${filled('-')}` },
}

const middleOf = (times) => times[times.length >> 1]
const saidOf = (times) => `half within ${middleOf(times)} ms, the slowest ${times.at(-1)} ms`

let quiet
test('a page is drawn as quickly as this machine lets it', async (t) => {
  quiet = (await timesBeside(wait(FOR_MS / 2)))['/login']
  t.diagnostic(`/login by itself: ${saidOf(quiet)}`)
})

for (const [i, [what, { type, body }]] of Object.entries(FORMS).entries()) {
  test(`forms ${what} hold up nobody's page`, async (t) => {
    const headers = { 'content-type': type, 'content-length': body.length, 'cf-connecting-ip': `198.51.100.${200 + i}` }
    const sent = Array.from({ length: (A_MINUTE * FOR_MS) / 60_000 }, async (_, n) => {
      await wait((n * 60_000) / A_MINUTE)
      return statusOf(ask(HOMES.ovh, { path: '/api/engine-model', method: 'POST', headers, body }))
    })
    const beside = (await timesBeside(Promise.all(sent)))['/login']
    const answers = await Promise.all(sent)
    t.diagnostic(`/login beside them: ${saidOf(beside)}; they were answered ${counted(answers)}`)
    // a form taken apart is refused for its missing pass; a Worker on this machine now and then cuts a large body short
    const statuses = answers.filter((answer) => typeof answer === 'number')
    assert.ok(statuses.length > answers.length / 2, 'most of them were answered')
    assert.deepEqual([...new Set(statuses)], [400], 'refused as no form of ours')
    assert.ok(middleOf(beside) < middleOf(quiet) + HALF_MS, 'half of them')
    assert.ok(beside.at(-1) < quiet.at(-1) + SLOWEST_MS, 'the slowest')
  })
}
