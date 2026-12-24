import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * Where a run's file lies in the archive Google made, asked for by the media service with the pass its run was handed.
 * The whole way in: the gateway, the pass and the kept export, with only the database and the seal stood in for.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const CONN = '33333333-3333-4333-8333-333333333333';
const EXPORT = '44444444-4444-4444-8444-444444444444';
const NOW = Date.UTC(2026, 11, 24, 14, 0, 0);
const ADDRESSES = ['https://storage.googleapis.com/export/1.zip?X-Goog-Signature=one', 'https://storage.googleapis.com/export/2.zip?X-Goog-Signature=two'];
const FILE = { export: EXPORT, at: 1, offset: 4096, packed: 900, size: 1200, method: 'deflated', crc: 7 } as const;

const state: { db: FakeDatabase } = { db: fakeDatabase() };

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => {
    const opened = /^sealed\((.*)\)$/s.exec(sealed);
    if (!opened?.[1]) throw new Error('Invalid ciphertext format.');
    return opened[1];
  },
}));
vi.mock('@/lib/urls', () => ({ dashboardUrl: () => 'https://dashboard.example.com' }));

const { answerModelAsk } = await import('./gateway');
const { hearingHandoff, sealPass } = await import('./pass');

const kept = (overrides: Row = {}): Row => ({
  id: EXPORT,
  org_id: ORG,
  state: 'complete',
  addresses_ciphertext: `sealed(${JSON.stringify(ADDRESSES)})`,
  addresses_end_at: new Date(NOW + 1).toISOString(),
  ...overrides,
});

const ask = (pass = sealPass(ORG, CONN, NOW, FILE)) => {
  const form = new FormData();
  form.set('pass', pass);
  form.set('shape', 'file');
  return answerModelAsk(form, NOW);
};

beforeEach(() => {
  _clearRateLimits();
  vi.stubEnv('DOOR_TRIALS', `automatic:${ORG}`);
  state.db = fakeDatabase();
  state.db.tables.engine_connections = [{ id: CONN, org_id: ORG, engine: 'n8n' }];
  state.db.tables.portability_exports = [kept()];
});

describe('where a run’s file lies, asked for by its media service', () => {
  it('answers the one archive’s address and the one entry’s numbers', async () => {
    expect(await ask()).toEqual({ status: 200, body: { address: ADDRESSES[1], offset: 4096, packed: 900, size: 1200, method: 'deflated', crc: 7 } });
  });

  it('is in the pass a run is handed, and no address with it', async () => {
    const handed = hearingHandoff(ORG, CONN, NOW, FILE);
    expect(JSON.stringify(handed)).not.toContain('Signature');
    expect((await ask(handed?.pass)).status).toBe(200);
  });

  it('refuses a pass that was handed no file', async () => {
    expect(await ask(sealPass(ORG, CONN, NOW))).toEqual({ status: 400, body: { refused: 'file' } });
  });

  it('refuses while the way is shut for the workspace, whatever its run was handed', async () => {
    vi.stubEnv('DOOR_TRIALS', `automatic:${OTHER_ORG} takeout:${ORG}`);
    expect(await ask()).toEqual({ status: 403, body: { refused: 'door' } });
    expect(state.db.queries.map((query) => query.table)).not.toContain('portability_exports');
  });

  it.each([
    ['another workspace’s export', { org_id: OTHER_ORG }],
    ['an export that is not finished', { state: 'failed', addresses_ciphertext: null, addresses_end_at: null }],
    ['addresses that have ended', { addresses_end_at: new Date(NOW).toISOString() }],
    ['an archive that is no longer among them', { addresses_ciphertext: `sealed(${JSON.stringify([ADDRESSES[0]])})` }],
  ])('has nothing to give for %s', async (_what, overrides) => {
    state.db.tables.portability_exports = [kept(overrides)];
    expect(await ask()).toEqual({ status: 410, body: { refused: 'ended' } });
  });

  it('asks to be asked again when the record could not be read', async () => {
    state.db.failures = { portability_exports: { code: '57014', message: 'timeout' } };
    expect(await ask()).toEqual({ status: 503, body: { refused: 'record' } });
  });

  it('answers a run’s few tries, and not a stream of them', async () => {
    const pass = sealPass(ORG, CONN, NOW, FILE);
    for (let n = 0; n < 10; n += 1) expect((await ask(pass)).status).toBe(200);
    expect(await ask(pass)).toEqual({ status: 429, body: { refused: 'allowance' } });
  });
});

describe('what the media service asks with and reads (`uwu_media/handover.py`)', () => {
  const source = readFileSync(fileURLToPath(new URL('../../../../addons/media/uwu_media/handover.py', import.meta.url)), 'utf8');

  it('names this shape, and every way of packing and every number the answer says', async () => {
    expect(source).toContain("SHAPE = 'file'");
    expect(/^METHODS = \{(.*)\}$/m.exec(source)?.[1]?.match(/'(\w+)'/g)).toEqual(["'stored'", "'deflated'"]);
    const read = [...source.matchAll(/said\['(\w+)'\]/g)].map((match) => match[1]);
    expect(read.sort()).toEqual(Object.keys((await ask() as { body: object }).body).sort());
  });

  it('takes a pass as long as one with a file is', async () => {
    vi.resetModules();
    vi.doUnmock('@/lib/crypto/encryption');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', randomBytes(32).toString('base64'));
    const { sealPass: sealed } = await import('./pass');
    const largest = Number.MAX_SAFE_INTEGER;
    const taken = Number(/^LONGEST_URL, LONGEST_PASS = \d+, (\d+)$/m.exec(source)?.[1]);
    expect(sealed(ORG, CONN, NOW, { ...FILE, at: 499, offset: largest, packed: largest, size: largest, crc: 0xffffffff }).length).toBeLessThan(taken);
  });
});
