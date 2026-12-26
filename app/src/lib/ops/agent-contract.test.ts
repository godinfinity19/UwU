import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { AGENT_ANSWERS, AGENT_WIRE, parseAsk, REFUSALS, type OfferedRelease } from './agent-ask';
import { checkSigned, openPublicKey } from './signature';

/**
 * The wire between an agent on a customer's server and the product's door, read from the fixtures the agent's own tests
 * read (`runtime/agent/tests/contract/enrollment/`, ADR-206): the valid asks are read as they were written and every
 * refused one is refused at the step it names; and every answer the door gives in the exact bytes the agent reads.
 */

const FIXTURES = new URL('../../../../runtime/agent/tests/contract/enrollment/', import.meta.url);
const fixture = <T>(name: string): T => JSON.parse(readFileSync(fileURLToPath(new URL(name, FIXTURES)), 'utf8')) as T;

type SignedCase = { name: string; timestamp: string; body: string; signature: string | null };
const requests = fixture<{ now: number; valid: SignedCase[]; refused: (SignedCase & { why: string })[] }>('requests.json');
const answers = fixture<{ valid: { name: string; body: string }[] }>('answers.json');

const bytesOf = (c: SignedCase): Uint8Array => new TextEncoder().encode(c.body);
const headersOf = (c: SignedCase): Headers =>
  new Headers({ [AGENT_WIRE.timestampHeader]: c.timestamp, ...(c.signature === null ? {} : { [AGENT_WIRE.signatureHeader]: c.signature }) });

/** Where an ask stops: at its reading, at its key, at its signature or moment, or nowhere (`read`). */
async function stepOf(c: SignedCase): Promise<string> {
  const ask = parseAsk(bytesOf(c));
  if (!ask) return 'ask';
  const key = await openPublicKey(ask.key);
  if (!key) return 'key';
  const signed = await checkSigned(AGENT_WIRE, key, headersOf(c), bytesOf(c), requests.now);
  return signed.ok ? 'read' : signed.why;
}

describe('an agent’s ask, as the agent signs it', () => {
  it('reads every valid ask as it was written, signed by the key it names within a minute either way', async () => {
    const refusals = REFUSALS.map((why) => `report-refused-${why}`);
    expect(requests.valid.map((c) => c.name)).toEqual(['enroll', 'standing', 'newest', 'report-healthy', 'report-rolled_back', 'report-stuck', ...refusals]);
    for (const c of requests.valid) {
      expect({ name: c.name, step: await stepOf(c), ask: parseAsk(bytesOf(c)) }).toEqual({ name: c.name, step: 'read', ask: JSON.parse(c.body) });
    }
  });

  it('refuses every refused ask at the step it names: its reading, its key, unsigned, its signature or its moment', async () => {
    expect(requests.refused).toHaveLength(30);
    for (const c of requests.refused) expect({ name: c.name, step: await stepOf(c) }).toEqual({ name: c.name, step: c.why });
  });
});

describe('the door’s answers, as the agent reads them', () => {
  it('says each answer in exactly its bytes', () => {
    const offered = JSON.parse(answers.valid.find((a) => a.name === 'release')?.body ?? '{}') as OfferedRelease;
    const said = { held: AGENT_ANSWERS.held(3), later: AGENT_ANSWERS.later, refused: AGENT_ANSWERS.refused, release: AGENT_ANSWERS.release(3, offered) };
    expect(answers.valid.map((a) => a.name)).toEqual(Object.keys(said));
    for (const a of answers.valid) expect({ name: a.name, body: JSON.stringify(said[a.name as keyof typeof said]) }).toEqual(a);
  });
});
