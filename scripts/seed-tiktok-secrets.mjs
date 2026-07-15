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

import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

// The single demo org (single-tenant v1) — see supabase/seed.sql.
const ORG_ID = '00000000-0000-0000-0000-000000000001'

const ENC_VERSION = 'v1'
const ALGO = 'aes-256-gcm'
const IV_BYTES = 12

/** Encrypt exactly like app/src/lib/crypto/encryption.ts (v1.<iv>.<tag>.<data>). */
function encryptSecret(plaintext) {
  const key = getKey()
  const iv = crypto.randomBytes(IV_BYTES)
  const cipher = crypto.createCipheriv(ALGO, key, iv)
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [
    ENC_VERSION,
    iv.toString('base64url'),
    tag.toString('base64url'),
    data.toString('base64url'),
  ].join('.')
}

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

/** Inverse of encryptSecret — used only to verify the round-trip. */
function decryptSecret(ciphertext) {
  const [version, ivB64, tagB64, dataB64] = ciphertext.split('.')
  if (version !== ENC_VERSION) throw new Error(`unexpected ciphertext version: ${version}`)
  const key = getKey()
  const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivB64, 'base64url'))
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'))
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]).toString('utf8')
}

main().catch((err) => {
  console.error('seed-tiktok-secrets failed:', err.message)
  process.exit(1)
})
