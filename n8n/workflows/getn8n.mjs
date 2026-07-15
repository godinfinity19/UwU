import pg from 'pg'
import crypto from 'node:crypto'
const KEY = Buffer.from(process.env.ENC_KEY, 'base64')
function decrypt(p) {
  const [v, iv, tag, data] = p.split('.')
  const d = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(iv, 'base64url'))
  d.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8')
}
const c = new pg.Client({
  host: process.env.PGHOST, port: 5432, user: process.env.PGUSER,
  password: process.env.PGPASSWORD, database: 'postgres',
  ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 20000,
})
await c.connect()
const { rows } = await c.query('select base_url, api_key_ciphertext, secret_ciphertext from public.n8n_connections limit 1')
const r = rows[0] || {}
console.log('BASE_URL=' + (r.base_url || '(none)'))
console.log('N8N_API_KEY=' + (r.api_key_ciphertext ? decrypt(r.api_key_ciphertext) : '(none)'))
console.log('SHARED_SECRET=' + (r.secret_ciphertext ? decrypt(r.secret_ciphertext) : '(none)'))
await c.end()
