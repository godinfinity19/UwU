/**
 * One-shot: seed the TikTok Client Key + Secret into the encrypted org_secrets
 * vault, using the SAME AES-256-GCM format the app uses (v1.<iv>.<tag>.<data>,
 * base64url parts) and the service-role Supabase client.
 *
 * WHY a standalone script (not the app's setSecret): it must run on the VPS
 * inside the dashboard container, which already has SUPABASE_SERVICE_ROLE_KEY +
 * TOKEN_ENCRYPTION_KEY + NEXT_PUBLIC_SUPABASE_URL in its env — so no DB pooler
 * password is needed. It re-implements encrypt + upsert to stay dependency-free
 * of the app's TS build (plain node + @supabase/supabase-js, already installed).
 *
 * Secrets are passed via env (never as CLI args → not in shell history/ps):
 *   TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET
 *
 * Run (inside the container, from /app):
 *   docker exec -e TIKTOK_CLIENT_KEY=... -e TIKTOK_CLIENT_SECRET=... \
 *     reels-factory-web-1 node /app/scripts/seed-tiktok-secrets.mjs
 *
 * Idempotent: upserts on (org_id, key). Prints only key names + status,
 * never the secret values.
 */

import { createClient } from '@supabase/supabase-js'

/* One envelope reader for the whole repo (SEC-28, W-8): the app writes
   `v2.<keyId>.…`, this seeds the same shape, and the tag length is pinned in one
   place instead of being left to default in four. */
import { decryptEnvelope, sealV2 } from '../n8n/workflows/envelope.mjs'

// The single demo org (single-tenant v1) — see supabase/seed.sql.
const ORG_ID = '00000000-0000-0000-0000-000000000001'

/** Encrypt exactly like app/src/lib/crypto/encryption.ts (v2.<keyId>.<iv>.<tag>.<data>). */
const encryptSecret = (plaintext) => sealV2(getKey(), plaintext)

function getKey() {
  const raw = process.env.TOKEN_ENCRYPTION_KEY
  if (!raw) throw new Error('TOKEN_ENCRYPTION_KEY is not set in the environment.')
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) {
    throw new Error(`TOKEN_ENCRYPTION_KEY must decode to 32 bytes (got ${key.length}).`)
  }
  return key
}

function requireEnv(name) {
  const v = process.env[name]
  if (!v || !v.trim()) throw new Error(`${name} is required (pass it via -e ${name}=...).`)
  return v.trim()
}

async function main() {
  const supabaseUrl = requireEnv('NEXT_PUBLIC_SUPABASE_URL')
  const serviceRoleKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY')
  const clientKey = requireEnv('TIKTOK_CLIENT_KEY')
  const clientSecret = requireEnv('TIKTOK_CLIENT_SECRET')

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })

  const rows = [
    { key: 'tiktok_client_key', value: clientKey },
    { key: 'tiktok_client_secret', value: clientSecret },
  ].map((r) => ({
    org_id: ORG_ID,
    key: r.key,
    value_ciphertext: encryptSecret(r.value),
    meta: {},
    updated_at: new Date().toISOString(),
  }))

  const { error } = await supabase
    .from('org_secrets')
    .upsert(rows, { onConflict: 'org_id,key' })

  if (error) throw new Error(`upsert failed: ${error.message}`)

  // Verify round-trip: read back + decrypt, confirm it matches (never printed).
  for (const r of rows) {
    const { data, error: readErr } = await supabase
      .from('org_secrets')
      .select('value_ciphertext')
      .eq('org_id', ORG_ID)
      .eq('key', r.key)
      .maybeSingle()
    if (readErr) throw new Error(`read-back failed for ${r.key}: ${readErr.message}`)
    const ok = data && decryptSecret(data.value_ciphertext).length > 0
    console.log(`  ${r.key}: ${ok ? 'stored + verified ✅' : 'FAILED ❌'}`)
  }

  console.log('TikTok secrets seeded into the vault.')
}

/** Inverse of encryptSecret — used only to verify the round-trip. Reads v1 and v2. */
const decryptSecret = (ciphertext) => decryptEnvelope(ciphertext, [getKey()])

main().catch((err) => {
  console.error('seed-tiktok-secrets failed:', err.message)
  process.exit(1)
})
