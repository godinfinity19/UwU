import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';
import { serverLog } from '@/test/server-log';

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const CONN = '33333333-3333-4333-8333-333333333333';
const RUN = '44444444-4444-4444-8444-444444444444';

const state: { db: FakeDatabase } = { db: fakeDatabase() };

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/net/safe-url', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/safe-url')>()),
  assertPublicHttpUrl: async () => ({ ok: true }),
}));
vi.mock('@/lib/crypto/encryption', () => ({ decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1') }));

const { filesRunOf, openRunDoor } = await import('./run-door');

const burn = (engineRunId: string, status: string, startedAt: string, overrides: Row = {}): Row => ({
  id: crypto.randomUUID(),
  org_id: ORG,
  connection_id: CONN,
  engine_run_id: engineRunId,
  status,
  started_at: startedAt,
  request: { v: 1, hooksOf: RUN, written: 2, plain: 0 },
  ...overrides,
});

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.tables.engine_connections = [{ id: CONN, org_id: ORG, engine: 'n8n', base_url: 'https://n8n.shop.example.com', webhook_secret_ciphertext: 'sealed(secret)' }];
  state.db.tables.workflow_runs = [{ id: RUN, org_id: ORG, connection_id: CONN, engine_run_id: '42', status: 'succeeded', request: null }];
});

describe('openRunDoor', () => {
  it('opens a run’s own files when it was never burned', async () => {
    const opened = await openRunDoor(ORG, RUN);
    expect('engineRunId' in opened ? opened.engineRunId : null).toBe('42');
  });

  it('opens a stories run’s newest burn that succeeded, so what is published is the story with its line (ADR-141 #3)', async () => {
    state.db.tables.workflow_runs?.push(
      burn('50', 'succeeded', '2026-11-28T10:00:00Z'),
      burn('51', 'failed', '2026-11-28T11:00:00Z'),
      burn('52', 'running', '2026-11-28T12:00:00Z'),
      burn('53', 'succeeded', '2026-11-28T13:00:00Z', { org_id: OTHER_ORG }),
    );
    const opened = await openRunDoor(ORG, RUN);
    expect('engineRunId' in opened ? opened.engineRunId : null).toBe('50');
    // the burns were read for this organisation and this run's connection alone
    const read = state.db.queries.filter((query) => query.table === 'workflow_runs' && query.filters.some(([column]) => column === 'request->>hooksOf'));
    expect(read[0]?.filters).toEqual(expect.arrayContaining([['org_id', 'eq', ORG], ['connection_id', 'eq', CONN], ['request->>hooksOf', 'eq', RUN]]));
  });
});

describe('filesRunOf, as full automation reads it with no person present (ADR-152)', () => {
  it('names a clips or stories run’s newest burn that succeeded, so what goes out is what the gallery shows (BUG-48)', async () => {
    state.db.tables.workflow_runs?.push(burn('60', 'succeeded', '2026-11-28T10:00:00Z'), burn('61', 'failed', '2026-11-28T11:00:00Z'));
    expect(await filesRunOf(ORG, RUN, CONN, '42')).toBe('60');
  });

  it('names the run itself when it was never burned, or its burns cannot be read, and the log says why', async () => {
    expect(await filesRunOf(ORG, RUN, CONN, '42')).toBe('42');
    const logged = serverLog();
    state.db.failures = { workflow_runs: { code: '57014', message: 'canceling statement due to statement timeout' } };
    expect(await filesRunOf(ORG, RUN, CONN, '42')).toBe('42');
    expect(logged()).toContain('reading a run’s burns failed: 57014');
  });
});
