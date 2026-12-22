/** Set over the digest's own bits, so the name reads as the version 4 UUID the provider takes (RFC 9562 §5.4). */
const VERSION_4 = 0x40;
const VARIANT = 0x80;

/**
 * The name a reinstall is sent to the provider under, worked out from the intent the journal holds, so what became of it
 * can be asked for by name after a lost answer, with nothing kept but the intent itself (ADR-209). Another attempt, or
 * another generation, is another name.
 */
export async function reinstallName(allocation: string, generation: number, attempt: number): Promise<string> {
  const intent = new TextEncoder().encode(`uwu-reinstall/v1:${allocation}:${generation}:${attempt}`);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', intent)).slice(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | VERSION_4;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | VARIANT;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
