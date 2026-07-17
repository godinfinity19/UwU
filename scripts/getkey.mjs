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
import crypto from 'node:crypto'

const ORG_ID = '00000000-0000-0000-0000-000000000001'

function encryptionKey() {
  const raw = process.env.TOKEN_ENCRYPTION_KEY
  if (!raw) throw new Error('TOKEN_ENCRYPTION_KEY is not set')
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) throw new Error('TOKEN_ENCRYPTION_KEY must decode to 32 bytes')
  return key
}

/** Inverse of the app's encryptSecret — format: v1.<iv>.<tag>.<data> (base64url). */
function decryptSecret(ciphertext) {
  const [version, iv, tag, data] = ciphertext.split('.')
  if (version !== 'v1') throw new Error(`unexpected ciphertext version: ${version}`)
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'))
  decipher.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8')
}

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
