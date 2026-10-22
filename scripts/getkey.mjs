/**
 * Print the org's decrypted n8n API key from the encrypted vault.
 *
 * WHY: installing the unified workflow needs the n8n API key, which is stored
 * AES-256-GCM encrypted in `n8n_connections`. Running this INSIDE the dashboard
 * container (which already holds TOKEN_ENCRYPTION_KEY + the service-role key)
 * lets the deploy pipe the key straight into the builder, so the plaintext never
 * reaches a shell history, a log, or this repo.
 *
 * Zero dependencies (node built-ins + fetch) so it runs in the standalone image,
 * where the app's own node_modules aren't resolvable from an ad-hoc script.
 *
 * Used by scripts/remote-deploy.sh. Not part of the app bundle.
 */
/* The repo's one envelope reader: v1 and v2 (a rotated row is v2 and the old
   v1-only parser here would have broken this script at the exact moment the
   rotation needed confirming), with the GCM tag length pinned (SEC-28). */
import { decryptEnvelope } from '../n8n/workflows/envelope.mjs'

const ORG_ID = '00000000-0000-0000-0000-000000000001'

function encryptionKey() {
  const raw = process.env.TOKEN_ENCRYPTION_KEY
  if (!raw) throw new Error('TOKEN_ENCRYPTION_KEY is not set')
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) throw new Error('TOKEN_ENCRYPTION_KEY must decode to 32 bytes')
  return key
}

/** Inverse of the app's encryptSecret — reads `v1.<iv>.<tag>.<data>` and `v2.<keyId>.…`. */
const decryptSecret = (ciphertext) => decryptEnvelope(ciphertext, [encryptionKey()])

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '')
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!supabaseUrl || !serviceKey) throw new Error('Supabase env missing')

const res = await fetch(
  `${supabaseUrl}/rest/v1/n8n_connections?org_id=eq.${ORG_ID}&select=api_key_ciphertext`,
  { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } },
)
if (!res.ok) throw new Error(`vault read failed: ${res.status}`)
const [row] = await res.json()
if (!row?.api_key_ciphertext) throw new Error('no n8n API key stored for this org')

// stdout only — the caller captures it into an env var.
process.stdout.write(decryptSecret(row.api_key_ciphertext))
