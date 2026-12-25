// Answers that take longer than whoever stands between would wait: Cloudflare for one to begin (125 seconds, played here
// by the tunnel's stand-in), and Node's own fetch for one it asked for (300). The app is a stand-in of a few lines that
// waits, breaks and works on as it is told; the front, the tunnel and the Worker are the real scene's.
//
// The tests run beside each other, since all they do is wait: about five and a half minutes.
//
// Whoever leaves here leaves the tunnel, where the Worker stood: `wrangler dev` keeps a request of its own open for one
// that was left, and goes on waiting.
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { DASHBOARD, HOMES, TUNNEL, ask, open } from './scene.mjs'
import { passageFor } from './signature.mjs'
import { putAppBack, putStandInApp } from './stand-in-app.mjs'

const askThrough = (path, options) => ask(HOMES.ovh, { path, ...options })
const between = (ms, from, to) => assert.ok(ms >= from * 1_000 && ms < to * 1_000, `${ms} ms is not between ${from} and ${to} s`)

describe('an answer that takes its time', { concurrency: 12 }, () => {
  before(putStandInApp)
  after(putAppBack)

  const FORM = { method: 'POST', body: 'name=1', headers: { 'content-type': 'application/x-www-form-urlencoded' } }
  for (const [what, options] of Object.entries({ 'a page': {}, 'what a form was sent for': FORM })) {
    it(`${what}, begun after 150 seconds, arrives as the app gave it`, async () => {
      const { status, text, headers, ms } = await askThrough('/late/150', options)
      assert.deepEqual([status, text, headers['content-type']], [201, 'at last', 'text/plain'])
      assert.deepEqual(headers['set-cookie'], ['one=1; Path=/', 'two=2; Path=/'])
      assert.equal(headers['x-uwu-origin'], undefined)
      between(ms, 150, 153)
    })
  }

  it('a body that goes on after a late beginning arrives word by word', async () => {
    const { answer } = await open(HOMES.ovh, { path: '/words/70' })
    const words = []
    for await (const piece of answer) words.push({ word: piece.toString('utf8'), at: performance.now() })
    assert.equal(answer.statusCode, 201)
    assert.equal(words.map(({ word }) => word).join(''), 'one two three four five')
    between(words.at(-1).at - words[0].at, 3, 6)
  })

  /** A request as the Worker sends it on, from somebody in its place. */
  const asTheWorker = async (path, claims) => ({ host: TUNNEL.name, path, headers: { 'x-uwu-passage': await passageFor({ host: DASHBOARD, path }, claims) } })

  it('from somebody who cannot open an envelope it is given up on the way, after 125 seconds', async () => {
    const { status, ms } = await ask(TUNNEL, await asTheWorker('/late/150', { unwraps: false }))
    assert.equal(status, 504)
    between(ms, 125, 127)
  })

  it('the app itself waits longer for an engine than the five minutes Node gives one', async () => {
    const { status, text, ms } = await askThrough('/asks/310')
    assert.deepEqual([status, text], [200, 'at last'])
    between(ms, 310, 313)
  })

  // sooner than the front begins an envelope, and later
  for (const [when, seconds, status] of [['early', 0, 503], ['late', 70, 502]]) {
    it(`one that broke before it began is told, ${when}`, async () => {
      const answer = await askThrough(`/breaks/${seconds}/before`, { headers: { accept: 'application/json' } })
      assert.equal(answer.status, status, answer.text)
      assert.ok(Number(answer.headers['retry-after']) > 0)
      assert.equal(typeof JSON.parse(answer.text), 'object')
    })

    it(`one that broke midway never passes for a whole one, ${when}`, async () => {
      const { answer } = await open(HOMES.ovh, { path: `/breaks/${seconds}/midway` })
      const read = async () => { for await (const piece of answer) assert.equal(piece.toString('utf8'), 'the first half') }
      await assert.rejects(read, { code: 'ECONNRESET' })
    })

    it(`the app hears that nobody waits any more, ${when}`, async () => {
      const stays = seconds + 5
      const asked = open(TUNNEL, { ...(await asTheWorker(`/works/${when}`, { unwraps: true })), signal: AbortSignal.timeout(stays * 1_000) })
      // by then the late one has its envelope open, and the early one nothing
      await Promise.allSettled([asked, wait((stays + 2) * 1_000)])
      const left = JSON.parse((await askThrough('/left')).text)
      between(left[when] ?? 0, stays - 1, stays + 1)
    })
  }
})
