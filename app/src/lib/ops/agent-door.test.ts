import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { toBase64Url } from '@/lib/crypto/base64url';
import { ENGINE_LIMITER } from '@/lib/guardrails/edge-limiter';
import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import { IDEMPOTENT } from '@/lib/supabase/fetch';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

import { AGENT_WIRE } from './agent-ask';
import { signedBytes } from './signature';

/**
 * The door a managed server's agent asks at (ADR-206): a request in, a response out, an in-memory Supabase playing the
 * functions of `0047`, `0053` and `0054`. What is promised: the door is shut unless it is switched on; nothing reaches the
 * database before an ask is signed, within the minute, by the very key it names; what the database says of a host
 * becomes one of four answers, the agent never told which refusal it met; a release is offered at its moment alone
 * (`release-moment.test.ts` says when that is); a token that comes back after it was used, and a release that did not take
 * or was not taken, are told to a person, without the token or the key.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, troubles: [] as unknown[][] }));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.troubles.push(args) }));

const { answerAgentAsk } = await import('./agent-door');

const SERVER = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13';
const TOKEN = 'a1'.repeat(32);
const NOW = Date.parse('2026-12-22T10:00:00Z');
const URL_OF_DOOR = 'https://dashboard.example.test/api/ops/agent';
/** What the door takes from one address in a minute: the agent's suite holds its own pace to half of it. */
const { requestsPerMinute: KNOCKS_A_MINUTE } = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../../runtime/agent/tests/contract/enrollment/limits.json', import.meta.url)), 'utf8'),
) as { requestsPerMinute: number };

type Host = { signing: CryptoKey; key: string; keyHex: string };
let host: Host;
let another: Host;
let lines: string[];

async function newHost(): Promise<Host> {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return { signing: pair.privateKey, key: toBase64Url(raw), keyHex: Buffer.from(raw).toString('hex') };
}

beforeAll(async () => {
  host = await newHost();
  another = await newHost();
});

beforeEach(() => {
  _clearRateLimits();
  state.db = fakeDatabase();
  state.troubles = [];
  lines = [];
  for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void lines.push(args.join(' ')));
  vi.stubEnv('OPS_AGENT_DOOR', '1');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const enrollment = (of: Host = host) => ({ v: 1, ask: 'enroll', server: SERVER, token: TOKEN, key: of.key });
const standing = (of: Host = host) => ({ v: 1, ask: 'standing', key: of.key });

const newest = (of: Host = host) => ({ v: 1, ask: 'newest', key: of.key });
const report = (ended = 'healthy') => ({ v: 1, ask: 'report', release: 7, ended, key: host.key });
const refusal = (why = 'expired') => ({ ...report('refused'), why });

type Sent = { by?: Host; timestamp?: string; signature?: string | null; address?: string; length?: string | null };

/** A request to the door, signed by `host` at `NOW` unless told otherwise. */
async function request(ask: Record<string, unknown> | string, sent: Sent = {}): Promise<Request> {
  const bytes = new TextEncoder().encode(typeof ask === 'string' ? ask : JSON.stringify(ask));
  const timestamp = sent.timestamp ?? String(NOW);
  const made = await crypto.subtle.sign({ name: 'Ed25519' }, (sent.by ?? host).signing, signedBytes(AGENT_WIRE, timestamp, bytes));
  const signature = sent.signature === undefined ? toBase64Url(new Uint8Array(made)) : sent.signature;
  const headers = new Headers({ 'content-type': 'application/json', 'cf-connecting-ip': sent.address ?? '203.0.113.7', [AGENT_WIRE.timestampHeader]: timestamp });
  if (signature !== null) headers.set(AGENT_WIRE.signatureHeader, signature);
  if (sent.length !== null) headers.set('content-length', sent.length ?? String(bytes.byteLength));
  return new Request(URL_OF_DOOR, { method: 'POST', headers, body: bytes });
}

async function answered(req: Request | Promise<Request>): Promise<{ status: number; body: unknown }> {
  const res = await answerAgentAsk(await req, NOW);
  expect(res.headers.get('cache-control')).toBe('no-store');
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

/** What `ops_agent_enroll` answers. */
const verdict = (word: string, generation: number | null = null): void => {
  state.db.functions.ops_agent_enroll = () => ({ data: [{ verdict: word, generation }], error: null });
};
/** What `ops_agent_standing` answers: the rows it returns. */
const stands = (rows: unknown): void => {
  state.db.functions.ops_agent_standing = () => ({ data: rows, error: null });
};

const manifestOf = (numbered: string): string => `uwu-release 1\nrelease r7\ntarget ${SERVER}\ngeneration 4\n${numbered}\n`;
const OFFERED = { manifest: manifestOf('sequence 7'), signature: 'ab'.repeat(64), artifact: 'uwu-stack 1\n' };
const NONE_OFFERED = { manifest: null, signature: null, artifact: null };
/** What `ops_release_newest` answers: the rows it returns, of a release kept an hour ago on a server nobody works on. */
const offers = (rows: unknown): void => {
  state.db.functions.ops_release_newest = () => ({ data: rows, error: null });
  state.db.tables.ops_releases = [release()];
};
const ORG = '11111111-1111-4111-8111-111111111111';
const HOUR = 60 * 60_000;
const release = (overrides: Row = {}): Row => ({
  server_id: SERVER,
  org_id: ORG,
  sequence: 7,
  kept_at: new Date(NOW - HOUR).toISOString(),
  over_work: false,
  ended: null,
  ...overrides,
});
/** A run of the customer's on its way to the server, whose lease has a minute left. */
const startsUnderWay = (): Row[] => [{ id: 's-1', server_id: SERVER, org_id: ORG, kind: 'run', expires_at: new Date(NOW + 60_000).toISOString() }];
/** What `ops_release_report` and `ops_release_refuse` answer. */
const hears = (word: string, generation: number | null = 4): void => {
  const said = () => ({ data: [{ verdict: word, generation }], error: null });
  state.db.functions.ops_release_report = said;
  state.db.functions.ops_release_refuse = said;
};

describe('the agent’s door, before an ask is read', () => {
  it('is a 404 that reads nothing unless its switch is 1', async () => {
    for (const off of ['', '0', 'true']) {
      vi.stubEnv('OPS_AGENT_DOOR', off);
      expect({ off, ...(await answered(request(standing()))) }).toEqual({ off, status: 404, body: null });
    }
    expect(state.db.calls).toEqual([]);
  });

  it('refuses a body whose length it is not told, or that is longer than an ask, before it reads it', async () => {
    expect(await answered(request(standing(), { length: null }))).toMatchObject({ status: 411 });
    expect(await answered(request(standing(), { length: '513' }))).toMatchObject({ status: 413 });
    expect(await answered(request('x'.repeat(513)))).toMatchObject({ status: 413 });
    expect(state.db.calls).toEqual([]);
  });

  it('counts an address’s knocks before it reads a body, and another address apart', async () => {
    stands([]);
    for (let knock = 0; knock < KNOCKS_A_MINUTE; knock += 1) expect((await answered(request(standing(), { signature: null }))).status).toBe(401);
    expect(await answered(request(standing()))).toMatchObject({ status: 429 });
    expect((await answered(request(standing(), { address: '198.51.100.9' }))).status).toBe(200);
  });

  it('borrows a shared counter that takes as many knocks from an address in a minute, in both Workers', () => {
    type Counter = { name: string; simple: { limit: number; period: number } };
    for (const file of ['wrangler.jsonc', 'wrangler.production.jsonc']) {
      const path = fileURLToPath(new URL(`../../../${file}`, import.meta.url));
      const { config } = ts.parseConfigFileTextToJson(path, readFileSync(path, 'utf8')) as { config?: { ratelimits?: Counter[] } };
      expect(config?.ratelimits?.find((entry) => entry.name === ENGINE_LIMITER)?.simple, file).toEqual({ limit: KNOCKS_A_MINUTE, period: 60 });
    }
  });

  it('asks the database nothing for an ask it cannot read, a key that is none, or one the key it names did not sign now', async () => {
    const turnedAway = [
      [request({ ...standing(), org: SERVER }), 400],
      [request('{"v":1'), 400],
      [request({ ...standing(), key: 'A'.repeat(43) }), 400],
      [request(standing(another)), 401],
      [request(enrollment(another)), 401],
      [request(newest(another)), 401],
      [request({ ...report(), key: another.key }), 401],
      [request(standing(), { signature: null }), 401],
      [request(standing(), { timestamp: String(NOW - 60_001) }), 401],
      [request(standing(), { timestamp: String(NOW + 60_001) }), 401],
    ] as const;
    for (const [sent, status] of turnedAway) expect((await answered(sent)).status).toBe(status);
    expect(state.db.calls).toEqual([]);
  });
});

describe('a host that brings its token', () => {
  it('is let in under its server’s generation, by its key and its token as they came, asked in a way that may be repeated', async () => {
    verdict('enrolled', 3);
    expect(await answered(request(enrollment()))).toEqual({ status: 200, body: { v: 1, answer: 'held', generation: 3 } });
    expect(state.db.calls).toMatchObject([{ fn: 'ops_agent_enroll', args: { p_server: SERVER, p_token: TOKEN, p_key: host.keyHex } }]);
    expect(state.db.calls[0]?.headers?.[IDEMPOTENT.header]).toBe(IDEMPOTENT.value);
    expect(state.troubles).toEqual([]);
  });

  it('is told to come later while its server is not the company’s alone, and nobody is woken', async () => {
    verdict('later');
    expect(await answered(request(enrollment()))).toEqual({ status: 200, body: { v: 1, answer: 'later' } });
    expect(state.troubles).toEqual([]);
  });

  it('is refused in one word, whatever the reason, which only the log says', async () => {
    for (const why of ['unknown', 'spent', 'ended', 'expired', 'reused']) {
      _clearRateLimits();
      lines = [];
      verdict(why);
      expect({ why, ...(await answered(request(enrollment()))) }).toEqual({ why, status: 200, body: { v: 1, answer: 'refused' } });
      expect(`${lines.join('\n')}${JSON.stringify(state.troubles)}`).toContain(`${SERVER} refused: ${why}`);
    }
  });

  it('is told to a person when its token had let another key in, or its key was let in before, and no other refusal is', async () => {
    for (const why of ['unknown', 'spent', 'ended', 'expired', 'reused']) {
      _clearRateLimits();
      verdict(why);
      await answered(request(enrollment()));
    }
    expect(state.troubles.map(([where, , level, tags]) => ({ where, level, tags }))).toEqual([
      { where: 'ops.agent', level: 'error', tags: { ask: 'enroll', why: 'spent' } },
      { where: 'ops.agent', level: 'error', tags: { ask: 'enroll', why: 'reused' } },
    ]);
  });
});

describe('a host that asks where it stands', () => {
  it('is told its server’s generation while its key is in', async () => {
    stands([{ server_id: SERVER, generation: 4 }]);
    expect(await answered(request(standing()))).toEqual({ status: 200, body: { v: 1, answer: 'held', generation: 4 } });
    expect(state.db.calls).toMatchObject([{ fn: 'ops_agent_standing', args: { p_key: host.keyHex } }]);
    expect(state.db.calls[0]?.headers?.[IDEMPOTENT.header]).toBe(IDEMPOTENT.value);
  });

  it('is refused once its key is not', async () => {
    stands([]);
    expect(await answered(request(standing()))).toEqual({ status: 200, body: { v: 1, answer: 'refused' } });
    expect(state.troubles).toEqual([]);
  });
});

describe('a host that asks for its newest release', () => {
  it('is given its number, the bytes that were signed, their signature and the artifact, as they were kept', async () => {
    offers([{ generation: 4, ...OFFERED }]);
    expect(await answered(request(newest()))).toEqual({ status: 200, body: { v: 1, answer: 'release', generation: 4, release: 7, ...OFFERED } });
    expect(state.db.calls).toMatchObject([{ fn: 'ops_release_newest', args: { p_key: host.keyHex } }]);
    expect(state.db.calls[0]?.headers?.[IDEMPOTENT.header]).toBe(IDEMPOTENT.value);
  });

  it('is told only where it stands when there is none', async () => {
    offers([{ generation: 4, ...NONE_OFFERED }]);
    expect(await answered(request(newest()))).toEqual({ status: 200, body: { v: 1, answer: 'held', generation: 4 } });
    expect(state.db.queries).toEqual([]);
  });

  it('is told to ask again while its customer’s work is under way, and only where it stands once the release was put off for it', async () => {
    offers([{ generation: 4, ...OFFERED }]);
    state.db.tables.ops_starts = startsUnderWay();
    state.db.functions.ops_release_put_off = () => ({ data: 'written', error: null });
    expect(await answered(request(newest()))).toEqual({ status: 200, body: { v: 1, answer: 'later' } });
    expect(lines.join('\n')).toContain(`release 7 of ${SERVER} waits`);

    state.db.tables.ops_releases = [release({ kept_at: new Date(NOW - 6 * HOUR).toISOString() })];
    expect(await answered(request(newest()))).toEqual({ status: 200, body: { v: 1, answer: 'held', generation: 4 } });
    expect(state.db.calls.at(-1)).toMatchObject({ fn: 'ops_release_put_off', args: { p_server: SERVER, p_sequence: 7 } });
  });

  it('is refused, and offered nothing, once its key is not in', async () => {
    offers([]);
    expect(await answered(request(newest()))).toEqual({ status: 200, body: { v: 1, answer: 'refused' } });
  });
});

describe('a host that says how a release ended', () => {
  it('is heard by its key, and told where it stands', async () => {
    hears('written');
    expect(await answered(request(report()))).toEqual({ status: 200, body: { v: 1, answer: 'held', generation: 4 } });
    expect(state.db.calls).toMatchObject([{ fn: 'ops_release_report', args: { p_key: host.keyHex, p_sequence: 7, p_ended: 'healthy' } }]);
    expect(state.db.calls[0]?.headers?.[IDEMPOTENT.header]).toBe(IDEMPOTENT.value);
    expect(state.troubles).toEqual([]);
  });

  it('is refused, and not believed, once its key is not in', async () => {
    hears('refused', null);
    expect(await answered(request(report('stuck')))).toEqual({ status: 200, body: { v: 1, answer: 'refused' } });
    expect(state.troubles).toEqual([]);
  });

  it('tells a person of a release that did not take, when its word was kept', async () => {
    for (const ended of ['rolled_back', 'stuck']) {
      hears('written');
      expect((await answered(request(report(ended)))).body).toEqual({ v: 1, answer: 'held', generation: 4 });
    }
    expect(state.troubles.map(([where, , level, tags]) => ({ where, level, tags }))).toEqual([
      { where: 'ops.agent', level: 'error', tags: { ask: 'report', why: 'rolled_back' } },
      { where: 'ops.agent', level: 'error', tags: { ask: 'report', why: 'stuck' } },
    ]);
  });

  it('is not asked again for a word the journal has no place for, which the log says', async () => {
    for (const word of ['settled', 'unknown']) {
      lines = [];
      hears(word);
      expect({ word, ...(await answered(request(report('stuck')))) }).toEqual({ word, status: 200, body: { v: 1, answer: 'held', generation: 4 } });
      expect(lines.join('\n')).toContain(`release 7 ended stuck: ${word}`);
    }
    expect(state.troubles).toEqual([]);
  });

  it('is heard at a door of its own when it would not apply it, with why, which a person is told', async () => {
    hears('written');
    expect(await answered(request(refusal('valid_too_long')))).toEqual({ status: 200, body: { v: 1, answer: 'held', generation: 4 } });
    expect(state.db.calls).toMatchObject([{ fn: 'ops_release_refuse', args: { p_key: host.keyHex, p_sequence: 7, p_refusal: 'valid_too_long' } }]);
    expect(state.db.calls[0]?.headers?.[IDEMPOTENT.header]).toBe(IDEMPOTENT.value);
    expect(state.troubles).toEqual([
      ['ops.agent', '[ops.agent] release 7 ended refused, valid_too_long: written', 'error', { ask: 'report', why: 'valid_too_long' }],
    ]);
  });
});

describe('a database that does not answer as it should', () => {
  it('is a 503, never a refusal: a host turned away for good must have been turned away', async () => {
    const wrong: unknown[] = [null, [], [{ verdict: 'enrolled', generation: null }], [{ verdict: 'enrolled', generation: 0 }], [{ verdict: 'perhaps', generation: 3 }]];
    for (const data of wrong) {
      _clearRateLimits();
      state.db.functions.ops_agent_enroll = () => ({ data, error: null });
      expect({ data, ...(await answered(request(enrollment()))) }).toEqual({ data, status: 503, body: { v: 1, error: 'unread' } });
    }
    for (const data of [null, [{ server_id: SERVER, generation: null }], [{ server_id: SERVER, generation: 1 }, { server_id: SERVER, generation: 2 }]]) {
      _clearRateLimits();
      stands(data);
      expect({ data, ...(await answered(request(standing()))) }).toEqual({ data, status: 503, body: { v: 1, error: 'unread' } });
    }
    const half = { ...OFFERED, signature: null };
    const unnumbered = ['expires 7', 'expires 7\nsequence 7', 'sequence 0', 'sequence 07', 'sequence 7 8'].map((line) => [
      { generation: 4, ...OFFERED, manifest: manifestOf(line) },
    ]);
    unnumbered.push([{ generation: 4, ...OFFERED, manifest: OFFERED.manifest.replace(`target ${SERVER}`, 'target nobody') }]);
    for (const data of [null, [{ generation: null, ...NONE_OFFERED }], [{ generation: 4, ...half }], [{ generation: 4, ...OFFERED }, { generation: 4, ...OFFERED }], ...unnumbered]) {
      _clearRateLimits();
      offers(data);
      expect({ data, ...(await answered(request(newest()))) }).toEqual({ data, status: 503, body: { v: 1, error: 'unread' } });
    }
    for (const data of [null, [], [{ verdict: 'written', generation: null }], [{ verdict: 'perhaps', generation: 4 }]]) {
      _clearRateLimits();
      state.db.functions.ops_release_report = () => ({ data, error: null });
      state.db.functions.ops_release_refuse = () => ({ data, error: null });
      for (const said of [report(), refusal()]) {
        expect({ data, ...(await answered(request(said))) }).toEqual({ data, status: 503, body: { v: 1, error: 'unread' } });
      }
    }
    const down = () => ({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    state.db.functions.ops_agent_enroll = down;
    state.db.functions.ops_agent_standing = down;
    state.db.functions.ops_release_newest = down;
    state.db.functions.ops_release_report = down;
    state.db.functions.ops_release_refuse = down;
    _clearRateLimits();
    expect((await answered(request(enrollment()))).status).toBe(503);
    expect((await answered(request(standing()))).status).toBe(503);
    expect((await answered(request(newest()))).status).toBe(503);
    expect((await answered(request(report()))).status).toBe(503);
    expect((await answered(request(refusal()))).status).toBe(503);
  });

  it('offers no release it cannot tell the moment of', async () => {
    for (const table of ['ops_releases', 'ops_starts', 'managed_servers']) {
      _clearRateLimits();
      offers([{ generation: 4, ...OFFERED }]);
      state.db.failures = { [table]: { code: '08006', message: 'connection reset' } };
      expect({ table, ...(await answered(request(newest()))) }).toEqual({ table, status: 503, body: { v: 1, error: 'unread' } });
    }
  });

  it('tells a person of an answer no build of ours reads, and leaves a refusal of the database to the door it came in by', async () => {
    verdict('admitted', 3);
    await answered(request(enrollment()));
    stands([{ server_id: SERVER, generation: null }]);
    await answered(request(standing()));
    expect(state.troubles.map(([site, , , tags]) => [site, tags])).toEqual([
      ['ops.agent', { ask: 'enroll', why: 'unread' }],
      ['ops.agent', { ask: 'standing', why: 'unread' }],
    ]);

    state.troubles = [];
    state.db.functions.ops_agent_enroll = () => ({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    await answered(request(enrollment()));
    expect(state.troubles).toEqual([]);
  });
});

describe('what the door writes down', () => {
  it('never holds the token, the key or the caller’s address', async () => {
    for (const word of ['enrolled', 'later', 'unknown', 'spent', 'reused']) {
      verdict(word, word === 'enrolled' ? 3 : null);
      await answered(request(enrollment()));
    }
    for (const rows of [[], [{ server_id: SERVER, generation: 4 }], null]) {
      stands(rows);
      await answered(request(standing()));
    }
    for (const rows of [[], [{ generation: 4, ...OFFERED }], null]) {
      offers(rows);
      await answered(request(newest()));
    }
    for (const word of ['written', 'settled', 'refused']) {
      hears(word);
      await answered(request(report('stuck')));
      await answered(request(refusal()));
    }
    const said = `${lines.join('\n')}${JSON.stringify(state.troubles)}`;
    expect(said).toContain(SERVER);
    for (const secret of [TOKEN, host.key, host.keyHex, '203.0.113.7']) expect(said).not.toContain(secret);
  });
});
