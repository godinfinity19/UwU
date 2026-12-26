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
 * ## Why it writes only over what it read
 *
 * The product goes on while the key is turned: a sign-in is renewed, an account
 * is connected again. So a row is written only while it still holds what was
 * read (the ciphertext itself, or the table's `updated_at` where the ciphertext
 * is too long to name in a request). One that moved is read and sealed again,
 * `WRITE_ATTEMPTS` times at most, and what still moved is counted as `unsettled`.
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
  [T in RotatableTable]: {
    table: T
    columns: readonly CiphertextColumn<T>[]
    /** compared in place of the ciphertext, which a write names in its address: for values too long for one */
    version?: 'updated_at'
  }
}[RotatableTable]

/**
 * The one row of `org_secrets` the vault key never sealed: settings handed to a new server, sealed to that server's
 * key. Passed over by this name and counted; every other row that cannot be opened is a failure.
 */
const HANDOVER_ROW_KEY = 'handover.sealed_settings'

/** How many times a row that keeps changing is read and written before it is left for the next run. */
const WRITE_ATTEMPTS = 3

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
  // up to 500 addresses of 4096 characters each, so compared by the row's version
  { table: 'portability_exports', columns: ['addresses_ciphertext'], version: 'updated_at' },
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
  /** values left as they were because their row changed at every try: run again */
  unsettled: number
  /** rows the vault key never sealed, left alone by name */
  passedOver: number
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
    unsettled: 0,
    passedOver: 0,
    failures: [],
  }

  for (const target of ROTATION_TARGETS) {
    const rows = await readSealed(db, target)
    if (typeof rows === 'string') {
      report.failures.push({ table: target.table, id: '—', column: '*', reason: rows })
      continue
    }
    for (const row of rows) {
      if (target.table === 'org_secrets' && row.key === HANDOVER_ROW_KEY) report.passedOver += 1
      else await resealRow(db, target, row, report)
    }
  }

  return report
}

type Db = ReturnType<typeof createSupabaseAdminClient>

const sealedRowsSchema = z.array(
  z.object({ id: z.union([z.string(), z.number()]).transform(String) }).catchall(z.string().nullable()),
)

type SealedRow = z.infer<typeof sealedRowsSchema>[number]

/** The table's sealed rows, or the one of them named; why they could not be read, as a string. */
async function readSealed(db: Db, target: RotationTarget, id?: string): Promise<SealedRow[] | string> {
  const named = target.table === 'org_secrets' ? ['key'] : []
  const columns = ['id', ...named, ...target.columns, ...(target.version ? [target.version] : [])].join(',')
  const query = db.from(target.table).select(columns)
  const { data, error } = await (id === undefined ? query : query.eq('id', id))
  if (error) return `read failed: ${error.message}`
  /* A dynamic column list types the result as an error string, so the rows
     are VALIDATED here rather than cast: an id, and nullable strings. */
  const rows = sealedRowsSchema.safeParse(data ?? [])
  return rows.success ? rows.data : 'read returned an unexpected shape'
}

type Resealed = {
  readonly values: Record<string, string>
  readonly scanned: number
  readonly alreadyCurrent: number
  readonly failures: RotationFailure[]
}

/** A row's values sealed again in memory, under the active key. */
function reseal(target: RotationTarget, row: SealedRow): Resealed {
  const values: Record<string, string> = {}
  const failures: RotationFailure[] = []
  let scanned = 0
  let alreadyCurrent = 0
  for (const column of target.columns) {
    const value = row[column]
    if (typeof value !== 'string' || value === '') continue // nullable column, nothing sealed in it
    scanned += 1
    if (isSealedWithActiveKey(value)) {
      alreadyCurrent += 1
      continue
    }
    try {
      values[column] = encryptSecret(decryptSecret(value))
    } catch (e) {
      failures.push({ table: target.table, id: row.id, column, reason: e instanceof Error ? e.message : String(e) })
    }
  }
  return { values, scanned, alreadyCurrent, failures }
}

/**
 * One row, sealed and written; read and sealed again while it changes under the write. The report counts the row as
 * it was last read, and not at all once it is gone.
 */
async function resealRow(db: Db, target: RotationTarget, read: SealedRow, report: RotationReport): Promise<void> {
  let row = read
  for (let attempt = 1; ; attempt += 1) {
    const { values, scanned, alreadyCurrent, failures } = reseal(target, row)
    const written = Object.keys(values)
    const tally = (): void => {
      report.scanned += scanned
      report.alreadyCurrent += alreadyCurrent
      report.failures.push(...failures)
    }
    const failed = (reason: string): void => {
      tally()
      report.failures.push({ table: target.table, id: row.id, column: written.join('+'), reason })
    }
    /* All-or-nothing per row. Half-rotating a row would leave one column on
       the new key and one on the old, and step 4 would then break the half
       nobody noticed. */
    if (failures.length > 0 || written.length === 0) return tally()

    const moved = await writeResealed(db, target, row, values)
    if (typeof moved === 'string') return failed(`write failed: ${moved}`)
    if (moved) {
      tally()
      report.rewritten += written.length
      return
    }
    const again = await readSealed(db, target, row.id)
    if (typeof again === 'string') return failed(again)
    const [next] = again
    if (!next) return
    if (attempt === WRITE_ATTEMPTS) {
      tally()
      report.unsettled += written.length
      return
    }
    row = next
  }
}

/** the subset of `values` whose keys are `columns` — typed by the columns, so the patch fits the table */
function pickColumns<C extends string>(columns: readonly C[], values: Readonly<Record<string, string>>): Partial<Record<C, string>> {
  const out: Partial<Record<C, string>> = {}
  for (const column of columns) {
    const value = values[column]
    if (value !== undefined) out[column] = value
  }
  return out
}

/** What the row must still hold for the write to take it: each value about to be replaced, or the row's version. */
function asRead(target: RotationTarget, row: SealedRow, values: Readonly<Record<string, string>>): [string, string][] {
  const compared = target.version ? [target.version] : Object.keys(values)
  return compared.map((column) => [column, String(row[column])])
}

/**
 * One `update` per table. The switch is what lets the compiler check each patch
 * against ITS table: a loop over a union of tables cannot correlate a table with
 * its own column names, and a cast would hide exactly the mistake this guards.
 * True when the row was written, false when it no longer holds what was read;
 * the database's words when it refused.
 */
async function writeResealed(
  db: Db,
  target: RotationTarget,
  row: SealedRow,
  values: Readonly<Record<string, string>>,
): Promise<boolean | string> {
  const unchanged = asRead(target, row, values)
  const onlyAsRead = <Q extends { filter(column: string, operator: 'eq', value: string): Q }>(query: Q): Q =>
    unchanged.reduce((narrowed, [column, value]) => narrowed.filter(column, 'eq', value), query)
  const answer = ({ data, error }: { data: unknown[] | null; error: { message: string } | null }): boolean | string =>
    error ? error.message : (data ?? []).length > 0

  switch (target.table) {
    case 'org_secrets':
      return answer(await onlyAsRead(db.from('org_secrets').update(pickColumns(target.columns, values)).eq('id', row.id)).select('id'))
    case 'engine_connections':
      return answer(await onlyAsRead(db.from('engine_connections').update(pickColumns(target.columns, values)).eq('id', row.id)).select('id'))
    case 'publishing_accounts':
      return answer(await onlyAsRead(db.from('publishing_accounts').update(pickColumns(target.columns, values)).eq('id', row.id)).select('id'))
    case 'source_channels':
      return answer(await onlyAsRead(db.from('source_channels').update(pickColumns(target.columns, values)).eq('id', row.id)).select('id'))
    case 'portability_grants':
      return answer(await onlyAsRead(db.from('portability_grants').update(pickColumns(target.columns, values)).eq('id', row.id)).select('id'))
    case 'portability_exports':
      return answer(await onlyAsRead(db.from('portability_exports').update(pickColumns(target.columns, values)).eq('id', row.id)).select('id'))
  }
}
