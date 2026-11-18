/**
 * A cover image's type by its first bytes (ADR-117, ADR-121): a JPEG or a PNG, the two a cover may be on every
 * platform that takes one (a Facebook Reel's, a Pinterest Pin's). Client-safe and dependency-free.
 */

const JPEG = [0xff, 0xd8, 0xff];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const startsWith = (bytes: Uint8Array, signature: readonly number[]): boolean => signature.every((byte, i) => bytes[i] === byte);

/** An image's type by its first bytes: a JPEG or a PNG, or null for anything else. */
export function imageTypeOf(bytes: Uint8Array): 'image/jpeg' | 'image/png' | null {
  if (startsWith(bytes, JPEG)) return 'image/jpeg';
  if (startsWith(bytes, PNG)) return 'image/png';
  return null;
}
