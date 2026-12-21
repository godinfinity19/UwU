import { describe, expect, it } from 'vitest';

import { toBase64Url } from '@/lib/crypto/base64url';

import { openCommandKey } from './signature';

/**
 * The door's half of Rust Ops' signature, beyond the shared fixtures (`contract.test.ts`): a public key of small order
 * is refused, because Web Crypto takes one, and under it a signature made with no secret verifies (ADR-190).
 */

/** libsodium's seven encodings of a point of small order (`has_small_order`), each with its sign bit off and on. */
const SMALL_ORDER = [
  '0000000000000000000000000000000000000000000000000000000000000000',
  '0100000000000000000000000000000000000000000000000000000000000000',
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
  'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a',
  'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
  'edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
  'eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
].flatMap((hex) => {
  const raw = Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
  const signed = raw.slice();
  signed[31] = (signed[31] ?? 0) | 0x80;
  return [raw, signed];
});

/** R the identity and S zero: a signature anyone can write without a secret. */
const NO_SECRET = Uint8Array.from([1, ...new Array<number>(63).fill(0)]);
const MESSAGES = Array.from({ length: 64 }, (_, n) => new TextEncoder().encode(`command ${n}`));

/** Whether the signature made with no secret verifies under `raw` for one of sixty-four fixed messages. */
async function forgeable(raw: Uint8Array): Promise<boolean> {
  const key = await crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
  for (const message of MESSAGES) if (await crypto.subtle.verify({ name: 'Ed25519' }, key, NO_SECRET, message)) return true;
  return false;
}

describe('Rust Ops’ public key', () => {
  it('opens no key of small order, under which a signature made with no secret verifies', async () => {
    expect(SMALL_ORDER).toHaveLength(14);
    for (const raw of SMALL_ORDER) {
      const named = toBase64Url(raw);
      expect({ named, forgeable: await forgeable(raw) }).toEqual({ named, forgeable: true });
      expect({ named, opened: await openCommandKey(named) }).toEqual({ named, opened: null });
    }
  });

  it('opens a key made as keys are made, under which that signature verifies for nothing', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    expect(await forgeable(raw)).toBe(false);
    expect(await openCommandKey(toBase64Url(raw))).not.toBeNull();
  });
});
