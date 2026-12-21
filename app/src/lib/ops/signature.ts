import { fromBase64Url } from '@/lib/crypto/base64url';

import { MOMENT_WINDOW_MS, SIGNATURE_HEADER, signedBytes, TIMESTAMP_HEADER } from './command';

/**
 * ── The door's half of Rust Ops' signature (ADR-190) ────────────────────────
 *
 * The Worker holds Rust Ops' public key only: a command is read when Ed25519 verifies its signature over its purpose,
 * its moment and its bytes, and its moment stands within a minute of the Worker's clock. A replay inside that minute is
 * the receipt's to answer (`0035`). Web Crypto's Ed25519, on the Worker and in Node alike. Framework-free.
 */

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
  const hex = Array.from(raw, (byte, at) => (at === PUBLIC_KEY_BYTES - 1 ? byte & 0x7f : byte).toString(16).padStart(2, '0')).join('');
  return SMALL_ORDER.includes(hex);
}

/** Whether a command was signed: unsigned (no moment or signature to read), a signature the key did not make, or a moment out of the window. */
export type SignedCheck = { readonly ok: true } | { readonly ok: false; readonly why: 'unsigned' | 'signature' | 'moment' };

/** Rust Ops' public key from its base64url text, or null for text that is not Ed25519's 32 bytes of a key no one can forge under. */
export async function openCommandKey(text: string): Promise<CryptoKey | null> {
  const raw = fromBase64Url(text);
  if (!raw || raw.byteLength !== PUBLIC_KEY_BYTES || isSmallOrder(raw)) return null;
  try {
    return await crypto.subtle.importKey('raw', new Uint8Array(raw), { name: 'Ed25519' }, false, ['verify']);
  } catch {
    // 32 bytes that are no point on the curve
    return null;
  }
}

/** Whether `body` came signed by `key`, with the moment and signature its headers carry, within a minute of `nowMs`. */
export async function checkSigned(key: CryptoKey, headers: Headers, body: Uint8Array, nowMs: number): Promise<SignedCheck> {
  const timestamp = headers.get(TIMESTAMP_HEADER) ?? '';
  const signature = fromBase64Url(headers.get(SIGNATURE_HEADER) ?? '');
  if (!TIMESTAMP.test(timestamp) || signature?.byteLength !== SIGNATURE_BYTES) return { ok: false, why: 'unsigned' };
  const intact = await crypto.subtle.verify({ name: 'Ed25519' }, key, new Uint8Array(signature), signedBytes(timestamp, body));
  if (!intact) return { ok: false, why: 'signature' };
  return Math.abs(nowMs - Number(timestamp)) <= MOMENT_WINDOW_MS ? { ok: true } : { ok: false, why: 'moment' };
}
