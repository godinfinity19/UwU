// One YouTube round of the acceptance test: metadata probes, then downloads, with the meter as the
// budget guard and the exit address checked around every download. Everything it does goes
// through `deps`, so the plan can be tested without YouTube, a proxy or a clock.
import { MB } from './relay.mjs'
import { probeArgs, downloadArgs, parseProbe, classifyError } from './ytdlp.mjs'

/** The protocol's ROUNDS for a 24-hour refund window: round 1 at T+1-4 h, round 2 at T+12-18 h. */
export const ROUND_PLAN = {
  1: { probeSet: 0, small: 3, long: 1, production: 1 },
  2: { probeSet: 1, small: 2, long: 0, production: 0 },
}
/** Defaults until a first run measures the real size (then 1.5 times the measured size). */
export const ESTIMATE = { probe: 3 * MB, small: 40 * MB, long: 45 * MB, production: 160 * MB }
export const MIN_HEIGHT = 720 // a probe must offer at least one 720p format
export const RETRY_WAIT_MS = 60 * 60_000 // one BOTCHECK or RATELIMIT: wait an hour, then 5 probes
export const RETRY_PROBES = 5
export const LONG_SAMPLE_MS = 60_000 // exit sampled every minute during the throttled download
const COUNTS_AGAINST_IP = new Set(['BOTCHECK', 'RATELIMIT', 'HTTP403', 'FORMATS'])

/** Judge one probe run: { ok, errorClass, ... }. */
export function judgeProbe(run, expectIp) {
  const p = parseProbe(run.stdout)
  const { errorClass, firstError } = classifyError(run.stderr, run.code)
  if (errorClass) return { ok: false, errorClass, firstError, ...p }
  if (p.availability !== 'public') return { ok: false, errorClass: 'UNAVAILABLE', firstError: `availability ${p.availability}`, ...p }
  if (p.ipParams.some((ip) => ip !== expectIp)) return { ok: false, errorClass: 'EXITCHANGED', firstError: 'ip= is not the purchased address', ...p }
  if (p.maxHeight < MIN_HEIGHT) return { ok: false, errorClass: 'FORMATS', firstError: `best height ${p.maxHeight}`, ...p }
  return { ok: true, errorClass: null, firstError: null, ...p }
}

/**
 * Run round `n`. deps: run(args) → {code, stdout, stderr, ms}; exit() → {ok, ip}; meter() →
 * {total, budgetBytes, budgetHit}; sleep(ms); log(entry); now() → Date; fileSize(path); remove(path).
 */
export async function runRound({ n, ids, proxy, expectIp, dir, deps, tools = {} }) {
  const plan = ROUND_PLAN[n]
  const estimate = { ...ESTIMATE }
  const summary = { round: n, probes: [], downloads: [], exits: [], incomplete: [], passed: false, reasons: [] }
  const remaining = () => {
    const m = deps.meter()
    return m.budgetBytes - m.total
  }
  const note = (entry) => deps.log({ ts: deps.now().toISOString(), round: n, ...entry })

  const exitCheck = async (when) => {
    const e = await deps.exit()
    summary.exits.push(e)
    note({ action: 'sample', when, ok: e.ok, exit_ip: e.ok ? e.ip : null, matches: e.ok && e.ip === expectIp, error_class: e.ok ? null : e.errorClass })
    return e
  }

  async function probe(id) {
    if (remaining() < estimate.probe) {
      summary.incomplete.push(`probe ${id}: budget`)
      return null
    }
    const before = deps.meter().total
    const run = await deps.run(probeArgs(proxy, id, tools))
    const bytes = deps.meter().total - before
    estimate.probe = Math.max(ESTIMATE.probe, Math.round(bytes * 1.5))
    const j = judgeProbe(run, expectIp)
    summary.probes.push({ id, ...j })
    note({
      action: 'probe', video_id: id, bytes, seconds: run.ms / 1000, exit_code: run.code, error_class: j.errorClass,
      first_error_line: j.firstError, availability: j.availability, max_height: j.maxHeight,
      ip_param_seen: j.ipParams.length > 0, ip_param_matches: j.ipParams.every((ip) => ip === expectIp), heatmap_points: j.heatmapPoints,
    })
    return j
  }

  async function download(kind, id) {
    if (remaining() < estimate[kind]) {
      summary.incomplete.push(`${kind} ${id}: budget`)
      return
    }
    await exitCheck(`before ${kind}`)
    const before = deps.meter().total
    let sampler = null
    if (kind === 'long') sampler = setInterval(() => exitCheck('during long'), LONG_SAMPLE_MS)
    const run = await deps.run(downloadArgs(proxy, kind, id, dir, tools))
    if (sampler) clearInterval(sampler)
    const bytes = deps.meter().total - before
    estimate[kind] = Math.max(ESTIMATE[kind], Math.round(bytes * 1.5))
    const file = run.code === 0 ? String(run.stdout).trim().split(/\r?\n/).pop() : null
    const fileBytes = file ? deps.fileSize(file) : null
    if (file) deps.remove(file)
    const { errorClass, firstError } = classifyError(run.stderr, run.code)
    summary.downloads.push({ kind, id, ok: run.code === 0, errorClass })
    note({ action: 'download', kind, video_id: id, bytes, file_bytes: fileBytes, seconds: run.ms / 1000, speed_bps: run.ms ? Math.round((bytes * 1000) / run.ms) : null, exit_code: run.code, error_class: errorClass, first_error_line: firstError })
    await exitCheck(`after ${kind}`)
  }

  // The third set is not a round of its own in a 24-hour window: its first five ids are the retry
  // probes, the rest stand in for a picked video that turns out not to be public.
  const spares = ids.probes[2].slice(RETRY_PROBES)
  for (const id of ids.probes[plan.probeSet]) {
    let j = await probe(id)
    while (j && j.errorClass === 'UNAVAILABLE' && spares.length) j = await probe(spares.shift())
    if (j && j.errorClass === 'TOOLING') break
  }
  const failed = () => summary.probes.filter((p) => !p.ok && p.errorClass !== 'UNAVAILABLE')
  const first = failed()
  if (first.length === 1 && ['BOTCHECK', 'RATELIMIT'].includes(first[0].errorClass)) {
    note({ action: 'wait', reason: `one ${first[0].errorClass}: waiting before ${RETRY_PROBES} more probes` })
    await deps.sleep(RETRY_WAIT_MS)
    for (const id of ids.probes[2].slice(0, RETRY_PROBES)) await probe(id)
  }
  const probeFailures = failed()
  const repeated = first.length === 1 && probeFailures.length > 1
  if (probeFailures.length && (first.length > 1 || repeated || !['BOTCHECK', 'RATELIMIT'].includes(first[0]?.errorClass))) {
    summary.reasons.push(...probeFailures.map((p) => `probe ${p.id}: ${p.errorClass}`))
  } else {
    for (const id of ids.small.slice(0, plan.small)) await download('small', id)
    for (const id of ids.long.slice(0, plan.long)) await download('long', id)
    for (const id of ids.production.slice(0, plan.production)) await download('production', id)
    summary.reasons.push(...summary.downloads.filter((d) => !d.ok).map((d) => `${d.kind} ${d.id}: ${d.errorClass}`))
  }
  const strays = summary.exits.filter((e) => e.ok && e.ip !== expectIp)
  if (strays.length) summary.reasons.push(`exit changed: ${strays.length} sample(s) not the purchased address`)
  const probesRun = summary.probes.filter((p) => p.errorClass !== 'UNAVAILABLE').length
  if (probesRun < ids.probes[plan.probeSet].length && !summary.reasons.length) summary.incomplete.push('fewer probes than planned')
  summary.passed = summary.reasons.length === 0 && summary.incomplete.length === 0
  summary.classes = [...new Set([...summary.probes, ...summary.downloads].map((x) => x.errorClass).filter(Boolean))]
  summary.againstIp = summary.classes.some((c) => COUNTS_AGAINST_IP.has(c))
  note({ action: 'round', passed: summary.passed, reasons: summary.reasons, incomplete: summary.incomplete, classes: summary.classes })
  return summary
}
