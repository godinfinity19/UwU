/** Base64url without padding, for tokens that travel in URLs and headers. Framework-free. */

const ALPHABET = /^[A-Za-z0-9_-]+$/

export function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** The bytes, or null for text that is not base64url. */
export function fromBase64Url(text: string): Uint8Array | null {
  if (!ALPHABET.test(text)) return null
  try {
    return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0))
  } catch {
    // a length no base64 can have
    return null
  }
}
