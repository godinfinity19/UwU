// Our server's door as anyone who learns its name finds it. It lets in what the Worker signed within the last minute for
// that one method and address, and answers everything else by itself.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'

import { DASHBOARD, HOMES, TUNNEL, ask } from './scene.mjs'
import { passageFor } from './signature.mjs'

const HEALTH = { host: DASHBOARD, path: '/api/health' }
const atTheDoor = ({ path, method, body }, headers) => ask(TUNNEL, { host: TUNNEL.name, path, method, headers, body })
const signed = async (request, how) => atTheDoor(request, { 'x-uwu-passage': await passageFor(request, how) })

/** What a refusal says, and that the app behind it was never asked: none of what it says of itself is there. */
function assertRefused({ status, headers, text }, why) {
  assert.deepEqual([status, headers['x-uwu-origin'], text], [403, `refused:${why}`, 'Forbidden'])
  assert.deepEqual(Object.keys(headers).filter((name) => /^(x-frame|content-security|set-cookie|x-powered)/.test(name)), [])
}

test('nobody comes in without a passage, whatever they say of themselves', async (t) => {
  const claims = {
    'x-forwarded-host': DASHBOARD, 'x-forwarded-proto': 'https', 'cf-connecting-ip': '203.0.113.5', 'cf-worker': 'uwumat9.com',
    'x-uwu-origin': 'app', authorization: 'Bearer something',
  }
  for (const path of ['/', '/login', '/api/health', '/api/internal/health', '/api/edge', '/_next/static/nothing.js']) {
    await t.test(path, async () => {
      assertRefused(await atTheDoor({ path }), 'missing')
      assertRefused(await atTheDoor({ path }, claims), 'missing')
      assertRefused(await atTheDoor({ path, method: 'POST', body: 'x' }, claims), 'missing')
    })
  }
})

test('a request nobody signed is not read to its end', async () => {
  const { ms, ...answer } = await atTheDoor({ path: '/api/health', method: 'POST', body: Buffer.alloc(64 * 1024) }, { 'content-length': 64 * 1024 })
  assertRefused(answer, 'missing')
  assert.ok(ms < 1_000, `${ms} ms`)
})

test('a passage is good for the request it was written for and no other', async (t) => {
  const passage = await passageFor(HEALTH)
  const others = {
    'another method': { ...HEALTH, method: 'POST' },
    'another page': { ...HEALTH, path: '/login' },
    'the same page with a question': { ...HEALTH, path: '/api/health?a=1' },
    'the same page written otherwise': { ...HEALTH, path: '//api/health' },
  }
  for (const [what, request] of Object.entries(others)) {
    await t.test(what, async () => assertRefused(await atTheDoor(request, { 'x-uwu-passage': passage }), 'altered'))
  }
  await t.test('two of them at once', async () => {
    assertRefused(await atTheDoor(HEALTH, { 'x-uwu-passage': [passage, passage] }), 'altered')
  })
  await t.test('its own', async () => assert.equal((await atTheDoor(HEALTH, { 'x-uwu-passage': passage })).status, 200))
})

test('a passage changed on the way, or written under another key, or for the other door', async () => {
  const [version, at, , seal] = (await passageFor(HEALTH)).split('.')
  const claims = Buffer.from(JSON.stringify(['elsewhere.example', 'https', '203.0.113.5', 'EG', false])).toString('base64url')
  assertRefused(await atTheDoor(HEALTH, { 'x-uwu-passage': [version, at, claims, seal].join('.') }), 'altered')
  assertRefused(await signed(HEALTH, { secret: randomBytes(32) }), 'altered')
  assertRefused(await signed(HEALTH, { door: 'edge' }), 'altered')
})

test('a passage older than a minute, or from more than a minute ahead', async () => {
  for (const ago of [61_000, 3_600_000, -61_500]) assertRefused(await signed(HEALTH, { now: Date.now() - ago }), 'stale')
  for (const ago of [50_000, -50_000]) assert.equal((await signed(HEALTH, { now: Date.now() - ago })).status, 200)
})

// what passage.ts says of a copy, seen: it opens the door again, and nothing behind it
test('a copy inside its minute is let in again, and gets what the public site gives anyone', async () => {
  const page = { host: DASHBOARD, path: '/overview' }
  const copy = { 'x-uwu-passage': await passageFor(page) }
  for (let times = 0; times < 2; times += 1) {
    const { status, headers } = await atTheDoor(page, copy)
    assert.deepEqual([status, headers.location], [307, '/login'])
  }
})

test('what a visitor of the site claims of themselves does not reach the app', async () => {
  const claims = { 'x-forwarded-host': 'elsewhere.example', 'x-forwarded-proto': 'http', forwarded: 'host=elsewhere.example', 'x-uwu-passage': 'v1.a.b.c', 'x-uwu-origin': 'app' }
  for (const home of Object.values(HOMES)) {
    const answer = await ask(home, { host: 'uwumat9.com', path: '/auth/callback', headers: claims })
    assert.deepEqual([answer.status, answer.headers.location], [307, `https://${DASHBOARD}/login?error=auth_callback`])
    assert.equal(answer.headers['x-uwu-origin'], undefined)
  }
})
