import { fromBase64Url } from '@/lib/crypto/base64url';
import { toHex } from '@/lib/crypto/hex';

/**
 * ── A signed request, as our own programs send one (ADR-190, ADR-206) ───────
 *
 * The Worker holds a public key only: a request is read when Ed25519 verifies its signature over its purpose, its
 * moment and its bytes, and its moment stands within a minute of the Worker's clock. A replay inside that minute is the
 * database's to answer (`0035`, `0047`). Web Crypto's Ed25519, on the Worker and in Node alike. Framework-free.
 */

/**
 * What a door's requests are signed for and the headers they carry it in. Each door names its own, and every reader
 * says which it means: a signature made for one opens no other.
 */
export type SignedWire = {
  /** the purpose the signature covers, ahead of the moment and the body */
  readonly context: string;
  /** the moment it was signed at, in milliseconds since the epoch, as digits */
  readonly timestampHeader: string;
  /** Ed25519's 64 bytes over `signedBytes`, in base64url without padding */
  readonly signatureHeader: string;
};

/** How far a request's moment may stand from the Worker's clock, either way. */
export const MOMENT_WINDOW_MS = 60_000;

/** Milliseconds since the epoch, as digits a number holds exactly. */
const TIMESTAMP = /^\d{1,15}$/;
const PUBLIC_KEY_BYTES = 32;
const SIGNATURE_BYTES = 64;

/**
 * The encodings of a point of small order on Ed25519's curve, as libsodium refuses them (`has_small_order`), read with
 * the sign bit cleared. Web Crypto takes such a key, and under it a signature anyone can write without a secret
 * verifies for a share of messages, for every message under the identity (measured on Node's, 2026-12-21): a
 * placeholder of zeros set as the key would open the door to forged orders.
 */
const SMALL_ORDER = [
  '0000000000000000000000000000000000000000000000000000000000000000',
  '0100000000000000000000000000000000000000000000000000000000000000',
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
  'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a',
  'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
  'edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
  'eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
];

function isSmallOrder(raw: Uint8Array): boolean {
  return SMALL_ORDER.includes(toHex(raw.map((byte, at) => (at === PUBLIC_KEY_BYTES - 1 ? byte & 0x7f : byte))));
}

/** The bytes a request's signature covers: its purpose, its moment as sent and its body as sent, the first two on lines of their own. */
export function signedBytes(wire: SignedWire, timestamp: string, body: Uint8Array): Uint8Array {
  const head = new TextEncoder().encode(`${wire.context}\n${timestamp}\n`);
  const bytes = new Uint8Array(head.byteLength + body.byteLength);
  bytes.set(head);
  bytes.set(body, head.byteLength);
  return bytes;
}

/** Whether a request was signed: unsigned (no moment or signature to read), a signature the key did not make, or a moment out of the window. */
export type SignedCheck = { readonly ok: true } | { readonly ok: false; readonly why: 'unsigned' | 'signature' | 'moment' };

/** A public key that can be checked against, and its 32 bytes in hex, which name it in the database. */
export type PublicKey = { readonly verifying: CryptoKey; readonly hex: string };

/** A public key from its base64url text, or null for text that is not Ed25519's 32 bytes of a key no one can forge under. */
export async function openPublicKey(text: string): Promise<PublicKey | null> {
  const raw = fromBase64Url(text);
  if (!raw || raw.byteLength !== PUBLIC_KEY_BYTES || isSmallOrder(raw)) return null;
  try {
    return { verifying: await crypto.subtle.importKey('raw', new Uint8Array(raw), { name: 'Ed25519' }, false, ['verify']), hex: toHex(raw) };
  } catch {
    // 32 bytes that are no point on the curve
    return null;
  }
}

/** Whether `body` came signed by `key` for `wire`, with the moment and signature its headers carry, within a minute of `nowMs`. */
export async function checkSigned(wire: SignedWire, key: PublicKey, headers: Headers, body: Uint8Array, nowMs: number): Promise<SignedCheck> {
  const timestamp = headers.get(wire.timestampHeader) ?? '';
  const signature = fromBase64Url(headers.get(wire.signatureHeader) ?? '');
  if (!TIMESTAMP.test(timestamp) || signature?.byteLength !== SIGNATURE_BYTES) return { ok: false, why: 'unsigned' };
  const intact = await crypto.subtle.verify({ name: 'Ed25519' }, key.verifying, new Uint8Array(signature), signedBytes(wire, timestamp, body));
  if (!intact) return { ok: false, why: 'signature' };
  return Math.abs(nowMs - Number(timestamp)) <= MOMENT_WINDOW_MS ? { ok: true } : { ok: false, why: 'moment' };
}
