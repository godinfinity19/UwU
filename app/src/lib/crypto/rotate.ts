import 'server-only'

import { decryptSecret, encryptSecret, isSealedWithActiveKey, keyFingerprint } from './encryption'
import { getEncryptionKey, getPreviousEncryptionKey } from '@/lib/env'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'

/**
 * Re-seal every stored secret under the ACTIVE encryption key.
 *
 * ## The runbook this is the third step of
 *
 *   1. Generate a new 32-byte key:
 *      `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
 *   2. In the server's `.env`: move the CURRENT value to
 *      `TOKEN_ENCRYPTION_KEY_PREVIOUS`, put the NEW one in `TOKEN_ENCRYPTION_KEY`,
 *      and redeploy. Nothing breaks at this point — old rows are still readable
 *      through the previous key.
 *   3. Run this (Settings → «تدوير مفتاح التشفير»). Every row is rewritten under
 *      the new key.
 *   4. Delete `TOKEN_ENCRYPTION_KEY_PREVIOUS` and redeploy. The old key can now
 *      open nothing.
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

/** One encrypted column, addressed by table and primary key. */
export type RotationTarget = { table: 'org_secrets' | 'engine_connections'; columns: string[] }

/**
 * The complete inventory of encrypted-at-rest columns the product reads.
 *
 * If a column is ever added and NOT listed here, rotation silently leaves it
 * behind — it keeps working until the previous key is removed in step 4, and
 * then fails in production with data nobody can read. `rotate.test.ts` reads
 * the migrations and fails when a `*_ciphertext` column on a live table is
 * missing from this list (ISSUES `SEC-8`).
 *
 * `n8n_connections` is deliberately absent: its rows were copied into
 * `engine_connections` by migration 0016 and nothing reads the old table any
 * more (ADR-061). Rotating ciphertext nobody decrypts would only make the
 * dormant copy look current.
 */
export const ROTATION_TARGETS: readonly RotationTarget[] = [
  { table: 'org_secrets', columns: ['value_ciphertext'] },
  { table: 'engine_connections', columns: ['api_key_ciphertext', 'webhook_secret_ciphertext'] },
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

    for (const row of (data ?? []) as unknown as Array<Record<string, string | null>>) {
      const id = String(row.id)
      const patch: Record<string, string> = {}
      let rowFailed = false

      for (const column of target.columns) {
        const value = row[column]
        if (!value) continue // nullable column, nothing sealed in it
        report.scanned += 1

        if (isSealedWithActiveKey(value)) {
          report.alreadyCurrent += 1
          continue
        }

        try {
          patch[column] = encryptSecret(decryptSecret(value))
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
      if (rowFailed || Object.keys(patch).length === 0) continue

      const { error: writeError } = await db.from(target.table).update(patch).eq('id', id)
      if (writeError) {
        report.failures.push({
          table: target.table,
          id,
          column: Object.keys(patch).join('+'),
          reason: `write failed: ${writeError.message}`,
        })
        continue
      }
      report.rewritten += Object.keys(patch).length
    }
  }

  return report
}
