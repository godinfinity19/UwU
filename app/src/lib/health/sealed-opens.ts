import 'server-only'

import { decryptSecret } from '@/lib/crypto/encryption'
import { within } from '@/lib/net/within'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'

import { keptAnswer } from './kept'

/**
 * ── Whether this server's vault key opens what the site has sealed, for `/api/health` ──
 *
 * A signed request proves the key is the Worker's own, and nothing about what was sealed earlier: a
 * stand-in key starts the app without a word. So a few of the oldest and the newest sealed values are
 * opened as the app opens them. No value, key, id or count leaves here; the log names the column alone.
 */

const SAMPLE = 3
const LIMIT_MS = 3_000

type Sealed = { readonly column: string; readonly value: string | null }

async function sample(ascending: boolean): Promise<Sealed[]> {
  const db = createSupabaseAdminClient()
  const order = { ascending }
  // nosemgrep: no-admin-client-query-without-org-filter — the key is the installation's: no organisation asks, and nothing read leaves
  const engines = db.from('engine_connections').select('api_key_ciphertext').order('created_at', order)
  // nosemgrep: no-admin-client-query-without-org-filter — the key is the installation's: no organisation asks, and nothing read leaves
  const accounts = db.from('publishing_accounts').select('token_ciphertext, refresh_ciphertext').order('connected_at', order)
  const [fromEngines, fromAccounts] = await Promise.all([engines.limit(SAMPLE), accounts.limit(SAMPLE)])
  if (fromEngines.error) throw new Unread('engine_connections.api_key_ciphertext')
  if (fromAccounts.error) throw new Unread('publishing_accounts.token_ciphertext')
  return [
    ...fromEngines.data.map((row) => ({ column: 'engine_connections.api_key_ciphertext', value: row.api_key_ciphertext })),
    ...fromAccounts.data.flatMap((row) => [
      { column: 'publishing_accounts.token_ciphertext', value: row.token_ciphertext },
      { column: 'publishing_accounts.refresh_ciphertext', value: row.refresh_ciphertext },
    ]),
  ]
}

/** A read that failed, by the column it was for: the database's own words stay out of the log. */
class Unread extends Error {}

/** A row without a value in a column has nothing sealed there to try. */
function isShut({ value }: Sealed): boolean {
  if (!value) return false
  try {
    decryptSecret(value)
    return false
  } catch {
    return true
  }
}

async function ask(): Promise<boolean> {
  try {
    const ends = await within(LIMIT_MS, () => Promise.all([sample(true), sample(false)]))
    const shut = ends.flat().find(isShut)
    if (shut) console.warn(`[health] a sealed value does not open: ${shut.column}`)
    return !shut
  } catch (error) {
    const what = error instanceof Unread ? `: ${error.message}` : ''
    console.warn(`[health] a sealed column could not be read${what}`)
    return false
  }
}

export const sealedOpens = keptAnswer(ask)
