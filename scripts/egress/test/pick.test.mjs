// Choosing the test's videos from a channel listing, and reading the rounds back from the run log.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickVideos, roundsFromLog } from '../lib/pick.mjs'

// 40 videos, newest first: every fourth one is 4 minutes long, three are over an hour.
const listing = Array.from({ length: 40 }, (_, i) => ({ id: `v${i}`, duration: [5, 17, 29].includes(i) ? 4000 : i % 4 === 0 ? 240 : 600 }))

test('a channel with enough videos fills every slot, with no id used twice', () => {
  const p = pickVideos(listing)
  assert.equal(p.long.length, 1)
  assert.equal(p.small.length, 5)
  assert.equal(p.production.length, 2)
  assert.deepEqual(p.probes.map((s) => s.length), [10, 10, 10])
  const all = [...p.long, ...p.small, ...p.production, ...p.probes.flat()]
  assert.equal(new Set(all).size, all.length)
  const durations = new Map(listing.map((e) => [e.id, e.duration]))
  assert.ok(p.probes.flat().filter((id) => durations.get(id) > 3600).length >= 2)
  assert.deepEqual(p.notes, [])
})

test('a small channel says what it could not supply', () => {
  const p = pickVideos(listing.slice(0, 6))
  assert.ok(p.notes.some((n) => n.includes('3-5 minutes')))
  assert.ok(p.notes.some((n) => n.includes('probe videos')))
})

test('a round run twice is read from its last run only', () => {
  const lines = [
    { round: 1, action: 'start' },
    { round: 1, action: 'probe', error_class: 'PROXY' },
    { round: 1, action: 'round', passed: false, reasons: ['probe a: PROXY'], classes: ['PROXY'] },
    { round: 1, action: 'start' },
    { round: 1, action: 'probe', error_class: null },
    { round: 1, action: 'round', passed: true, reasons: [], classes: [] },
    { round: 2, action: 'start' },
    { round: 2, action: 'probe', error_class: 'BOTCHECK' },
    { round: 2, action: 'round', passed: false, reasons: ['x'], classes: ['BOTCHECK'] },
  ]
  const [r1, r2] = roundsFromLog(lines)
  assert.equal(r1.passed, true)
  assert.deepEqual(r1.probes, [{ errorClass: null }])
  assert.equal(r2.againstIp, true)
})
