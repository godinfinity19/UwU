// The final decision, from worked examples of the protocol's VERDICT.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decide, KEEP, KEEP_WITH_NOTES, HOLD, SAMPLER_MIN_COUNT } from '../lib/verdict.mjs'
import { REFUND as ON_REFUND, REPLACE as ON_REPLACE } from '../lib/rules.mjs'

const IP = '203.0.113.7'
const pass = (id) => ({ id, verdict: 'PASS', why: 'ok' })
const cleanChecks = ['A1 origin ASN', 'A2 access ISP', 'A3 block holder', 'A4 route age', 'A5 reverse DNS', 'A6 geolocation',
  'R1 Spamhaus', 'R2 AbuseIPDB', 'R3 IPQS', 'R4 Scamalytics', 'R5 GreyNoise', 'R6 ipinfo privacy', 'E1 proxy service'].map(pass)
const goodRound = (round) => ({ round, passed: true, reasons: [], incomplete: [], probes: [], downloads: [], classes: [], againstIp: false })
const samples = (n, ip = IP) => Array.from({ length: n }, () => ({ ok: true, ip }))
const base = () => ({
  attempt: 1,
  expectIp: IP,
  t0: cleanChecks,
  end: cleanChecks,
  rounds: [goodRound(1), goodRound(2)],
  samples: samples(SAMPLER_MIN_COUNT + 10),
  meter: { total: 300e6, budgetHit: false },
  manual: { dedicatedInWriting: true, aupCleared: true, homeControl: null, vendorCounterBytes: 310e6 },
})
const swap = (checks, id, change) => checks.map((c) => (c.id.startsWith(id) ? { ...c, ...change } : c))

test('everything clean keeps the IP', () => {
  assert.equal(decide(base()).decision, KEEP)
})

test('an amber outside A1-A3 keeps it with notes', () => {
  const e = base()
  e.t0 = swap(e.t0, 'A4', { verdict: 'AMBER', why: 'routed for 200 days' })
  const d = decide(e)
  assert.equal(d.decision, KEEP_WITH_NOTES)
  assert.match(d.notes[0], /A4/)
})

test('an amber in A1-A3 holds the decision', () => {
  const e = base()
  e.t0 = swap(e.t0, 'A2', { verdict: 'AMBER', why: '2 of 3 ISP votes' })
  assert.equal(decide(e).decision, HOLD)
})

test('an amber the owner accepted becomes a note; a failure he cannot accept', () => {
  const e = base()
  e.t0 = swap(e.t0, 'A2', { verdict: 'AMBER', why: '2 of 3 ISP votes' })
  e.manual.accepted = ['A2']
  const d = decide(e)
  assert.equal(d.decision, KEEP_WITH_NOTES)
  assert.match(d.notes.join(' '), /accepted by the owner: A2/)
  e.t0 = swap(e.t0, 'A2', { verdict: 'FAIL', why: 'vpsh', remedy: ON_REFUND })
  assert.equal(decide(e).decision, 'REFUND')
})

test('an IP-level failure asks for a replacement, and on the replacement for a refund', () => {
  const e = base()
  e.t0 = swap(e.t0, 'R2', { verdict: 'FAIL', why: 'score 30', remedy: ON_REPLACE })
  assert.equal(decide(e).decision, 'REPLACE')
  assert.equal(decide({ ...e, attempt: 2 }).decision, 'REFUND')
})

test('a hosting network is a refund at once', () => {
  const e = base()
  e.t0 = swap(e.t0, 'A2', { verdict: 'FAIL', why: 'vpsh', remedy: ON_REFUND })
  assert.equal(decide(e).decision, 'REFUND')
})

test('an exit sample on another address is a refund', () => {
  const e = base()
  e.samples = [...samples(SAMPLER_MIN_COUNT), { ok: true, ip: '198.51.100.9' }]
  assert.equal(decide(e).decision, 'REFUND')
})

test('a sampler under 99% is a refund', () => {
  const e = base()
  e.samples = [...samples(95), ...Array.from({ length: 5 }, () => ({ ok: false }))]
  assert.equal(decide(e).decision, 'REFUND')
})

test('a failed round is a replacement, unless the home line fails as well', () => {
  const e = base()
  e.rounds = [{ ...goodRound(1), passed: false, reasons: ['probe p1: BOTCHECK', 'probe p2: BOTCHECK'], classes: ['BOTCHECK'], againstIp: true }, goodRound(2)]
  assert.equal(decide(e).decision, 'REPLACE')
  assert.equal(decide({ ...e, manual: { ...e.manual, homeControl: 'fail' } }).decision, HOLD)
  assert.equal(decide({ ...e, attempt: 2 }).decision, 'REFUND')
})

test('missing readings, keys, rounds or lookups hold the decision', () => {
  const e = base()
  e.t0 = swap(e.t0, 'R1', { verdict: 'MANUAL', why: 'open check.spamhaus.org' })
  assert.equal(decide(e).decision, HOLD)
  assert.equal(decide({ ...base(), end: null }).decision, HOLD)
  assert.equal(decide({ ...base(), rounds: [goodRound(1)] }).decision, HOLD)
  assert.equal(decide({ ...base(), manual: { ...base().manual, dedicatedInWriting: null } }).decision, HOLD)
  const skipped = base()
  skipped.t0 = swap(skipped.t0, 'R3', { verdict: 'SKIPPED', why: 'no IPQS_KEY' })
  assert.equal(decide(skipped).decision, HOLD)
})

test('a vendor counter well above our meter holds the decision', () => {
  const e = base()
  e.manual.vendorCounterBytes = 400e6
  assert.equal(decide(e).decision, HOLD)
})

test('a vendor that will not confirm a dedicated IP in writing is a refund', () => {
  assert.equal(decide({ ...base(), manual: { ...base().manual, dedicatedInWriting: false } }).decision, 'REFUND')
})

test('an AUP gate with no answer holds; one the owner waived is kept as a note', () => {
  const unanswered = { ...base().manual, aupCleared: null }
  assert.equal(decide({ ...base(), manual: unanswered }).decision, HOLD)
  const waived = decide({ ...base(), manual: { ...unanswered, aupWaived: true } })
  assert.equal(waived.decision, KEEP_WITH_NOTES)
  assert.match(waived.notes.join(' '), /AUP gate was waived by the owner/)
})

test('a written no from the vendor is a refund even when the gate was waived', () => {
  assert.equal(decide({ ...base(), manual: { ...base().manual, aupCleared: false, aupWaived: true } }).decision, 'REFUND')
})
