import 'server-only'

import { findDatabaseHome, isDesignPreviewEnabled } from '@/lib/env'

import { doorHeaders, keptOnItsHost, type DatabaseHome } from './door'

/**
 * ── Whether the phase's database answers, for `/api/health` ──
 *
 * A small read of the data API with the service key and the sign-in service's own health. In `moving` this is our own
 * database, so it can be checked before anyone is let in. The answer is a yes or a no; why goes to the log.
 */

const KEPT_FOR_MS = 15_000
const LIMIT_MS = 3_000

type Kept = { readonly of: string; readonly atMs: number; readonly answers: boolean }

let kept: Kept | null = null
/** The home a probe is out for, so a burst of askers sends one. A promise is not shared: a Worker's I/O belongs to the request that began it. */
let asking: string | null = null

async function answersAt(address: string, headers: Record<string, string>): Promise<boolean> {
  const send = keptOnItsHost((input, init) => fetch(input, init))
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

async function probe(home: DatabaseHome, serviceKey: string): Promise<boolean> {
  const door = doorHeaders(home)
  const [data, signIn] = await Promise.all([
    answersAt(`${home.url}/rest/v1/organizations?select=id&limit=1`, { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, ...door }),
    answersAt(`${home.url}/auth/v1/health`, { apikey: home.anonKey, ...door }),
  ])
  return data && signIn
}

export async function databaseAnswers(nowMs: number = Date.now()): Promise<boolean> {
  const home = findDatabaseHome()
  // nothing leaves a design preview (BUG-98)
  if (!home?.serviceKey || isDesignPreviewEnabled()) return false
  const of = JSON.stringify([home.url, home.serviceKey, home.doorKey])
  const last = kept?.of === of ? kept : null
  if (last && (nowMs - last.atMs < KEPT_FOR_MS || asking === of)) return last.answers
  asking = of
  const answers = await probe(home, home.serviceKey)
  asking = null
  kept = { of, atMs: nowMs, answers }
  return answers
}
