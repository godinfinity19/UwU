/**
 * The lock the settings are sealed with: the public half of an RSA key of 4096 bits whose private half only the new
 * server holds. It is pinned here and read from nowhere else: no setting, request or row can name another.
 */
const SERVER_PUBLIC_SPKI =
  'MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEA9St238knAanZZGea/bSA' +
  'dn147ldESNNF0FoLgJ/ZsoOrrDvd5xlR5fVido18iIxG4YQnVsLutjmg5dB0ZS3z' +
  'F518NqzOV2WZbrZdwCyQKEBCXJrLJNWT9y97nGHFaDj5ssJOoBXVqYxVBy/I7CyY' +
  'e2848tDAaqlU53e/FA4/pOj/D5mbdjAEHYtnoWWQgcCkIgOy8pqbtuYb0u5yd0wu' +
  'z77AfO7cPv9zaMqKNGFPWUGQ29QGkKXTVsheeGd6bg2xDlSN+wCB3KTFT812o4QN' +
  'R18k/BcX4i5EpZx3A7fMY2JErKG35m3oON1uQjYl9v4xTW6aoUwKmBpIvI+0CYBm' +
  'xPxoWesOTya9lII2cn0Zw2KBqiq3E/8Xku3XD1n1VmQNEPVa6gSchOUcBl3mxsbu' +
  '7Da2fO1/0wAtt80uIWz50aDsnk1BfxYDv26n/VYgLJGtaT52O+snWMr+3M8yCyaO' +
  'B+KZoNyp/XpkH2Flib3FeJemXjBLhB3zAk1J5GkssNWCD/Paw4ZD+wyn3+oI9rWU' +
  'eYoXQlQ8hVqJS3/r6vDsWfgMJwulYOoTn//0CfUsO+5sLxFuOM4OmcorTTEHmGfI' +
  'MO1cA5/HedLSl2Qe3GCkvvrKNVSpbtPYhThaxuttpVW5GruLoE0/HN3wtRKhqEWk' +
  'Zm8zT3VRm0fvalwk/wnjrIsCAwEAAQ=='

/** The SHA-256 of that key's DER (SubjectPublicKeyInfo), checked against it before anything is sealed. */
const PINNED_FINGERPRINT = 'e711133691281e50f865254b97dd96b7f1900e0154c2dab51482e0ae825b2098'

export type Lock = { readonly key: CryptoKey; readonly fingerprint: string }

/** Make a lock of a public key, only if it has the fingerprint it is said to have. */
export async function openLock(spkiBase64: string, fingerprint: string): Promise<Lock> {
  const der = Uint8Array.from(atob(spkiBase64), (char) => char.charCodeAt(0))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', der))
  const actual = [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  if (actual !== fingerprint) throw new Error('the public key does not have the pinned fingerprint')
  const key = await crypto.subtle.importKey('spki', der, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'])
  return { key, fingerprint }
}

export function pinnedLock(): Promise<Lock> {
  return openLock(SERVER_PUBLIC_SPKI, PINNED_FINGERPRINT)
}
