// Minimal AWS SigV4 PutObject for Cloudflare R2 (S3-compatible) — hand-rolled with
// node:crypto so the media-worker stays dependency-free. Path-style addressing,
// region "auto". Streams the file (UNSIGNED-PAYLOAD) so a max-quality clip never
// has to fit in RAM.
import crypto from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'

const ALGO = 'AWS4-HMAC-SHA256'
const REGION = 'auto'
const SERVICE = 's3'

const sha256Hex = (data) => crypto.createHash('sha256').update(data).digest('hex')
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data, 'utf8').digest()

// RFC-3986 encode a single path segment (keeps our safe key chars intact).
const encodeSegment = (s) =>
  encodeURIComponent(s).replace(/[!*'()]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
const encodeKey = (key) => key.split('/').map(encodeSegment).join('/')

function amzStamp(now) {
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, '') // YYYYMMDDTHHMMSSZ
  return { amz, date: amz.slice(0, 8) }
}

function signingKey(secret, date) {
  return hmac(hmac(hmac(hmac('AWS4' + secret, date), REGION), SERVICE), 'aws4_request')
}

/**
 * Streamed PUT of a local file to R2 at `<bucket>/<key>`. Signs with
 * UNSIGNED-PAYLOAD (standard for streaming over HTTPS) so the file never has
 * to be buffered/hashed in memory. Throws (with `.status`) on non-2xx.
 * @param {{accountId:string, accessKeyId:string, secretAccessKey:string, bucket:string}} cfg
 */
export async function r2PutFile(cfg, key, filePath, contentType) {
  const now = new Date()
  const { amz, date } = amzStamp(now)
  const host = `${cfg.accountId}.r2.cloudflarestorage.com`
  const canonicalUri = `/${cfg.bucket}/${encodeKey(key)}`
  const payloadHash = 'UNSIGNED-PAYLOAD'
  const { size } = await stat(filePath)

  const canonicalHeaders =
    `content-length:${size}\n` +
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amz}\n`
  const signedHeaders = 'content-length;content-type;host;x-amz-content-sha256;x-amz-date'
  const canonicalRequest = ['PUT', canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n')

  const scope = `${date}/${REGION}/${SERVICE}/aws4_request`
  const stringToSign = [ALGO, amz, scope, sha256Hex(canonicalRequest)].join('\n')
  const signature = crypto.createHmac('sha256', signingKey(cfg.secretAccessKey, date)).update(stringToSign).digest('hex')
  const authorization = `${ALGO} Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

  const res = await fetch(`https://${host}${canonicalUri}`, {
    method: 'PUT',
    headers: {
      'content-length': String(size),
      'content-type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amz,
      authorization,
    },
    body: Readable.toWeb(createReadStream(filePath)),
    duplex: 'half',
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    const err = new Error(`R2 put failed (${res.status}): ${detail.slice(0, 200)}`)
    err.status = res.status
    throw err
  }
  return key
}
