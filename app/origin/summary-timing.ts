/**
 * What the status summary's cache saves on the machine this runs on: the dashboard's own read
 * (`lib/workspace/load.ts`) with no cache, on a hit and on a miss, by turns, since the machine's own speed
 * drifts. It writes only keys of a role nobody has, and ends each of them before it says anything.
 */
import type { StatusCache } from '../src/lib/status-cache/cache'
import type { StatusStore } from '../src/lib/status-cache/port'
import { loadWorkspace } from '../src/lib/workspace/load'

/** Nobody's role, so no page is ever handed what a measurement kept. */
const ROLE = 'measure'
/** Rounds that open the connections and are not counted. */
const WARM_UP = 5
/* the rule the cache is judged by */
const HIT_GAIN_NEEDED = 0.3
const MISS_COST_ALLOWED = 0.2

/** Why there is no answer, in words that hold no address, key or row. */
export class NotMeasured extends Error {}

export type SummaryTimes = {
  readonly runs: number
  readonly off: readonly number[]
  readonly hit: readonly number[]
  readonly miss: readonly number[]
}

export type MeasureOptions = {
  readonly database: Parameters<typeof loadWorkspace>[0]
  readonly orgId: string
  readonly rounds: number
  /** the cache as the app runs one, over a store that `watched` looks through */
  readonly open: (
    watched: (store: StatusStore) => StatusStore,
  ) => Promise<{ cache: StatusCache; store: StatusStore }>
  readonly now: () => number
}

/** A store that notes what was written to it and what it last answered. */
function watch() {
  const written = new Set<string>()
  let answered = ''
  const through = (store: StatusStore): StatusStore => ({
    async get(key) {
      const found = await store.get(key)
      answered = found.state
      return found
    },
    put(key, value, lifeMs) {
      written.add(key)
      return store.put(key, value, lifeMs)
    },
    close: () => store.close(),
  })
  return { written, through, lastAnswer: () => answered }
}

/** The value `share` of the times do not pass: the nearest rank. */
function atShare(times: readonly number[], share: number): number {
  const sorted = [...times].sort((a, b) => a - b)
  return sorted[Math.ceil(share * sorted.length) - 1] ?? NaN
}

export function summaryReport({ runs, off, hit, miss }: SummaryTimes): string[] {
  const row = (name: string, times: readonly number[]) =>
    name.padEnd(12) +
    [atShare(times, 0.5), atShare(times, 0.95), Math.max(...times)]
      .map((ms) => ms.toFixed(1).padStart(9))
      .join('')
  const gain = 1 - atShare(hit, 0.5) / atShare(off, 0.5)
  const cost = atShare(miss, 0.95) / atShare(off, 0.95) - 1
  // a hair of room, so that 7 ms against 10 is the 30 % it reads as
  const earns = gain >= HIT_GAIN_NEEDED - 1e-9 && cost <= MISS_COST_ALLOWED + 1e-9
  const percent = (share: number) => (share * 100).toFixed(1)
  return [
    `the summary of ${runs} runs, ${off.length} rounds (milliseconds)`,
    `${''.padEnd(12)}${['p50', 'p95', 'slowest'].map((head) => head.padStart(9)).join('')}`,
    row('cache off', off),
    row('cache hit', hit),
    row('cache miss', miss),
    `the cache ${earns ? 'earns' : 'does not earn'} its place: a hit takes ${percent(gain)} % less at p50` +
      ` (${HIT_GAIN_NEEDED * 100} % needed), a miss takes ${percent(cost)} % more at p95` +
      ` (${MISS_COST_ALLOWED * 100} % allowed)`,
  ]
}

export async function measureSummary(options: MeasureOptions): Promise<string[]> {
  const { database, orgId, rounds, now } = options
  const { written, through, lastAnswer } = watch()
  const { cache, store } = await options.open(through)

  async function timed(kept: boolean) {
    const from = now()
    const load = await loadWorkspace(database, orgId, kept ? { role: ROLE, cache } : undefined)
    const ms = now() - from
    if (load.failed.length + load.degraded.length > 0) {
      throw new NotMeasured('part of the summary could not be read')
    }
    return { ms, runs: load.data.runs.length }
  }

  async function timedAs(answer: 'miss' | 'hit') {
    const read = await timed(true)
    if (lastAnswer() !== answer) {
      throw new NotMeasured('the store did not answer as a working one does: is Redis up?')
    }
    return read.ms
  }

  const times = { off: [] as number[], hit: [] as number[], miss: [] as number[] }
  let runs = 0
  let left = 0
  try {
    for (let round = -WARM_UP; round < rounds; round += 1) {
      const off = await timed(false)
      // moves the organization's revision, as a write does: the next ask finds nothing
      cache.drop([orgId])
      const miss = await timedAs('miss')
      // the summary is kept once its asker has it, and one who asks meanwhile waits for that: untimed, the next is a hit
      await timed(true)
      const hit = await timedAs('hit')
      if (round < 0) continue
      runs = off.runs
      times.off.push(off.ms)
      times.miss.push(miss)
      times.hit.push(hit)
    }
  } finally {
    // a life of one millisecond ends a key, with the one command the app already writes by
    for (const key of written) if (!(await store.put(key, '', 1))) left += 1
    store.close()
  }
  const lines = summaryReport({ runs, ...times })
  return left === 0
    ? lines
    : [...lines, `${left} of its own keys were not removed; each ends within 20 s`]
}
