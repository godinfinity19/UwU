// The protocol's VERDICT: every piece of evidence → KEEP, KEEP_WITH_NOTES, REPLACE, REFUND or HOLD.
// A refund beats a replacement, a replacement beats waiting, and waiting beats keeping.
import { AMBER, FAIL, MANUAL, SKIPPED, REFUND as ON_REFUND } from './rules.mjs'

export const KEEP = 'KEEP'
export const KEEP_WITH_NOTES = 'KEEP_WITH_NOTES'
export const HOLD = 'HOLD'
export const REPLACE = 'REPLACE'
export const REFUND = 'REFUND'
export const SAMPLER_MIN_RATE = 0.99 // ours: the background sampler succeeds at least 99% of the time
export const SAMPLER_MIN_COUNT = 50 // fewer samples than this say too little about the rate
export const PROXY_ERRORS_RECURRING = 3 // ours: three proxy errors across the rounds
export const COUNTER_GAP = 0.1 // ours: the vendor's counter more than 10% above our meter

const BLOCKING_MANUAL = ['A3', 'R1', 'R4', 'R6'] // a reading by hand that must be done before keeping
const MUST_BE_CLEAN = ['A1', 'A2', 'A3'] // "asn_check passes, with no AMBER in A1-A3"
const prefix = (c) => c.id.split(' ')[0]

/**
 * evidence: { attempt (2 = the replacement IP), expectIp, t0 [checks], end [checks],
 * rounds [summaries], samples [{ ok, ip }], meter { total, budgetHit }, manual { dedicatedInWriting,
 * aupCleared, aupWaived, homeControl: 'pass'|'fail'|null, vendorCounterBytes } }
 */
export function decide(evidence) {
  const { attempt = 1, expectIp, t0, end, rounds = [], samples = [], meter = {}, manual = {} } = evidence
  const refund = []
  const replace = []
  const hold = []
  const notes = []
  const checks = [...(t0 || []).map((c) => ({ ...c, phase: 't0' })), ...(end || []).map((c) => ({ ...c, phase: 'end' }))]

  if (manual.dedicatedInWriting === false) refund.push('the vendor will not confirm in writing that the IP is dedicated')
  if (manual.aupCleared === false) refund.push('the AUP gate rules out our use')
  if (manual.dedicatedInWriting == null) hold.push('the vendor’s written answer on a dedicated IP is not recorded')
  // The owner may waive the AUP gate: he stops waiting for the vendor's written answer and carries that
  // risk himself. It stays on the record as a note. A written no recorded later is still a refund (above).
  if (manual.aupCleared == null && manual.aupWaived) notes.push('the AUP gate was waived by the owner: no written answer from the vendor is waited for')
  else if (manual.aupCleared == null) hold.push('the AUP gate is not recorded')

  // An AMBER the owner looked at and accepted (manual.accepted, e.g. ['A2']) is kept as a note; a FAIL is never accepted.
  const accepted = new Set(manual.accepted || [])
  for (const c of checks) {
    const tag = `${c.id} (${c.phase}): ${c.why}`
    if (c.verdict === AMBER && accepted.has(prefix(c))) notes.push(`accepted by the owner: ${tag}`)
    else if (c.verdict === FAIL) (c.remedy === ON_REFUND ? refund : replace).push(tag)
    else if (c.verdict === MANUAL) (BLOCKING_MANUAL.includes(prefix(c)) ? hold : notes).push(`read by hand: ${tag}`)
    else if (c.verdict === SKIPPED) hold.push(tag)
    else if (c.verdict === AMBER) (MUST_BE_CLEAN.includes(prefix(c)) ? hold : notes).push(tag)
  }
  if (!t0) hold.push('no lookup at delivery')
  if (!end) hold.push('no lookup at the end of the window')

  const strays = samples.filter((s) => s.ok && s.ip !== expectIp)
  if (strays.length) refund.push(`${strays.length} exit sample(s) were not the purchased address`)
  const rate = samples.length ? samples.filter((s) => s.ok).length / samples.length : null
  if (rate != null && samples.length >= SAMPLER_MIN_COUNT && rate < SAMPLER_MIN_RATE) {
    refund.push(`the background sampler succeeded ${(rate * 100).toFixed(1)}% of the time`)
  } else if (samples.length < SAMPLER_MIN_COUNT) {
    hold.push(`only ${samples.length} background samples (${SAMPLER_MIN_COUNT} wanted)`)
  }

  const byRound = new Map(rounds.map((r) => [r.round, r]))
  for (const n of [1, 2]) {
    const r = byRound.get(n)
    if (!r) hold.push(`round ${n} has not run`)
    else if (r.incomplete?.length && !r.reasons?.length) hold.push(`round ${n} incomplete: ${r.incomplete.join('; ')}`)
  }
  const proxyErrors = rounds.flatMap((r) => [...(r.probes || []), ...(r.downloads || [])]).filter((x) => x.errorClass === 'PROXY').length
  if (proxyErrors >= PROXY_ERRORS_RECURRING) refund.push(`${proxyErrors} proxy errors across the rounds`)
  for (const r of rounds.filter((x) => !x.passed && x.reasons?.length)) {
    const why = `round ${r.round}: ${r.reasons.join('; ')}`
    if (r.classes?.includes('EXITCHANGED') || r.reasons.some((x) => x.startsWith('exit changed'))) refund.push(why)
    else if (r.classes?.includes('TOOLING')) hold.push(`${why} (fix the tooling, then run the home control)`)
    else if (r.againstIp && manual.homeControl === 'fail') hold.push(`${why}, and the home line fails too: not this IP`)
    else if (r.againstIp) (attempt >= 2 ? refund : replace).push(attempt >= 2 ? `${why}: YouTube fails on a second IP from this vendor` : why)
    else hold.push(why)
  }

  if (meter.budgetHit) hold.push('the meter reached its budget before the test finished')
  const counter = manual.vendorCounterBytes
  if (counter && meter.total && counter > meter.total * (1 + COUNTER_GAP)) {
    hold.push(`the vendor counts ${Math.round(counter / 1e6)} MB against our ${Math.round(meter.total / 1e6)} MB: ask in writing`)
  }

  if (attempt >= 2 && replace.length) refund.push(...replace.splice(0).map((x) => `the replacement also fails: ${x}`))
  const decision = refund.length ? REFUND : replace.length ? REPLACE : hold.length ? HOLD : notes.length ? KEEP_WITH_NOTES : KEEP
  return { decision, refund, replace, hold, notes }
}
