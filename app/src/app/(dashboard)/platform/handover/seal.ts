import { VAULT_KEY_NAME } from './allowlist'
import type { Lock } from './lock'

/** The most bytes one block of RSA-OAEP with SHA-256 holds under a key of 4096 bits. */
const BLOCK_BYTES = 446

export type SealOptions = {
  readonly lock: Lock
  /** the settings to hand over, in the order they are listed */
  readonly names: readonly string[]
  /** what the settings hold; a name missing here, or empty, is not set */
  readonly values: Readonly<Record<string, string | undefined>>
  readonly at: Date
}

export type Sealed =
  | { readonly ok: true; readonly text: string; readonly handed: number; readonly known: number }
  | { readonly ok: false; readonly why: 'no-vault-key' | 'too-long' }

/**
 * Seal each setting on its own for the holder of the lock's private half, and write them down as the text the server
 * reads. All of them or none: a value too long for a block is refused, never cut.
 */
export async function sealSettings({ lock, names, values, at }: SealOptions): Promise<Sealed> {
  if (!values[VAULT_KEY_NAME]) return { ok: false, why: 'no-vault-key' }
  const sealed: Record<string, string> = {}
  const absent: string[] = []
  for (const name of names) {
    const value = values[name]
    if (!value) {
      absent.push(name)
      continue
    }
    const bytes = new TextEncoder().encode(value)
    if (bytes.length > BLOCK_BYTES) return { ok: false, why: 'too-long' }
    sealed[name] = base64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, lock.key, bytes))
  }
  const text = JSON.stringify({ v: 1, lock: lock.fingerprint, at: at.toISOString(), sealed, absent })
  return { ok: true, text, handed: Object.keys(sealed).length, known: names.length }
}

function base64(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
}
