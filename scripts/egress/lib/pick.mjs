// Which of our own channel's videos the test uses, and the rounds as the run log recorded them.

const AGAINST_IP = ['BOTCHECK', 'RATELIMIT', 'HTTP403', 'FORMATS']

/**
 * The research's selection from a channel listing ([{ id, duration }], newest first): one video over
 * an hour for the throttled download, 3-5 minute videos for the 360p and production downloads, and
 * 3 sets of 10 probe ids spread across the listing so each set mixes ages and lengths, with at least
 * two videos over an hour among them. `notes` says what the channel could not supply.
 */
export function pickVideos(entries) {
  const used = new Set()
  const take = (list, n) => {
    const ids = list.filter((e) => !used.has(e.id)).slice(0, n).map((e) => e.id)
    ids.forEach((id) => used.add(id))
    return ids
  }
  const overHour = entries.filter((e) => e.duration > 3600)
  const short = entries.filter((e) => e.duration >= 180 && e.duration <= 300)
  const long = take(overHour, 1)
  const small = take(short, 5)
  const production = take(short, 2)
  const hours = take(overHour, 2)
  const rest = entries.filter((e) => !used.has(e.id))
  const step = Math.max(1, Math.floor(rest.length / (30 - hours.length)))
  const spread = [...hours, ...rest.filter((_, i) => i % step === 0).map((e) => e.id)].slice(0, 30)
  const probes = [0, 1, 2].map((k) => spread.filter((_, i) => i % 3 === k))
  const notes = []
  if (!long.length) notes.push('no video over an hour: the throttled download has nothing to run')
  if (small.length + production.length < 7) notes.push(`only ${small.length + production.length} videos of 3-5 minutes`)
  if (spread.length < 30) notes.push(`only ${spread.length} probe videos (30 wanted)`)
  return { probes, small, production, long, notes }
}

/**
 * Each round's summary from the run log: the latest run of every round, made of the lines from its
 * last "start" to its "round" line, so that a round run twice does not mix its two runs.
 */
export function roundsFromLog(lines) {
  const byRound = new Map()
  lines.forEach((line, i) => {
    if (line.action !== 'round') return
    let start = i
    while (start > 0 && !(lines[start - 1].action === 'start' && lines[start - 1].round === line.round)) start--
    const mine = lines.slice(Math.max(0, start - 1), i).filter((l) => l.round === line.round)
    const items = (action) => mine.filter((l) => l.action === action).map((l) => ({ errorClass: l.error_class }))
    byRound.set(line.round, {
      round: line.round,
      passed: line.passed,
      reasons: line.reasons || [],
      incomplete: line.incomplete || [],
      classes: line.classes || [],
      againstIp: (line.classes || []).some((c) => AGAINST_IP.includes(c)),
      probes: items('probe'),
      downloads: items('download'),
    })
  })
  return [...byRound.values()]
}
