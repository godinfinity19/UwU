// One round of the YouTube test against a fake yt-dlp, a fake exit probe and a fake meter.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runRound, RETRY_WAIT_MS } from '../lib/round.mjs'
import { MB } from '../lib/relay.mjs'

const IP = '203.0.113.7'
const ids = {
  probes: [
    ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'p10'],
    ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9', 'q10'],
    ['r1', 'r2', 'r3', 'r4', 'r5', 's1', 's2', 's3', 's4', 's5'],
  ],
  small: ['a1', 'a2', 'a3'],
  long: ['L1'],
  production: ['c1'],
}
const SIZE = { probe: 1 * MB, small: 10 * MB, long: 30 * MB, production: 80 * MB }
const okProbe = (ip = IP) => ({ code: 0, stdout: `public\n[360, 1080]\n${JSON.stringify([`https://x.googlevideo.com/v?ip=${ip}&s=1`])}\n[0.5]`, stderr: '' })

/** A world where `probes[id]` and `exits` script what happens; everything else succeeds. */
function world({ probes = {}, budgetBytes = 400 * MB, exits = [] } = {}) {
  const state = { total: 0, sleeps: [], removed: [], logs: [], exitCalls: 0 }
  const kindOf = (args) => (args.includes('-O') ? 'probe' : args.includes('--limit-rate') ? 'long' : args.includes('bv*[height<=360]+ba/b[height<=360]') ? 'small' : 'production')
  const deps = {
    run: async (args) => {
      const kind = kindOf(args)
      state.total += SIZE[kind]
      if (kind === 'probe') return probes[args.at(-1).split('v=')[1]] ?? okProbe()
      return { code: 0, stdout: `dl/${args.at(-1).split('v=')[1]}.mp4\n`, stderr: '', ms: 1000 }
    },
    exit: async () => ({ ok: true, ip: exits[state.exitCalls++] ?? IP }),
    meter: () => ({ total: state.total, budgetBytes, budgetHit: state.total >= budgetBytes }),
    sleep: async (ms) => state.sleeps.push(ms),
    log: (e) => state.logs.push(e),
    now: () => new Date('2026-11-12T10:00:00Z'),
    fileSize: () => 1234,
    remove: (p) => state.removed.push(p),
  }
  return { deps, state }
}

const round = (n, w) => runRound({ n, ids, proxy: 'http://127.0.0.1:18080', expectIp: IP, dir: 'dl', deps: w.deps })

test('a clean round 1 probes ten videos, downloads five and removes the files', async () => {
  const w = world()
  const r = await round(1, w)
  assert.equal(r.passed, true, r.reasons.join('; '))
  assert.equal(r.probes.length, 10)
  assert.deepEqual(r.downloads.map((d) => d.kind), ['small', 'small', 'small', 'long', 'production'])
  assert.equal(w.state.removed.length, 5)
  assert.equal(w.state.logs.at(-1).action, 'round')
})

test('round 2 is ten probes and two small downloads', async () => {
  const r = await round(2, world())
  assert.equal(r.passed, true)
  assert.deepEqual(r.probes.map((p) => p.id), ids.probes[1])
  assert.equal(r.downloads.length, 2)
})

test('one bot check waits an hour, probes five more, and the round still passes', async () => {
  const w = world({ probes: { p3: { code: 1, stdout: '', stderr: 'ERROR: [youtube] p3: Sign in to confirm you’re not a bot' } } })
  const r = await round(1, w)
  assert.deepEqual(w.state.sleeps, [RETRY_WAIT_MS])
  assert.equal(r.probes.length, 15)
  assert.equal(r.passed, true)
})

test('a bot check that repeats fails the round and saves the downloads', async () => {
  const bot = { code: 1, stdout: '', stderr: 'ERROR: [youtube] x: Sign in to confirm you’re not a bot' }
  const r = await round(1, world({ probes: { p3: bot, r2: bot } }))
  assert.equal(r.passed, false)
  assert.equal(r.downloads.length, 0)
  assert.equal(r.againstIp, true)
})

test('two failures fail at once, with no wait', async () => {
  const forbidden = { code: 1, stdout: '', stderr: 'ERROR: unable to download video data: HTTP Error 403: Forbidden' }
  const w = world({ probes: { p1: forbidden, p2: forbidden } })
  const r = await round(1, w)
  assert.equal(r.passed, false)
  assert.deepEqual(w.state.sleeps, [])
})

test('an ip= value that is not the purchased address fails the round', async () => {
  const r = await round(1, world({ probes: { p4: okProbe('198.51.100.9') } }))
  assert.equal(r.passed, false)
  assert.match(r.reasons.join(), /EXITCHANGED/)
})

test('a video that is not public is replaced by a spare and does not count', async () => {
  const r = await round(1, world({ probes: { p2: { code: 0, stdout: 'unlisted\n[1080]\n[]\nNA', stderr: '' } } }))
  assert.equal(r.passed, true, r.reasons.join('; '))
  assert.equal(r.probes.length, 11)
  assert.equal(r.probes[2].id, 's1')
})

test('an exit sample on another address fails the round', async () => {
  const r = await round(1, world({ exits: [IP, '198.51.100.9'] }))
  assert.equal(r.passed, false)
  assert.match(r.reasons.join(), /exit changed/)
})

test('the budget guard skips what would cross the line and leaves the round incomplete', async () => {
  const r = await round(1, world({ budgetBytes: 30 * MB }))
  assert.equal(r.passed, false)
  assert.ok(r.incomplete.length > 0)
  assert.ok(r.downloads.length < 5)
})
