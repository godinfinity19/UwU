import 'server-only'

import { z } from 'zod'

import { decryptSecret, encryptSecret, isSealedWithActiveKey, keyFingerprint } from './encryption'
import { getEncryptionKey, getPreviousEncryptionKey } from '@/lib/env'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import type { Database } from '@/types/db'

/**
 * Re-seal every stored secret under the ACTIVE encryption key.
 *
 * ## The runbook this is the third step of
 *
 *   1. Generate a new 32-byte key:
 *      `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
 *   2. In the Worker's secrets (Cloudflare → Workers → uwumat9-app → Settings →
 *      Variables and Secrets): save the CURRENT value — from the offline copy,
 *      since a Worker secret cannot be read back — as
 *      `TOKEN_ENCRYPTION_KEY_PREVIOUS`, and the NEW one as `TOKEN_ENCRYPTION_KEY`.
 *      Cloudflare applies secrets at once. Nothing breaks at this point — old
 *      rows are still readable through the previous key.
 *   3. Run this (Settings → Encryption key rotation; platform administrators
 *      only, `SEC-40`). Every row is rewritten under the new key.
 *   4. Delete `TOKEN_ENCRYPTION_KEY_PREVIOUS`. The old key can now open nothing.
 *
 * ## Why it is written to be re-runnable
 *
 * A rotation touches every secret in the product, and it can be interrupted —
 * a timeout, a restart, a transient Postgres error. So the unit of work is one
 * row, rows already sealed by the active key are skipped, and a row that cannot
 * be decrypted is REPORTED and left exactly as it was. Running it twice is
 * cheap; running it after a failure resumes rather than restarts.
 *
 * There is no partial write: a row is only updated once every one of its
 * ciphertext columns has been re-sealed in memory.
 *
 * Scope is deliberately global rather than per-org — the key is a property of
 * the deployment, not of a tenant, so rotating it for one org and not another
 * would leave the system in a state no runbook step could describe.
 */

type Tables = Database['public']['Tables']
type RotatableTable = 'org_secrets' | 'engine_connections' | 'publishing_accounts' | 'source_channels' | 'portability_grants' | 'portability_exports'

/** a column of `T` whose NAME says it holds ciphertext — so a typo here is a type error */
type CiphertextColumn<T extends RotatableTable> = Extract<keyof Tables[T]['Row'], `${string}_ciphertext`>

/**
 * A table and its encrypted columns. A union over the tables, so each entry's
 * columns are checked against ITS row type (`engine_connections` cannot list
 * `value_ciphertext`).
 */
export type RotationTarget = {
  [T in RotatableTable]: { table: T; columns: readonly CiphertextColumn<T>[] }
}[RotatableTable]

/**
 * The complete inventory of encrypted-at-rest columns the product reads.
 *
 * If a column is ever added and NOT listed here, rotation silently leaves it
 * behind — it keeps working until the previous key is removed in step 4, and
 * then fails in production with data nobody can read. `rotate.test.ts` reads
 * the migrations and fails when a `*_ciphertext` column of any table it does
 * not name dormant is missing from this list (ISSUES `SEC-8`, `BUG-26`).
 *
 * `n8n_connections` is deliberately absent: its rows were copied into
 * `engine_connections` by migration 0016 and nothing reads the old table any
 * more (ADR-061). Rotating ciphertext nobody decrypts would only make the
 * dormant copy look current.
 */
export const ROTATION_TARGETS: readonly RotationTarget[] = [
  { table: 'org_secrets', columns: ['value_ciphertext'] },
  { table: 'engine_connections', columns: ['api_key_ciphertext', 'webhook_secret_ciphertext'] },
  // the refresh token Google and TikTok renew from (0024, ADR-118); null on a Meta row, which the loop skips
  { table: 'publishing_accounts', columns: ['token_ciphertext', 'refresh_ciphertext'] },
  // the secret YouTube's hub signs a source channel's notifications with (0028); null until the watch subscribes
  { table: 'source_channels', columns: ['websub_secret_ciphertext'] },
  // a grant to export videos from Google, and a finished export's signed addresses (0049)
  { table: 'portability_grants', columns: ['token_ciphertext', 'refresh_ciphertext'] },
  { table: 'portability_exports', columns: ['addresses_ciphertext'] },
]

export type RotationFailure = {
  table: string
  id: string
  column: string
  reason: string
}

export type RotationReport = {
  /** fingerprint of the key everything is now sealed with */
  activeKeyId: string
  /** whether a retiring key is still configured (step 4 not done yet) */
  previousKeyConfigured: boolean
  /** ciphertext values examined */
  scanned: number
  /** values re-sealed under the active key */
  rewritten: number
  /** values already current — skipped */
  alreadyCurrent: number
  failures: RotationFailure[]
}

export async function rotateEncryptedColumns(): Promise<RotationReport> {
  const db = createSupabaseAdminClient()

  const report: RotationReport = {
    activeKeyId: keyFingerprint(getEncryptionKey()),
    previousKeyConfigured: getPreviousEncryptionKey() !== null,
    scanned: 0,
    rewritten: 0,
    alreadyCurrent: 0,
    failures: [],
  }

  for (const target of ROTATION_TARGETS) {
    const { data, error } = await db.from(target.table).select(['id', ...target.columns].join(','))
    if (error) {
      report.failures.push({
        table: target.table,
        id: '—',
        column: '*',
        reason: `read failed: ${error.message}`,
      })
      continue
    }

    /* A dynamic column list types the result as an error string, so the rows
       are VALIDATED here rather than cast: an id, and nullable strings. */
    const rows = sealedRowsSchema.safeParse(data ?? [])
    if (!rows.success) {
      report.failures.push({ table: target.table, id: '—', column: '*', reason: 'read returned an unexpected shape' })
      continue
    }

    for (const row of rows.data) {
      const id = row.id
      const resealed: Record<string, string> = {}
      let rowFailed = false

      for (const column of target.columns) {
        const value = row[column]
        if (typeof value !== 'string' || value === '') continue // nullable column, nothing sealed in it
        report.scanned += 1

        if (isSealedWithActiveKey(value)) {
          report.alreadyCurrent += 1
          continue
        }

        try {
          resealed[column] = encryptSecret(decryptSecret(value))
        } catch (e) {
          rowFailed = true
          report.failures.push({
            table: target.table,
            id,
            column,
            reason: e instanceof Error ? e.message : String(e),
          })
        }
      }

      /* All-or-nothing per row. Half-rotating a row would leave one column on
         the new key and one on the old, and step 4 would then break the half
         nobody noticed. */
      const written = Object.keys(resealed)
      if (rowFailed || written.length === 0) continue

      const writeError = await writeResealed(db, target, id, resealed)
      if (writeError) {
        report.failures.push({
          table: target.table,
          id,
          column: written.join('+'),
          reason: `write failed: ${writeError}`,
        })
        continue
      }
      report.rewritten += written.length
    }
  }

  return report
}

const sealedRowsSchema = z.array(
  z.object({ id: z.union([z.string(), z.number()]).transform(String) }).catchall(z.string().nullable()),
)

/** the subset of `values` whose keys are `columns` — typed by the columns, so the patch fits the table */
function pickColumns<C extends string>(columns: readonly C[], values: Readonly<Record<string, string>>): Partial<Record<C, string>> {
  const out: Partial<Record<C, string>> = {}
  for (const column of columns) {
    const value = values[column]
    if (value !== undefined) out[column] = value
  }
  return out
}

/**
 * One `update` per table. The switch is what lets the compiler check each patch
 * against ITS table: a loop over a union of tables cannot correlate a table with
 * its own column names, and a cast would hide exactly the mistake this guards.
 */
async function writeResealed(
  db: ReturnType<typeof createSupabaseAdminClient>,
  target: RotationTarget,
  id: string,
  resealed: Readonly<Record<string, string>>,
): Promise<string | null> {
  switch (target.table) {
    case 'org_secrets': {
      const { error } = await db.from('org_secrets').update(pickColumns(target.columns, resealed)).eq('id', id)
      return error?.message ?? null
    }
    case 'engine_connections': {
      const { error } = await db.from('engine_connections').update(pickColumns(target.columns, resealed)).eq('id', id)
      return error?.message ?? null
    }
    case 'publishing_accounts': {
      const { error } = await db.from('publishing_accounts').update(pickColumns(target.columns, resealed)).eq('id', id)
      return error?.message ?? null
    }
    case 'source_channels': {
      const { error } = await db.from('source_channels').update(pickColumns(target.columns, resealed)).eq('id', id)
      return error?.message ?? null
    }
    case 'portability_grants': {
      const { error } = await db.from('portability_grants').update(pickColumns(target.columns, resealed)).eq('id', id)
      return error?.message ?? null
    }
    case 'portability_exports': {
      const { error } = await db.from('portability_exports').update(pickColumns(target.columns, resealed)).eq('id', id)
      return error?.message ?? null
    }
  }
}
