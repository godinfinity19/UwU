// The stand-in for today's hosted project signs its people's tickets with ES256 and publishes the public key. Made up here.
import { generateKeyPairSync, randomBytes } from 'node:crypto'

export function makeSigningKey() {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = privateKey.export({ format: 'jwk' })
  const named = { ...jwk, kid: `old-${randomBytes(6).toString('hex')}`, alg: 'ES256' }
  const { d: _secret, ...open } = named
  return { signing: { ...named, key_ops: ['sign', 'verify'] }, published: { ...open, key_ops: ['verify'] } }
}

export const claimsOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
export const headerOf = (token) => JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString())
