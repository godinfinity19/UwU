import 'server-only'

import { findDatabaseHome } from '@/lib/env'

import { databaseFetch, doorHeaders, type DatabaseHome } from './door'

/**
 * ── Whether the database answers, for `/api/health` ──
 *
 * A small read of the data API with the service key and the sign-in service's own health. The answer is a yes or a no;
 * why goes to the log.
 */

const KEPT_FOR_MS = 15_000
const LIMIT_MS = 3_000

/** What the database said last. */
let kept: { readonly atMs: number; readonly answers: boolean } | null = null
/** Whether a probe is out, so a burst of askers sends one. A promise is not shared: a Worker's I/O belongs to the request that began it. */
let isAsking = false

async function answersAt(address: string, headers: Record<string, string>): Promise<boolean> {
  const send = databaseFetch((input, init) => fetch(input, init))
  const path = new URL(address).pathname
  try {
    const answer = await send(address, { headers, redirect: 'manual', signal: AbortSignal.timeout(LIMIT_MS) })
    await answer.body?.cancel()
    if (!answer.ok) console.warn(`[health] ${path} answered HTTP ${answer.status}`)
    return answer.ok
  } catch (error) {
    console.warn(`[health] ${path} did not answer: ${error instanceof Error ? error.name : 'unknown error'}`)
    return false
  }
}

async function probe(home: DatabaseHome): Promise<boolean> {
  const { serviceKey } = home
  const door = doorHeaders(home)
  const [data, signIn] = await Promise.all([
    answersAt(`${home.url}/rest/v1/organizations?select=id&limit=1`, { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, ...door }),
    answersAt(`${home.url}/auth/v1/health`, { apikey: home.anonKey, ...door }),
  ])
  return data && signIn
}

/** Whether the database answers, asked at most once in fifteen seconds; no when none is configured. */
export async function databaseAnswers(nowMs: number = Date.now()): Promise<boolean> {
  const home = findDatabaseHome()
  if (!home) return false
  if (kept && (nowMs - kept.atMs < KEPT_FOR_MS || isAsking)) return kept.answers
  isAsking = true
  const answers = await probe(home)
  isAsking = false
  kept = { atMs: nowMs, answers }
  return answers
}
