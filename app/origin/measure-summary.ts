/**
 * The measurement as a program of its own in the app's container (`infra/api/measure-summary.sh`), bundled into
 * a release beside the front (`scripts/release.mjs`). It reads the settings the app reads, and asks for the
 * organization with the newest run. It asks as the server, not as a signed-in person, so the database has no
 * row rules to apply and each read is a little cheaper than a page's: the cache gains nothing from that.
 */
import { performance } from 'node:perf_hooks'

import { statusCacheSettings } from '../src/lib/env'
import { openStatusCache } from '../src/lib/status-cache'
import { createSupabaseAdminClient } from '../src/lib/supabase/admin'

import { readSettings } from './settings'
import { measureSummary, NotMeasured } from './summary-timing'

const ROUNDS = 200
const ROUNDS_MAX = 2_000

async function main(): Promise<void> {
  const rounds = Number(process.argv[2] ?? ROUNDS)
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > ROUNDS_MAX) {
    throw new NotMeasured(`the rounds are a whole number from 1 to ${ROUNDS_MAX}`)
  }
  Object.assign(process.env, readSettings(process.env.UWU_SETTINGS_DIR ?? '/run/uwu-settings'))
  const settings = statusCacheSettings()
  if (!settings) throw new NotMeasured('STATUS_CACHE_URL or REDIS_PASSWORD is missing or not one')

  const database = createSupabaseAdminClient()
  // nosemgrep: no-admin-client-query-without-org-filter — it looks for which organization to measure, and reads nothing else
  const newest = await database
    .from('workflow_runs')
    .select('org_id')
    .order('started_at', { ascending: false, nullsFirst: false })
    .limit(1)
  if (newest.error) throw new NotMeasured('the runs could not be read')
  const orgId = newest.data[0]?.org_id
  if (!orgId) throw new NotMeasured('no run is kept yet, so there is no summary to measure')

  const lines = await measureSummary({
    database,
    orgId,
    rounds,
    now: () => performance.now(),
    open: (watched) => openStatusCache(settings, watched),
  })
  console.log(lines.join('\n'))
}

main().catch((error: unknown) => {
  // only our own words are printed: another error's message could carry an address
  const why =
    error instanceof NotMeasured
      ? error.message
      : `it stopped (${error instanceof Error ? error.name : 'unknown'})`
  console.error(`measure-summary: ${why}`)
  process.exitCode = 1
})
