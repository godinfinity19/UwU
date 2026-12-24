import { toHex } from './hex'

/** The SHA-256 of some bytes, or of a text's UTF-8 bytes, as lowercase hex. WebCrypto, so it runs on the Worker as under Node. */
export async function sha256Hex(content: Uint8Array | string): Promise<string> {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
}
