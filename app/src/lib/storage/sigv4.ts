import crypto from 'node:crypto'
import type { R2Config } from '@/lib/env'

/**
 * AWS SigV4 for S3/R2 — just the two operations the dashboard needs: a *presigned
 * GET URL* (browser previews a private object directly, time-limited) and a
 * *signed DELETE request* (remove an object server-side). Hand-rolled with
 * node:crypto to avoid a heavy S3 SDK. Path-style addressing, region "auto".
 * SERVER-ONLY.
 */

const ALGO = 'AWS4-HMAC-SHA256'
const SERVICE = 's3'

const sha256Hex = (data: string) => crypto.createHash('sha256').update(data, 'utf8').digest('hex')
const hmac = (key: crypto.BinaryLike, data: string) =>
  crypto.createHmac('sha256', key).update(data, 'utf8').digest()

const encodeSegment = (s: string) =>
  encodeURIComponent(s).replace(/[!*'()]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
const encodeKey = (key: string) => key.split('/').map(encodeSegment).join('/')

function amzStamp(now: Date): { amz: string; date: string } {
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, '') // YYYYMMDDTHHMMSSZ
  return { amz, date: amz.slice(0, 8) }
}

function signingKey(secret: string, date: string, region: string): Buffer {
  return hmac(hmac(hmac(hmac('AWS4' + secret, date), region), SERVICE), 'aws4_request')
}

/** A presigned GET URL for a private object (valid for `ttlSeconds`). Pure compute. */
export function presignGetUrl(cfg: R2Config, key: string, ttlSeconds: number, now = new Date()): string {
  const { amz, date } = amzStamp(now)
  const host = `${cfg.accountId}.r2.cloudflarestorage.com`
  const canonicalUri = `/${cfg.bucket}/${encodeKey(key)}`
  const scope = `${date}/${cfg.region}/${SERVICE}/aws4_request`

  const params: Record<string, string> = {
    'X-Amz-Algorithm': ALGO,
    'X-Amz-Credential': `${cfg.accessKeyId}/${scope}`,
    'X-Amz-Date': amz,
    'X-Amz-Expires': String(ttlSeconds),
    'X-Amz-SignedHeaders': 'host',
  }
  const canonicalQuery = Object.entries(params)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${encodeSegment(k)}=${encodeSegment(v)}`)
    .join('&')

  const canonicalRequest = [
    'GET',
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n')
  const stringToSign = [ALGO, amz, scope, sha256Hex(canonicalRequest)].join('\n')
  const signature = crypto
    .createHmac('sha256', signingKey(cfg.secretAccessKey, date, cfg.region))
    .update(stringToSign)
    .digest('hex')

  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`
}

/** URL + headers for a signed DELETE of one object (caller performs the fetch). */
export function signedDeleteRequest(
  cfg: R2Config,
  key: string,
  now = new Date(),
): { url: string; headers: Record<string, string> } {
  const { amz, date } = amzStamp(now)
  const host = `${cfg.accountId}.r2.cloudflarestorage.com`
  const canonicalUri = `/${cfg.bucket}/${encodeKey(key)}`
  const payloadHash = sha256Hex('')
  const scope = `${date}/${cfg.region}/${SERVICE}/aws4_request`

  const canonicalHeaders =
    `host:${host}\n` + `x-amz-content-sha256:${payloadHash}\n` + `x-amz-date:${amz}\n`
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date'
  const canonicalRequest = ['DELETE', canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n')
  const stringToSign = [ALGO, amz, scope, sha256Hex(canonicalRequest)].join('\n')
  const signature = crypto
    .createHmac('sha256', signingKey(cfg.secretAccessKey, date, cfg.region))
    .update(stringToSign)
    .digest('hex')
  const authorization = `${ALGO} Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

  return {
    url: `${cfg.endpoint}${canonicalUri}`,
    // `host` is set automatically by fetch from the URL — signed, but not passed here.
    headers: { 'x-amz-content-sha256': payloadHash, 'x-amz-date': amz, authorization },
  }
}
