#!/usr/bin/env node
/**
 * Read the n8n connection out of Postgres and decrypt its two credentials.
 *
 * ## Why this file does not print what it decrypts (SEC-27)
 *
 * It used to end with:
 *
 *     console.log('N8N_API_KEY='   + decrypt(r.api_key_ciphertext))
 *     console.log('SHARED_SECRET=' + decrypt(r.secret_ciphertext))
 *
 * The variables were protected; the terminal was not. Every run wrote two live
 * credentials into shell history, into scrollback, into any screenshot of that
 * window, and into the transcript of whatever assistant was watching. Two rows
 * of the owner's rotation register — the n8n API key and `N8N_SHARED_SECRET` —
 * were burned by the act of *reading* them, which meant rotating them before
 * this fix was pointless: the next run re-burned them.
 *
 * So the values go to a file with mode `600` and only the **path** is printed.
 * This is the same shape `media-worker/deploy.sh` was given in `fe5b8b5`
 * (`NAME -> path (cat it when you need it)`) — deliberately the same, because
 * two different conventions for "here is where the secret went" is how one of
 * them gets forgotten.
 *
 * ## Why it understands two envelope formats (SEC-12)
 *
 * It parsed `v1` only — four dot-separated parts. The current format is
 * `v2.<keyId>.<iv>.<tag>.<data>`, five parts, written by
 * `app/src/lib/crypto/encryption.ts`. Handed a v2 row, the old destructuring
 * silently bound the wrong fields and failed inside the cipher with a message
 * about authentication rather than about format. The first
 * `TOKEN_ENCRYPTION_KEY` rotation rewrites these very rows to v2 — so this
 * script, the operator's only way to read the n8n credentials, would have
 * broken *at the exact moment* it was needed to confirm the rotation worked.
 *
 * An unrecognised envelope now throws **naming the version it saw**. It does not
 * fall through to a v1 attempt: guessing produces a misleading authentication
 * error for what is actually a format problem, which is the failure mode being
 * removed.
 *
 * Usage:
 *   PGHOST=… PGUSER=… PGPASSWORD=… ENC_KEY=<base64 32 bytes> node getn8n.mjs
 *   ENC_KEY_PREVIOUS=…   optional; set during a key rotation so rows sealed by
 *                        either key can still be read.
 *   OUT=<path>           optional; defaults to ./.n8n-credentials
 */

import pg from 'pg'
import { chmodSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { decryptEnvelope } from './envelope.mjs'

function decryptionKeys() {
  const read = (name) => {
    const raw = process.env[name]
    if (!raw) return null
    const key = Buffer.from(raw, 'base64')
    if (key.length !== 32) throw new Error(`${name} must be 32 bytes base64; got ${key.length}.`)
    return key
  }
  const active = read('ENC_KEY')
  if (!active) throw new Error('ENC_KEY is not set.')
  const previous = read('ENC_KEY_PREVIOUS')
  return previous ? [active, previous] : [active]
}

async function main() {
  const keys = decryptionKeys()
  const outPath = resolve(process.env.OUT || '.n8n-credentials')

  const client = new pg.Client({
    host: process.env.PGHOST,
    port: Number(process.env.PGPORT || 5432),
    user: process.env.PGUSER,
    password: process.env.PGPASSWORD,
    database: process.env.PGDATABASE || 'postgres',
    /* SEC-29 — still open, deliberately not changed here. See the report:
       verifying the pooler's certificate cannot be tested without production
       credentials, and flipping it blind would break the operator's only way to
       read these values at the exact moment they need it. Tracked, not hidden. */
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20000,
  })

  await client.connect()
  try {
    const { rows } = await client.query(
      'select base_url, api_key_ciphertext, secret_ciphertext from public.n8n_connections limit 1',
    )
    const row = rows[0] || {}

    const lines = [
      `BASE_URL=${row.base_url || ''}`,
      `N8N_API_KEY=${row.api_key_ciphertext ? decryptEnvelope(row.api_key_ciphertext, keys) : ''}`,
      `N8N_SHARED_SECRET=${row.secret_ciphertext ? decryptEnvelope(row.secret_ciphertext, keys) : ''}`,
      '',
    ]

    /* `mode` only applies when the file is CREATED, so chmod unconditionally —
       otherwise a re-run silently keeps whatever permissions the file already had. */
    writeFileSync(outPath, lines.join('\n'), { mode: 0o600 })
    chmodSync(outPath, 0o600)

    console.log(`n8n credentials -> ${outPath}   (cat it when you need it)`)
    console.log(`BASE_URL        = ${row.base_url || '(none)'}`)
    console.log(`rows found      = ${rows.length}`)
    console.log('')
    console.log('Nothing secret was printed. Delete the file when you are done:')
    console.log(`  shred -u ${outPath}   # or: rm ${outPath}`)
  } finally {
    await client.end()
  }
}

/* Importable for tests without opening a database connection. */
if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}`) {
  await main()
}
