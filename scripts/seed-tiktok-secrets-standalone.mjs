/**
 * Zero-dependency variant of seed-tiktok-secrets: seeds the TikTok Client Key +
 * Secret into the encrypted org_secrets vault using ONLY node built-ins
 * (node:crypto + global fetch). No @supabase/supabase-js — so it runs inside the
 * standalone Next.js container where that package lives under
 * .next/standalone/node_modules and isn't resolvable from an ad-hoc script.
 *
 * It talks to Supabase over the PostgREST HTTP API with the service-role key
 * (same encrypt format + upsert the app's setSecret uses). Secrets come from env
 * (never CLI args). Prints key names + status only, never the values.
 *
 * Run (inside the container):
 *   docker exec \
 *     -e TIKTOK_CLIENT_KEY=... -e TIKTOK_CLIENT_SECRET=... \
 *     reels-factory-web-1 node /app/seed.mjs
 * (SUPABASE_URL / SERVICE_ROLE_KEY / TOKEN_ENCRYPTION_KEY come from the
 *  container's own .env — this script reads them from process.env.)
 */

import crypto from 'node:crypto'

const ORG_ID = '00000000-0000-0000-0000-000000000001'
const ENC_VERSION = 'v1'
const ALGO = 'aes-256-gcm'
const IV_BYTES = 12

function getKey() {
  const raw = process.env.TOKEN_ENCRYPTION_KEY
  if (!raw) throw new Error('TOKEN_ENCRYPTION_KEY is not set in the environment.')
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) throw new Error(`TOKEN_ENCRYPTION_KEY must decode to 32 bytes (got ${key.length}).`)
  return key
}

function encryptSecret(plaintext) {
  const key = getKey()
  const iv = crypto.randomBytes(IV_BYTES)
  const cipher = crypto.createCipheriv(ALGO, key, iv)
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [ENC_VERSION, iv.toString('base64url'), tag.toString('base64url'), data.toString('base64url')].join('.')
}

function decryptSecret(ciphertext) {
  const [version, ivB64, tagB64, dataB64] = ciphertext.split('.')
  if (version !== ENC_VERSION) throw new Error(`unexpected ciphertext version: ${version}`)
  const key = getKey()
  const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivB64, 'base64url'))
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'))
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]).toString('utf8')
}

function requireEnv(name) {
  const v = process.env[name]
  if (!v || !v.trim()) throw new Error(`${name} is required.`)
  return v.trim()
}

async function main() {
  const supabaseUrl = requireEnv('NEXT_PUBLIC_SUPABASE_URL').replace(/\/+$/, '')
  const serviceKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY')
  const clientKey = requireEnv('TIKTOK_CLIENT_KEY')
  const clientSecret = requireEnv('TIKTOK_CLIENT_SECRET')

  const headers = {
    apikey: serviceKey,
    authorization: `Bearer ${serviceKey}`,
    'content-type': 'application/json',
    // Upsert on the (org_id, key) unique constraint.
    prefer: 'resolution=merge-duplicates,return=minimal',
  }

  const rows = [
    { org_id: ORG_ID, key: 'tiktok_client_key', value_ciphertext: encryptSecret(clientKey), meta: {} },
    { org_id: ORG_ID, key: 'tiktok_client_secret', value_ciphertext: encryptSecret(clientSecret), meta: {} },
  ]

  const upsertRes = await fetch(`${supabaseUrl}/rest/v1/org_secrets?on_conflict=org_id,key`, {
    method: 'POST',
    headers,
    body: JSON.stringify(rows),
  })
  if (!upsertRes.ok) {
    throw new Error(`upsert failed (${upsertRes.status}): ${await upsertRes.text()}`)
  }

  // Verify round-trip: read each row back + decrypt (never printed).
  for (const r of rows) {
    const q = `${supabaseUrl}/rest/v1/org_secrets?org_id=eq.${ORG_ID}&key=eq.${r.key}&select=value_ciphertext`
    const readRes = await fetch(q, { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } })
    if (!readRes.ok) throw new Error(`read-back failed for ${r.key} (${readRes.status})`)
    const [got] = await readRes.json()
    const ok = got && decryptSecret(got.value_ciphertext).length > 0
    console.log(`  ${r.key}: ${ok ? 'stored + verified ✅' : 'FAILED ❌'}`)
  }

  console.log('TikTok secrets seeded into the vault.')
}

main().catch((err) => {
  console.error('seed failed:', err.message)
  process.exit(1)
})
