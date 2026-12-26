import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { toBase64Url } from '@/lib/crypto/base64url';
import { UPLOAD_LIMITER } from '@/lib/guardrails/edge-limiter';
import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import type { HostingError, HostingProvider, HostingResult, ProviderServer, ServerByName } from '@/lib/hosting/port';
import { IDEMPOTENT } from '@/lib/supabase/fetch';
import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase } from '@/test/fake-supabase';

import { HOSTING_WIRE } from './command';
import { signedBytes } from './signature';

/**
 * Rust Ops' hosting door at its boundary (ADR-190): a request in, a response out. An in-memory Supabase plays the
 * journal, the receipts and the server records, and a fake provider plays Contabo. What is promised: nothing is read
 * while the door is closed or before a request is signed by Rust Ops' key within the minute; a lookup reads the
 * provider under the allocation's own name; an order passes the receipt before the provider is called, its record is
 * read in the receipt's organisation only, it looks before it orders, and it answers unknown whenever the provider may
 * have acted, refused only when nothing was done.
 */

/** The provider's calls, each a mock. */
type FakeProvider = { [Call in keyof HostingProvider]: Mock<HostingProvider[Call]> };

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  provider: null as unknown as FakeProvider,
  credentials: [] as unknown[],
  troubles: [] as unknown[][],
}));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.troubles.push(args) }));
vi.mock('@/lib/contabo/adapter', () => ({
  contaboHosting: (credentials: unknown) => {
    state.credentials.push(credentials);
    return state.provider;
  },
}));

const { answerHostingCommand } = await import('./hosting-door');

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const ALLOCATION = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13';
const ANOTHER_SERVER = '2b7e4c90-1d3a-4f6b-8c2e-5a9d7f1e3b40';
const NAME = `uwu-${ALLOCATION}`;
const NOW = Date.parse('2026-12-21T10:00:00Z');
const URL_OF_DOOR = 'https://dashboard.example.test/api/ops/hosting';
/** What the door takes from one address in a minute: Rust Ops' suite holds its own pace under the same number (W-232). */
const { requestsPerMinute } = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../../runtime/ops/tests/contract/hosting/limits.json', import.meta.url)), 'utf8'),
) as { requestsPerMinute: number };

let signing: CryptoKey;
let publicKey: string;

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  signing = pair.privateKey;
  publicKey = toBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
});

const ok = <T>(value: T): Promise<HostingResult<T>> => Promise.resolve({ ok: true, value });

function freshProvider(): FakeProvider {
  const server: ProviderServer = { providerId: '9002', status: 'provisioning', ipv4: null, endsOn: null };
  return {
    probe: vi.fn<HostingProvider['probe']>(() => ok({ servers: 0 })),
    createServer: vi.fn<HostingProvider['createServer']>(() => ok(server)),
    getServer: vi.fn<HostingProvider['getServer']>(() => ok(server)),
    findServer: vi.fn<HostingProvider['findServer']>(() => ok<ServerByName>({ kind: 'none' })),
    cancelServer: vi.fn<HostingProvider['cancelServer']>(() => ok({ endsOn: '2027-01-31' })),
    reinstallServer: vi.fn<HostingProvider['reinstallServer']>(() => ok(null)),
    tookReinstall: vi.fn<HostingProvider['tookReinstall']>(() => ok(false)),
  };
}

/** A receipt function that answers `verdict` for the receipt's organisation `org`. */
function receipt(verdict: string, org: string | null = ORG): void {
  state.db.functions.ops_dispatch_once = () => ({ data: [{ verdict, intent_id: verdict === 'unreserved' ? null : 41, org_id: org }], error: null });
}

beforeEach(() => {
  _clearRateLimits();
  state.db = fakeDatabase();
  state.db.tables.ops_allocations = [{ server_id: ALLOCATION, org_id: ORG, generation: 3 }];
  state.db.tables.managed_servers = [
    { id: ANOTHER_SERVER, org_id: ORG, provider: 'contabo', region: 'US-east', plan: 'V999', status: 'ready' },
    { id: ALLOCATION, org_id: ORG, provider: 'contabo', region: 'EU', plan: 'V153', status: 'requested' },
  ];
  state.db.tables.ops_intents = [
    { id: 40, org_id: ORG, server_id: ALLOCATION, generation: 2, kind: 'create', attempt: 1, outcome: 'accepted', provider_ref: '9002' },
  ];
  receipt('dispatch');
  state.provider = freshProvider();
  state.credentials = [];
  state.troubles = [];
  vi.stubEnv('OPS_COMMAND_KEY', publicKey);
  for (const name of ['CONTABO_CLIENT_ID', 'CONTABO_CLIENT_SECRET', 'CONTABO_API_USER', 'CONTABO_API_PASSWORD']) vi.stubEnv(name, `${name}-value`);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

type Sent = { body?: string; timestamp?: string; signature?: string | null; address?: string; length?: string | null };

/** A request to the door: signed by Rust Ops' key at `NOW` unless told otherwise. */
async function request(command: Record<string, unknown> | string, sent: Sent = {}): Promise<Request> {
  const body = sent.body ?? (typeof command === 'string' ? command : JSON.stringify(command));
  const bytes = new TextEncoder().encode(body);
  const timestamp = sent.timestamp ?? String(NOW);
  const signature =
    sent.signature === undefined ? toBase64Url(new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, signing, signedBytes(HOSTING_WIRE, timestamp, bytes)))) : sent.signature;
  const headers = new Headers({ 'content-type': 'application/json', 'cf-connecting-ip': sent.address ?? '203.0.113.7', [HOSTING_WIRE.timestampHeader]: timestamp });
  if (signature !== null) headers.set(HOSTING_WIRE.signatureHeader, signature);
  if (sent.length !== null) headers.set('content-length', sent.length ?? String(bytes.byteLength));
  return new Request(URL_OF_DOOR, { method: 'POST', headers, body: bytes });
}

const lookup = { v: 1, command: 'lookup', allocation: ALLOCATION };
const create = { v: 1, command: 'create', allocation: ALLOCATION, generation: 3, attempt: 1 };
const cancel = { v: 1, command: 'cancel', allocation: ALLOCATION, generation: 3, attempt: 2 };

async function answered(req: Request | Promise<Request>): Promise<{ status: number; body: unknown }> {
  const res = await answerHostingCommand(await req, NOW);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const providerCalls = (): number => Object.values(state.provider).reduce((sum, fn) => sum + fn.mock.calls.length, 0);

describe('the door, before a command is read', () => {
  it('answers 404 and reads nothing while no key is set, and says so once when the key set is no key', async () => {
    vi.stubEnv('OPS_COMMAND_KEY', '');
    expect(await answered(request(create))).toEqual({ status: 404, body: null });
    vi.stubEnv('OPS_COMMAND_KEY', 'A'.repeat(43));
    expect(await answered(request(create))).toEqual({ status: 404, body: null });
    expect(await answered(request(create))).toEqual({ status: 404, body: null });
    expect(state.troubles.map(([where, , level]) => [where, level])).toEqual([['ops.hosting', 'error']]);
    expect(state.db.queries).toEqual([]);
    expect(state.db.calls).toEqual([]);
    expect(providerCalls()).toBe(0);
  });

  it('refuses a body whose length it is not told, or that is longer than a command, before it reads it', async () => {
    expect(await answered(request(create, { length: null }))).toMatchObject({ status: 411 });
    expect(await answered(request(create, { length: '1e3' }))).toMatchObject({ status: 411 });
    expect(await answered(request(create, { length: '2049' }))).toMatchObject({ status: 413 });
    expect(await answered(request('x'.repeat(2049)))).toMatchObject({ status: 413 });
    expect(state.db.calls).toEqual([]);
  });

  it('counts every address’s knocks before it reads a body, and counts another address apart', async () => {
    for (let knock = 0; knock < requestsPerMinute; knock += 1) {
      expect((await answered(request(lookup, { signature: null }))).status).toBe(401);
    }
    expect(await answered(request(lookup))).toMatchObject({ status: 429 });
    expect((await answered(request(lookup, { address: '198.51.100.9' }))).status).toBe(200);
  });

  it('borrows a shared counter that takes as many knocks from an address in a minute, in both Workers', () => {
    type Counter = { name: string; simple: { limit: number; period: number } };
    for (const file of ['wrangler.jsonc', 'wrangler.production.jsonc']) {
      const path = fileURLToPath(new URL(`../../../${file}`, import.meta.url));
      const { config } = ts.parseConfigFileTextToJson(path, readFileSync(path, 'utf8')) as { config?: { ratelimits?: Counter[] } };
      const counter = config?.ratelimits?.find((entry) => entry.name === UPLOAD_LIMITER);
      expect(counter?.simple, file).toEqual({ limit: requestsPerMinute, period: 60 });
    }
  });

  it('refuses with a 401, reading nothing, a command not signed by Rust Ops’ key, or signed out of the minute', async () => {
    const other = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const body = JSON.stringify(create);
    const forged = toBase64Url(
      new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, other.privateKey, signedBytes(HOSTING_WIRE, String(NOW), new TextEncoder().encode(body)))),
    );
    expect(await answered(request(create, { signature: forged }))).toMatchObject({ status: 401 });
    expect(await answered(request(create, { signature: null }))).toMatchObject({ status: 401 });
    expect(await answered(request(create, { timestamp: String(NOW - 60_001) }))).toMatchObject({ status: 401 });
    expect(state.db.calls).toEqual([]);
    expect(state.db.queries).toEqual([]);
    expect(providerCalls()).toBe(0);
  });

  it('refuses with a 400 a signed body that is not exactly a version 1 command', async () => {
    expect(await answered(request({ ...create, org: OTHER_ORG }))).toMatchObject({ status: 400 });
    expect(await answered(request({ ...create, attempt: 21 }))).toMatchObject({ status: 400 });
    expect(await answered(request('{"v":1'))).toMatchObject({ status: 400 });
    expect(state.db.calls).toEqual([]);
  });
});

describe('a lookup', () => {
  it('asks the provider for the allocation’s own name and says what it holds there', async () => {
    expect(await answered(request(lookup))).toEqual({ status: 200, body: { v: 1, lookup: 'nothing' } });
    expect(state.provider.findServer).toHaveBeenCalledWith(NAME);

    state.provider.findServer.mockReturnValue(ok({ kind: 'one', server: { providerId: '9002', status: 'needsAction', ipv4: null, endsOn: null } }));
    expect(await answered(request(lookup))).toEqual({ status: 200, body: { v: 1, lookup: 'server', reference: '9002', status: 'needsAction', endsOn: null } });

    state.provider.findServer.mockReturnValue(ok({ kind: 'several' }));
    expect(await answered(request(lookup))).toEqual({ status: 200, body: { v: 1, lookup: 'several' } });
    expect(state.provider.createServer).not.toHaveBeenCalled();
    expect(state.db.calls).toEqual([]);
  });

  // a cancelled server runs on to the end of its contract, so a cancel whose answer was lost is settled by its day
  it('says the day the provider ends a cancelled server on, and writes it down', async () => {
    const lines: string[] = [];
    const info = vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => void lines.push(args.join(' ')));
    try {
      state.provider.findServer.mockReturnValue(ok({ kind: 'one', server: { providerId: '9002', status: 'running', ipv4: null, endsOn: '2027-01-31' } }));
      expect(await answered(request(lookup))).toEqual({ status: 200, body: { v: 1, lookup: 'server', reference: '9002', status: 'running', endsOn: '2027-01-31' } });
      expect(lines).toEqual([`[ops.hosting] ${ALLOCATION}:lookup server 9002 running ends 2027-01-31`]);
    } finally {
      info.mockRestore();
    }
  });

  it('reads the server record in the allocation’s own organisation', async () => {
    state.db.tables.ops_allocations!.unshift({ server_id: ANOTHER_SERVER, org_id: OTHER_ORG, generation: 1 });
    await answered(request(lookup));
    expect(queriesBy(state.db, 'admin').find((q) => q.table === 'managed_servers')?.filters).toContainEqual(['org_id', 'eq', ORG]);
  });

  it('answers a lookup it could not finish with an error, never as nothing there', async () => {
    state.provider.findServer.mockReturnValue(Promise.resolve({ ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } }));
    expect((await answered(request(lookup))).status).toBe(502);

    state.db.tables.ops_allocations = [];
    expect((await answered(request(lookup))).status).toBe(400);

    state.db.tables.ops_allocations = [{ server_id: ALLOCATION, org_id: ORG, generation: 3 }];
    state.db.failures.managed_servers = { code: '57014', message: 'canceling statement due to statement timeout' };
    expect((await answered(request(lookup))).status).toBe(503);

    delete state.db.failures.managed_servers;
    vi.stubEnv('CONTABO_API_PASSWORD', '');
    expect((await answered(request(lookup))).status).toBe(503);
  });
});

describe('an order', () => {
  it('passes the receipt with its own intent, then orders the server named for its allocation with its record’s product and region', async () => {
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'accepted', reference: '9002' } });
    expect(state.db.calls).toMatchObject([
      { client: 'admin', fn: 'ops_dispatch_once', args: { p_server: ALLOCATION, p_generation: 3, p_kind: 'create', p_attempt: 1 } },
    ]);
    expect(state.provider.findServer).toHaveBeenCalledWith(NAME);
    expect(state.provider.createServer).toHaveBeenCalledWith({ productId: 'V153', region: 'EU', name: NAME });
  });

  it('asks for its receipt as a request that may be sent again: a receipt asked twice is added once and answers repeat (ADR-193)', async () => {
    await answered(request(create));
    expect(state.db.calls.map((call) => call.headers)).toEqual([{ [IDEMPOTENT.header]: IDEMPOTENT.value }]);
  });

  it('answers a repeat as unknown, and a stale or unreserved order as refused, and calls no provider for any of them', async () => {
    receipt('repeat');
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'unknown' } });
    receipt('stale');
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why: 'stale' } });
    receipt('unreserved', null);
    expect(await answered(request(cancel))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why: 'unreserved' } });
    expect(providerCalls()).toBe(0);
    expect(state.troubles.map(([, , , tags]) => tags)).toEqual([{ command: 'create', answer: 'unknown', why: 'repeat' }]);
  });

  it('answers unknown when the receipt could not be read, since it may have been added, and calls no provider', async () => {
    state.db.functions.ops_dispatch_once = () => ({ data: null, error: { code: '08006', message: 'connection failure' } });
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'unknown' } });
    state.db.functions.ops_dispatch_once = () => ({ data: [{ verdict: 'maybe', intent_id: 41, org_id: ORG }], error: null });
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'unknown' } });
    receipt('dispatch', null);
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'unknown' } });
    expect(providerCalls()).toBe(0);
    expect(state.troubles).toHaveLength(3);
  });

  it('takes a server already named for the allocation as the order, and hands two of them to a person', async () => {
    state.provider.findServer.mockReturnValue(ok({ kind: 'one', server: { providerId: '7001', status: 'running', ipv4: '203.0.113.9', endsOn: null } }));
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'accepted', reference: '7001' } });
    state.provider.findServer.mockReturnValue(ok({ kind: 'several' }));
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'unknown' } });
    expect(state.provider.createServer).not.toHaveBeenCalled();
  });

  it('orders nothing for a server that is there already: its record has an address, and the provider holds nothing under its name', async () => {
    state.db.tables.managed_servers = [{ id: ALLOCATION, org_id: ORG, provider: 'contabo', region: 'EU', plan: 'V153', hostname: '203.0.113.9' }];
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why: 'has-address' } });
    expect(state.provider.findServer).toHaveBeenCalledTimes(1);
    expect(state.provider.createServer).not.toHaveBeenCalled();
  });

  it('answers unknown when the provider may have ordered, and refused only when it certainly did not', async () => {
    const failing = (error: HostingError) => state.provider.createServer.mockReturnValueOnce(Promise.resolve({ ok: false, error }));
    failing({ kind: 'unknown', detail: 'The answer was cut off before it ended.' });
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'unknown' } });
    failing({ kind: 'rejected', status: 400, detail: 'Product not available in region.' });
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why: 'provider-refused' } });
    failing({ kind: 'unauthorized' });
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why: 'provider-refused' } });
    failing({ kind: 'unreachable', detail: 'fetch failed' });
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why: 'provider-unreachable' } });
    state.provider.findServer.mockReturnValueOnce(Promise.resolve({ ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } }));
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why: 'provider-unreachable' } });
    expect(state.provider.createServer).toHaveBeenCalledTimes(4);
    expect(state.troubles.map(([where, , , tags]) => [where, tags])).toEqual(
      [
        ['unknown', 'provider'],
        ['refused', 'provider-refused'],
        ['refused', 'provider-refused'],
        ['refused', 'provider-unreachable'],
        ['refused', 'provider-unreachable'],
      ].map(([answer, why]) => ['ops.hosting', { command: 'create', answer, why }]),
    );
  });

  it('refuses an order whose record cannot carry it: none, another organisation’s, incomplete, another provider’s, or no credentials', async () => {
    const refusedFor = async (why: string) => expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why } });
    state.db.tables.managed_servers = [{ id: ALLOCATION, org_id: OTHER_ORG, provider: 'contabo', region: 'EU', plan: 'V153' }];
    await refusedFor('no-server');
    state.db.tables.managed_servers = [{ id: ALLOCATION, org_id: ORG, provider: 'contabo', region: 'EU', plan: null }];
    await refusedFor('incomplete');
    state.db.tables.managed_servers = [{ id: ALLOCATION, org_id: ORG, provider: 'hetzner', region: 'EU', plan: 'CX22' }];
    await refusedFor('provider-unknown');
    state.db.tables.managed_servers = [{ id: ALLOCATION, org_id: ORG, provider: 'contabo', region: 'EU', plan: 'V153' }];
    vi.stubEnv('CONTABO_CLIENT_SECRET', '');
    await refusedFor('provider-unset');
    state.db.failures.managed_servers = { code: '57014', message: 'canceling statement due to statement timeout' };
    await refusedFor('unread');
    expect(providerCalls()).toBe(0);
  });
});

describe('the host of a new server', () => {
  const TOKEN = 'a1'.repeat(32);
  const opens = (row: { verdict: string; token: string | null }): void => void (state.db.functions.ops_agent_open = () => ({ data: [row], error: null }));
  const called = (): string[] => state.db.calls.map((call) => call.fn);

  beforeEach(() => {
    vi.stubEnv('OPS_AGENT_DOOR', '1');
    vi.stubEnv('DASHBOARD_URL', 'https://dashboard.example.test');
    vi.stubEnv('AGENT_PROGRAM', 'c4'.repeat(32));
    opens({ verdict: 'opened', token: TOKEN });
  });

  it('is prepared with a token of its own, opened for the order’s generation once nothing is found under its name', async () => {
    state.provider.findServer.mockImplementation(() => (expect(called()).toEqual(['ops_dispatch_once']), ok<ServerByName>({ kind: 'none' })));
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'accepted', reference: '9002' } });
    expect(called()).toEqual(['ops_dispatch_once', 'ops_agent_open']);
    expect(state.db.calls[1]?.args).toMatchObject({ p_server: ALLOCATION, p_generation: 3 });
    const cloudInit = state.provider.createServer.mock.calls[0]?.[0].cloudInit;
    expect(cloudInit).toContain(TOKEN);
    expect(cloudInit).toContain(`https://dashboard.example.test/agent/uwu-agent-${'c4'.repeat(32)}`);
  });

  // the token rides with the server the earlier order made: another would end it
  it('keeps the token its server came with when the order is found already made, and a cancel opens none', async () => {
    state.provider.findServer.mockReturnValue(ok({ kind: 'one', server: { providerId: '7001', status: 'running', ipv4: null, endsOn: null } }));
    await answered(request(create));
    await answered(request(cancel));
    expect(called()).toEqual(['ops_dispatch_once', 'ops_dispatch_once']);
  });

  it('is not ordered when no token was opened for it, and the order is refused with nothing done', async () => {
    opens({ verdict: 'held', token: null });
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why: 'held' } });
    opens({ verdict: 'stale', token: null });
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why: 'stale' } });
    expect(state.troubles).toEqual([]);
    state.db.functions.ops_agent_open = () => ({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why: 'unread' } });
    vi.stubEnv('DASHBOARD_URL', 'http://localhost:3000');
    expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why: 'agent-unset' } });
    expect(state.provider.createServer).not.toHaveBeenCalled();
    expect(state.troubles.map(([, , , tags]) => tags)).toEqual(['unread', 'agent-unset'].map((why) => ({ command: 'create', answer: 'refused', why })));
  });

  it('is named in no line with its token, though the provider repeats what it was sent', async () => {
    const lines: string[] = [];
    const info = vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => void lines.push(args.join(' ')));
    try {
      await answered(request(create));
      state.provider.createServer.mockImplementation((server) =>
        Promise.resolve({ ok: false, error: { kind: 'unknown', detail: `not a userData: ${server.cloudInit ?? ''}` } }),
      );
      expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'unknown' } });
    } finally {
      info.mockRestore();
    }
    expect(state.troubles).toHaveLength(1);
    expect(JSON.stringify([lines, state.troubles])).toContain('not a userData');
    expect(JSON.stringify([lines, state.troubles])).not.toContain(TOKEN);
  });
});

describe('the server’s address', () => {
  const found = (ipv4: string | null) =>
    state.provider.findServer.mockReturnValue(ok({ kind: 'one', server: { providerId: '9002', status: 'running', ipv4, endsOn: null } }));
  const hostname = (): unknown => state.db.tables.managed_servers!.find((row) => row.id === ALLOCATION)?.hostname;
  const writes = () => queriesBy(state.db, 'admin').filter((query) => query.table === 'managed_servers' && query.op === 'update');

  it('is kept on its record once a lookup finds the server with one, in its own organisation alone', async () => {
    found('203.0.113.9');
    await answered(request(lookup));
    expect(hostname()).toBe('203.0.113.9');
    expect(state.db.tables.managed_servers!.find((row) => row.id === ANOTHER_SERVER)?.hostname).toBeUndefined();
    expect(writes().map((query) => query.filters)).toEqual([[['org_id', 'eq', ORG], ['id', 'eq', ALLOCATION]]]);
  });

  it('is kept when an order finds its server made', async () => {
    found('203.0.113.9');
    await answered(request(create));
    expect(hostname()).toBe('203.0.113.9');
  });

  it('is kept when an order makes a server that has one already', async () => {
    state.provider.createServer.mockReturnValue(ok({ providerId: '9003', status: 'provisioning', ipv4: '198.51.100.7', endsOn: null }));
    await answered(request(create));
    expect(hostname()).toBe('198.51.100.7');
  });

  it('is written once, follows the provider when it changes, and stays while the provider says none', async () => {
    found('203.0.113.9');
    await answered(request(lookup));
    await answered(request(lookup));
    expect(writes()).toHaveLength(1);
    found(null);
    await answered(request(lookup));
    expect(hostname()).toBe('203.0.113.9');
    found('198.51.100.7');
    await answered(request(lookup));
    expect(hostname()).toBe('198.51.100.7');
    expect(writes()).toHaveLength(2);
  });

  it('is only ever an address: whatever else the provider puts there is not written', async () => {
    for (const said of ['not an address', '203.0.113.9 <b>', 'https://203.0.113.9/']) {
      found(said);
      await answered(request(lookup));
    }
    expect(writes()).toEqual([]);
  });

  it('never fails the lookup or the order when it cannot be written', async () => {
    found('203.0.113.9');
    state.db.failures['managed_servers:update'] = { code: '57014', message: 'canceling statement due to statement timeout' };
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      expect(await answered(request(lookup))).toMatchObject({ status: 200 });
      expect(await answered(request(create))).toEqual({ status: 200, body: { v: 1, answer: 'accepted', reference: '9002' } });
      expect(warned).toHaveBeenCalledTimes(2);
    } finally {
      warned.mockRestore();
    }
  });
});

describe('a cancel', () => {
  it('ends the server the journal’s accepted order names, and says so with its reference', async () => {
    state.db.tables.ops_intents!.unshift({ id: 39, org_id: ORG, server_id: ALLOCATION, generation: 1, kind: 'create', attempt: 1, outcome: 'refused', provider_ref: null });
    expect(await answered(request(cancel))).toEqual({ status: 200, body: { v: 1, answer: 'accepted', reference: '9002' } });
    expect(state.db.calls).toMatchObject([{ fn: 'ops_dispatch_once', args: { p_kind: 'cancel', p_attempt: 2 } }]);
    expect(state.provider.cancelServer).toHaveBeenCalledWith('9002');
    expect(state.provider.createServer).not.toHaveBeenCalled();
  });

  it('refuses to end a server no order of the receipt’s organisation was accepted for', async () => {
    state.db.tables.ops_intents = [
      { id: 40, org_id: OTHER_ORG, server_id: ALLOCATION, generation: 2, kind: 'create', attempt: 1, outcome: 'accepted', provider_ref: '9002' },
      { id: 41, org_id: ORG, server_id: ALLOCATION, generation: 3, kind: 'create', attempt: 1, outcome: 'refused', provider_ref: null },
    ];
    expect(await answered(request(cancel))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why: 'not-ordered' } });
    expect(providerCalls()).toBe(0);
  });

  it('answers unknown when the provider may have ended it, and refused when it certainly did not', async () => {
    state.provider.cancelServer.mockReturnValueOnce(Promise.resolve({ ok: false, error: { kind: 'unknown', detail: 'HTTP 502' } }));
    expect(await answered(request(cancel))).toEqual({ status: 200, body: { v: 1, answer: 'unknown' } });
    state.provider.cancelServer.mockReturnValueOnce(Promise.resolve({ ok: false, error: { kind: 'rejected', status: 404, detail: 'Not found.' } }));
    expect(await answered(request(cancel))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why: 'provider-refused' } });
  });
});

describe('a reinstall', () => {
  const reinstall = { v: 1, command: 'reinstall', allocation: ALLOCATION, generation: 3, attempt: 2 };
  const TOKEN = 'a1'.repeat(32);
  /** `uwu-reinstall/v1:<allocation>:3:2` through SHA-256, its first 16 bytes as a version 4 UUID; worked out apart, with sha256sum. */
  const ITS_NAME = '734f62dd-0a95-4450-bca5-48ca123c3df2';
  const refusedFor = async (why: string): Promise<void> => expect(await answered(request(reinstall))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why } });

  beforeEach(() => {
    for (const [name, value] of Object.entries({ OPS_REINSTALL: '1', OPS_AGENT_DOOR: '1', DASHBOARD_URL: 'https://dashboard.example.test', AGENT_PROGRAM: 'c4'.repeat(32) })) vi.stubEnv(name, value);
    state.db.functions.ops_agent_open = () => ({ data: [{ verdict: 'opened', token: TOKEN }], error: null });
    state.provider.findServer.mockReturnValue(ok<ServerByName>({ kind: 'one', server: { providerId: '9002', status: 'running', ipv4: null, endsOn: null } }));
  });

  it('wipes the server the journal’s order made, once its receipt is in, with the way in of a new agent and a name of its own', async () => {
    state.provider.reinstallServer.mockImplementation(() => (expect(state.db.calls.map((call) => call.fn)).toEqual(['ops_dispatch_once', 'ops_agent_open']), ok(null)));
    expect(await answered(request(reinstall))).toEqual({ status: 200, body: { v: 1, answer: 'accepted', reference: '9002' } });
    expect(state.db.calls).toMatchObject([
      { fn: 'ops_dispatch_once', args: { p_server: ALLOCATION, p_generation: 3, p_kind: 'reinstall', p_attempt: 2 } },
      { fn: 'ops_agent_open', args: { p_server: ALLOCATION, p_generation: 3 } },
    ]);
    expect(state.provider.findServer).toHaveBeenCalledWith(NAME);
    expect(state.provider.reinstallServer).toHaveBeenCalledTimes(1);
    expect(state.provider.reinstallServer).toHaveBeenCalledWith('9002', { requestId: ITS_NAME, cloudInit: expect.stringContaining(TOKEN) as string });
    expect(state.provider.createServer).not.toHaveBeenCalled();
  });

  it('is refused before its receipt while reinstalls are switched off, and says so', async () => {
    for (const off of ['', '0', 'true']) {
      vi.stubEnv('OPS_REINSTALL', off);
      await refusedFor('reinstall-off');
    }
    expect(state.db.calls).toEqual([]);
    expect(providerCalls()).toBe(0);
    expect(state.troubles[0]?.[3]).toEqual({ command: 'reinstall', answer: 'refused', why: 'reinstall-off' });
    // no other order asks the switch
    expect(await answered(request(cancel))).toMatchObject({ body: { answer: 'accepted' } });
  });

  it('wipes nothing when its receipt says repeat, stale or unreserved', async () => {
    receipt('repeat');
    expect(await answered(request(reinstall))).toEqual({ status: 200, body: { v: 1, answer: 'unknown' } });
    receipt('stale');
    await refusedFor('stale');
    receipt('unreserved', null);
    await refusedFor('unreserved');
    expect(providerCalls()).toBe(0);
  });

  // two records name the server, the journal's and the provider's: a number mistyped in one would wipe another customer's
  it('wipes only a server the journal and the provider both name for this allocation, and it alone', async () => {
    const standing = (value: ServerByName): void => void state.provider.findServer.mockReturnValueOnce(ok(value));
    standing({ kind: 'one', server: { providerId: '9003', status: 'running', ipv4: null, endsOn: null } });
    await refusedFor('mismatch');
    standing({ kind: 'none' });
    await refusedFor('mismatch');
    standing({ kind: 'several' });
    await refusedFor('mismatch');
    state.provider.findServer.mockReturnValueOnce(Promise.resolve({ ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } }));
    await refusedFor('provider-unreachable');
    state.db.tables.ops_intents = [{ id: 40, org_id: OTHER_ORG, server_id: ALLOCATION, generation: 2, kind: 'create', attempt: 1, outcome: 'accepted', provider_ref: '9002' }];
    await refusedFor('not-ordered');
    state.db.tables.managed_servers = [{ id: ALLOCATION, org_id: OTHER_ORG, provider: 'contabo', region: 'EU', plan: 'V153' }];
    await refusedFor('no-server');
    expect(state.provider.reinstallServer).not.toHaveBeenCalled();
    expect(state.db.calls.map((call) => call.fn)).not.toContain('ops_agent_open');
  });

  it('wipes nothing it could not bring back: no way in for a new agent, no reinstall', async () => {
    state.db.functions.ops_agent_open = () => ({ data: [{ verdict: 'held', token: null }], error: null });
    await refusedFor('held');
    vi.stubEnv('AGENT_PROGRAM', '');
    await refusedFor('agent-unset');
    // an order may go without an agent; a wiped server nobody can enter may not
    vi.stubEnv('OPS_AGENT_DOOR', '');
    await refusedFor('agent-unset');
    expect(state.provider.reinstallServer).not.toHaveBeenCalled();
  });

  it('answers unknown when the provider may have taken it, and refused when it certainly did not, and never tries twice', async () => {
    const failing = (error: HostingError) => state.provider.reinstallServer.mockReturnValueOnce(Promise.resolve({ ok: false, error }));
    failing({ kind: 'unknown', detail: `HTTP 502 ${TOKEN}` });
    expect(await answered(request(reinstall))).toEqual({ status: 200, body: { v: 1, answer: 'unknown' } });
    failing({ kind: 'rejected', status: 409, detail: 'Instance is not reinstallable.' });
    await refusedFor('provider-refused');
    expect(state.provider.reinstallServer).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(state.troubles)).not.toContain(TOKEN);
  });

  describe('asked about afterwards', () => {
    const outcome = { v: 1, command: 'outcome', allocation: ALLOCATION, generation: 3, attempt: 2 };
    const theIntent = (over: Record<string, unknown> = {}) => ({ id: 77, org_id: ORG, server_id: ALLOCATION, generation: 3, kind: 'reinstall', attempt: 2, outcome: 'unknown', provider_ref: null, ...over });

    beforeEach(() => {
      // beside it, the attempt before it and the end of the same contract, neither of them the one asked about
      state.db.tables.ops_intents!.push(theIntent({ id: 75, attempt: 1, outcome: 'refused' }), theIntent({ id: 76, kind: 'cancel', outcome: 'reserved' }), theIntent());
      state.db.tables.ops_dispatches = [{ intent_id: 77, org_id: ORG, dispatched_at: '2026-12-21T09:00:00Z' }];
    });

    it('is accepted once the provider’s own record holds it by its name', async () => {
      state.provider.tookReinstall.mockReturnValue(ok(true));
      expect(await answered(request(outcome))).toEqual({ status: 200, body: { v: 1, answer: 'accepted', reference: '9002' } });
      expect(state.provider.tookReinstall).toHaveBeenCalledWith('9002', ITS_NAME);
    });

    // the record may be written later than it is read, so what is not there is not refused: a second one would wipe twice
    it('stays unknown while the provider’s record does not hold it', async () => {
      expect(await answered(request(outcome))).toEqual({ status: 200, body: { v: 1, answer: 'unknown' } });
      expect(state.troubles).toEqual([]);
    });

    it('was never sent when the door holds no receipt for it, since none is given once it is unknown', async () => {
      state.db.tables.ops_dispatches = [{ intent_id: 78, org_id: ORG, dispatched_at: '2026-12-21T09:00:00Z' }];
      expect(await answered(request(outcome))).toEqual({ status: 200, body: { v: 1, answer: 'refused', why: 'never-sent' } });
      expect(providerCalls()).toBe(0);
    });

    it('is unknown while its reservation still stands, whose request may be on its way to the door', async () => {
      state.db.tables.ops_intents = state.db.tables.ops_intents!.map((row) => (row.id === 77 ? theIntent({ outcome: 'reserved' }) : row));
      state.db.tables.ops_dispatches = [];
      expect(await answered(request(outcome))).toEqual({ status: 200, body: { v: 1, answer: 'unknown' } });
      expect(providerCalls()).toBe(0);
    });

    it('acts on nothing, whatever it finds, and needs no switch', async () => {
      vi.stubEnv('OPS_REINSTALL', '');
      await answered(request(outcome));
      state.db.tables.ops_dispatches = [];
      await answered(request(outcome));
      expect(state.db.calls).toEqual([]);
      expect(state.db.queries.filter((query) => query.op !== 'select')).toEqual([]);
      const { reinstallServer, createServer, cancelServer } = state.provider;
      for (const write of [reinstallServer, createServer, cancelServer]) expect(write).not.toHaveBeenCalled();
    });

    it('answers what it could not finish with an error, never as an outcome', async () => {
      state.provider.tookReinstall.mockReturnValue(Promise.resolve({ ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } }));
      expect((await answered(request(outcome))).status).toBe(502);
      state.db.failures.ops_dispatches = { code: '57014', message: 'canceling statement due to statement timeout' };
      expect((await answered(request(outcome))).status).toBe(503);
      delete state.db.failures.ops_dispatches;
      state.db.tables.ops_intents = [theIntent({ org_id: OTHER_ORG })];
      expect((await answered(request(outcome))).status).toBe(400);
      expect((await answered(request({ ...outcome, attempt: 3 }))).status).toBe(400);
    });

    it('reads the intent and its receipt in the allocation’s own organisation', async () => {
      await answered(request(outcome));
      for (const table of ['ops_intents', 'ops_dispatches', 'managed_servers']) {
        const read = queriesBy(state.db, 'admin').filter((query) => query.table === table);
        expect(read.length).toBeGreaterThan(0);
        for (const query of read) expect(query.filters).toContainEqual(['org_id', 'eq', ORG]);
      }
    });
  });
});

describe('what the door writes down', () => {
  it('writes one line a command that names its intent and its answer, and never its signature or its body', async () => {
    const lines: string[] = [];
    const info = vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => void lines.push(args.join(' ')));
    try {
      const sent = await request(create);
      const signature = sent.headers.get(HOSTING_WIRE.signatureHeader) ?? '';
      await answerHostingCommand(sent, NOW);
      expect(lines).toEqual([`[ops.hosting] ${ALLOCATION}:3:create#1 accepted 9002`]);
      expect(lines.join('')).not.toContain(signature);
    } finally {
      info.mockRestore();
    }
  });
});
