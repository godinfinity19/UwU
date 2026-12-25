/**
 * What the Worker says of a request it passes on to our own server: which host was asked, and who
 * asked, as Cloudflare saw it. Signed for that one method and address (`note.ts`), so our server
 * takes these facts from here alone and never from a header someone sent.
 *
 * What a copy of it is worth, inside its minute: whoever reads one (it travels under TLS and through
 * our own tunnel) can send that same method to that same address again. They gain nothing by it that
 * the public door does not give anyone: the session, the role and every token are still asked of the
 * request itself. They do pass by Cloudflare's own limits and look like the first visitor to a limit
 * that counts by address. The body and the other headers are not covered: a change to them on the way
 * would need a hand inside the tunnel. No note is remembered to refuse a second use, since Cloudflare
 * and `cloudflared` may themselves send a request again when a connection drops.
 *
 * Framework-free: the Worker's entry and our server's front bundle it.
 */
import { readNote, writeNote, type NoteReading } from './note'

export interface Passage {
  /** The host the visitor asked, which decides the page (`middleware.ts`). */
  readonly host: string
  readonly scheme: 'https' | 'http'
  /** The visitor's address; empty when Cloudflare named none, as in the Worker's own calls. */
  readonly address: string
  /** Their country's two letters, or empty. */
  readonly country: string
  /** Whether the asker opens the envelope a long answer comes in (`envelope.ts`). */
  readonly unwraps: boolean
}

export type PassageReading =
  { readonly ok: true; readonly passage: Passage } | Extract<NoteReading, { readonly ok: false }>

/** The request the passage is for, as it stands on the wire, and the time. */
type Asked = { readonly method: string; readonly target: string; readonly now: number }

const boundTo = ({ method, target }: Asked): readonly string[] => [method, target]

export function writePassage(key: CryptoKey, passage: Passage, asked: Asked): Promise<string> {
  const { host, scheme, address, country, unwraps } = passage
  const claims = JSON.stringify([host, scheme, address, country, unwraps])
  return writeNote(key, { claims, bound: boundTo(asked), now: asked.now })
}

function parsePassage(claims: string): Passage | null {
  let parts: unknown
  try {
    parts = JSON.parse(claims)
  } catch {
    // sealed by us, yet no passage: another release's shape
    return null
  }
  if (!Array.isArray(parts) || parts.length !== 5) return null
  const [host, scheme, address, country, unwraps] = parts as readonly unknown[]
  const isNamed =
    typeof host === 'string' && host !== '' && (scheme === 'https' || scheme === 'http')
  const isTold =
    typeof address === 'string' && typeof country === 'string' && typeof unwraps === 'boolean'
  return isNamed && isTold ? { host, scheme, address, country, unwraps } : null
}

/** The passage of a request that came through the site's own front door, or why it did not. */
export async function readPassage(
  key: CryptoKey,
  note: string | null,
  asked: Asked,
): Promise<PassageReading> {
  const reading = await readNote(key, note, { bound: boundTo(asked), now: asked.now })
  if (!reading.ok) return reading
  const passage = parsePassage(reading.claims)
  return passage ? { ok: true, passage } : { ok: false, why: 'altered' }
}
