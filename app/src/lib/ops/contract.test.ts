import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { ServerStatus } from '@/lib/hosting/port';

import { HOSTING_WIRE, LOOKUP_ANSWERS, ORDER_ANSWERS, parseCommand, type LookupAnswer } from './command';
import { checkSigned, openPublicKey, type PublicKey } from './signature';

/**
 * The wire between Rust Ops and the product's hosting door, read from the fixtures Rust Ops' own tests read
 * (`runtime/ops/tests/contract/hosting/`, ADR-190): every request signed with RFC 8032's first test key, the valid ones
 * read as their command and every refused one refused at the step it names; and every answer the door gives in the
 * exact bytes Rust Ops reads. A word renamed on either side turns one of the two suites red.
 */

const FIXTURES = new URL('../../../../runtime/ops/tests/contract/hosting/', import.meta.url);
const fixture = <T>(name: string): T => JSON.parse(readFileSync(fileURLToPath(new URL(name, FIXTURES)), 'utf8')) as T;

type SignedCase = { name: string; timestamp: string; body: string; signature: string | null };
const key = fixture<{ public: string }>('rfc8032-test-1.json');
const requests = fixture<{ now: number; valid: (SignedCase & { command: unknown })[]; refused: (SignedCase & { why: string })[] }>('requests.json');
const answers = fixture<{ order: { valid: { name: string; body: string }[] }; lookup: { valid: { name: string; body: string }[] } }>('answers.json');

const headersOf = (c: SignedCase): Headers =>
  new Headers({ [HOSTING_WIRE.timestampHeader]: c.timestamp, ...(c.signature === null ? {} : { [HOSTING_WIRE.signatureHeader]: c.signature }) });
const bytesOf = (c: SignedCase): Uint8Array => new TextEncoder().encode(c.body);

async function testKey(): Promise<PublicKey> {
  const opened = await openPublicKey(key.public);
  if (!opened) throw new Error('the fixture key did not open');
  return opened;
}

describe('the hosting command, as Rust Ops signs it', () => {
  it('reads every valid request as its command, signed by the test key within a minute either way', async () => {
    const opened = await testKey();
    for (const c of requests.valid) {
      expect({ name: c.name, signed: await checkSigned(HOSTING_WIRE, opened, headersOf(c), bytesOf(c), requests.now) }).toEqual({ name: c.name, signed: { ok: true } });
      expect({ name: c.name, command: parseCommand(bytesOf(c)) }).toEqual({ name: c.name, command: c.command });
    }
  });

  it('refuses every refused request at the step it names: unsigned, its signature, its moment, or its command', async () => {
    const opened = await testKey();
    for (const c of requests.refused) {
      const signed = await checkSigned(HOSTING_WIRE, opened, headersOf(c), bytesOf(c), requests.now);
      const step = signed.ok ? (parseCommand(bytesOf(c)) === null ? 'command' : 'read') : signed.why;
      expect({ name: c.name, step }).toEqual({ name: c.name, step: c.why });
    }
  });

  it('opens no key that is not Ed25519’s 32 bytes in base64url', async () => {
    for (const text of ['', 'not-base64url!', key.public.slice(1), `${key.public}AA`, 'A'.repeat(43)]) {
      expect({ text, key: await openPublicKey(text) }).toEqual({ text, key: null });
    }
  });
});

/** Every status the hosting port gives a server: a word added to `ServerStatus` fails to compile here until the fixture and Rust Ops' reader know it. */
const SERVER_STATUSES = {
  provisioning: true,
  running: true,
  stopped: true,
  needsAction: true,
  failed: true,
  unknown: true,
} satisfies Record<ServerStatus, true>;

describe('the hosting door’s answers, as Rust Ops reads them', () => {
  it('says every order answer in exactly its bytes', () => {
    const said = {
      accepted: ORDER_ANSWERS.accepted('9002'),
      refused: ORDER_ANSWERS.refused('stale'),
      'refused-never-sent': ORDER_ANSWERS.refused('never-sent'),
      unknown: ORDER_ANSWERS.unknown,
    };
    expect(answers.order.valid.map((a) => a.name)).toEqual(Object.keys(said));
    for (const a of answers.order.valid) expect({ name: a.name, body: JSON.stringify(said[a.name as keyof typeof said]) }).toEqual(a);
  });

  it('says every lookup answer in exactly its bytes, a server in each status the hosting port names and one its provider ends', () => {
    const said: Record<string, LookupAnswer> = {
      nothing: LOOKUP_ANSWERS.nothing,
      several: LOOKUP_ANSWERS.several,
      'server-ending': LOOKUP_ANSWERS.server('9002', 'running', '2027-01-31'),
      'server-ending-on-a-leap-day': LOOKUP_ANSWERS.server('9002', 'running', '2028-02-29'),
      'server-ending-on-a-fourth-century-leap-day': LOOKUP_ANSWERS.server('9002', 'running', '2400-02-29'),
    };
    for (const status of Object.keys(SERVER_STATUSES) as ServerStatus[]) said[`server-${status}`] = LOOKUP_ANSWERS.server('9002', status, null);
    expect(answers.lookup.valid.map((a) => a.name).sort()).toEqual(Object.keys(said).sort());
    for (const a of answers.lookup.valid) expect({ name: a.name, body: JSON.stringify(said[a.name]) }).toEqual(a);
  });
});
