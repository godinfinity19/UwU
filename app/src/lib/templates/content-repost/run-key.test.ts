import { createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { deriveRunKey, mintRunToken, TOKEN_LIFETIME_SECONDS } from './run-key';

/**
 * The run key and its tokens, against answers made apart from the code under test: `node:crypto` for every
 * HMAC, and a token the media service's own `token.py` minted for the same key, purpose and moment, so the
 * engine's check of what the control plane sends is the check it already passes for what the service sends.
 */

const LABEL = 'uwu content-repost run key v1';

/** What `addons/media/uwu_media/token.py` `mint('a run key', 'run', now=1700000000)` answered, in its three parts. */
const MINTED_BY_THE_SERVICE = [
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
  'eyJzdWIiOiJydW4iLCJpYXQiOjE3MDAwMDAwMDAsImV4cCI6MTcwMDAwMDA2MH0',
  'vImBRNCYo3Q77xG1jtr4yJ_7V91oPDtk0HsKcFMN_dI',
];

const decoded = (part: string | undefined): unknown => JSON.parse(Buffer.from(part ?? '', 'base64url').toString('utf8'));

describe('deriveRunKey', () => {
  it('is HMAC-SHA256 of the label, keyed with the connection’s webhook secret, in hex', async () => {
    const webhookSecret = 'the connection webhook secret';
    const known = createHmac('sha256', webhookSecret).update(LABEL).digest('hex');

    expect(await deriveRunKey(webhookSecret)).toBe(known);
    expect(known).toMatch(/^[0-9a-f]{64}$/);
  });

  it('gives each connection its own key', async () => {
    expect(await deriveRunKey('one webhook secret')).not.toBe(await deriveRunKey('another webhook secret'));
  });
});

describe('mintRunToken', () => {
  it('mints, byte for byte, what the media service mints for the same key, purpose and moment', async () => {
    expect(await mintRunToken('a run key', 'run', 1_700_000_000_999)).toBe(MINTED_BY_THE_SERVICE.join('.'));
  });

  it('says what it is for, is signed with the key as HS256, and stops being taken a minute after it was made', async () => {
    const runKey = await deriveRunKey('the connection webhook secret');
    const token = await mintRunToken(runKey, 'view', 1_762_000_000_500);
    const [header, claims, signature] = token.split('.');

    expect(decoded(header)).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(decoded(claims)).toEqual({ sub: 'view', iat: 1_762_000_000, exp: 1_762_000_000 + TOKEN_LIFETIME_SECONDS });
    expect(TOKEN_LIFETIME_SECONDS).toBe(60);
    expect(signature).toBe(createHmac('sha256', runKey).update(`${header}.${claims}`).digest('base64url'));
  });

  it('is made on the clock it is given, and on the present one when given none', async () => {
    const before = Math.floor(Date.now() / 1000);
    const claims = decoded((await mintRunToken('a run key', 'run')).split('.')[1]) as { iat: number };
    expect(claims.iat).toBeGreaterThanOrEqual(before);
    expect(claims.iat).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
  });
});
