import 'server-only'

import { databasePhase, findDatabaseHome, findOwnDatabase, isDesignPreviewEnabled } from '@/lib/env'

import { doorHeaders, keptOnItsHost, type DatabaseHome } from './door'

/**
 * ── Whether each database answers, for `/api/health` ──
 *
 * A small read of the data API with the service key and the sign-in service's own health. The phase's database is asked,
 * and our own is asked in every phase, so that this Worker is known to reach it before anyone is sent there. The answers
 * are a yes or a no; why goes to the log.
 */

const KEPT_FOR_MS = 15_000
const LIMIT_MS = 3_000

/** What each home said last. There are two at most: the phase's and our own. */
const kept = new Map<string, { readonly atMs: number; readonly answers: boolean }>()
/** The homes a probe is out for, so a burst of askers sends one. A promise is not shared: a Worker's I/O belongs to the request that began it. */
const asking = new Set<string>()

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

async function answersFrom(home: DatabaseHome | null, nowMs: number): Promise<boolean> {
  // nothing leaves a design preview (BUG-98)
  if (!home?.serviceKey || isDesignPreviewEnabled()) return false
  const of = JSON.stringify([home.url, home.serviceKey, home.doorKey])
  const last = kept.get(of)
  if (last && (nowMs - last.atMs < KEPT_FOR_MS || asking.has(of))) return last.answers
  asking.add(of)
  const answers = await probe(home, home.serviceKey)
  asking.delete(of)
  kept.set(of, { atMs: nowMs, answers })
  return answers
}

export type DatabaseAnswers = { readonly databaseAnswers: boolean; readonly ownDatabaseAnswers: boolean }

export async function askDatabases(nowMs: number = Date.now()): Promise<DatabaseAnswers> {
  const inUse = answersFrom(findDatabaseHome(), nowMs)
  const own = databasePhase() === 'supabase' ? answersFrom(findOwnDatabase(), nowMs) : inUse
  const [databaseAnswers, ownDatabaseAnswers] = await Promise.all([inUse, own])
  return { databaseAnswers, ownDatabaseAnswers }
}
