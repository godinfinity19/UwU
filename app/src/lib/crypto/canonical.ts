import { toHex } from '@/lib/crypto/hex';

/**
 * One text for one value: object keys in order, so a digest says the same of the same contents however they were
 * built. For plain JSON values, which is all that a parsed boundary hands on. Framework-free.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, held: unknown) =>
    held !== null && typeof held === 'object' && !Array.isArray(held)
      ? Object.fromEntries(Object.entries(held).sort(([a], [b]) => (a < b ? -1 : 1)))
      : held,
  );
}

/** SHA-256 of a value's canonical text, in hex. */
export async function digestOf(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(value));
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}
