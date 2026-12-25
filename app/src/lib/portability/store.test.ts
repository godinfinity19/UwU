import { beforeEach, describe, expect, it, vi } from 'vitest';

import { encryptSecret } from '@/lib/crypto/encryption';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';
import type { PortabilityExportRow, PortabilityGrantRow } from '@/types/db';

/**
 * The grant and its exports as the server keeps them, at the folder's door: tokens and signed addresses are written
 * sealed, every query names its organization, a newer consent is never overwritten by an older one's renewal, and
 * only the worker whose turn it is writes what Google said. What Postgres itself holds is in
 * `test/sql/portability-exports.test.ts`.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const PERSON = '33333333-3333-4333-8333-333333333333';
const GRANT = '44444444-4444-4444-8444-444444444444';
const EXPORT = '55555555-5555-4555-8555-555555555555';
const CHANNEL = 'UC' + 'a'.repeat(22);
const NOW_ISO = '2026-12-01T12:00:00.000Z';
const NOW = Date.parse(NOW_ISO);
const ADDRESSES = ['https://storage.googleapis.com/a?sig=1', 'https://storage.googleapis.com/b?sig=2'];
const TOKENS = { accessToken: 'access-1', accessExpiresAt: '2026-12-01T13:00:00.000Z', refreshToken: 'refresh-1', refreshExpiresAt: '2027-05-30T12:00:00.000Z' };

const state: { db: FakeDatabase } = { db: fakeDatabase() };
/** the grant's refresh token as it stands in its row, sealed once for each test */
let sealedRefresh = '';
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));

const door = await import('./index');

const grants = (): Row[] => state.db.tables.portability_grants ?? [];
const exportsKept = (): Row[] => state.db.tables.portability_exports ?? [];

const grantRow = (values: Partial<PortabilityGrantRow> = {}): PortabilityGrantRow => ({
  id: GRANT,
  org_id: ORG,
  channel_id: CHANNEL,
  granted_by: PERSON,
  token_ciphertext: 'sealed-access',
  token_expires_at: NOW_ISO,
  refresh_ciphertext: sealedRefresh,
  grant_ends_at: '2027-05-30T12:00:00.000Z',
  created_at: NOW_ISO,
  updated_at: 'version-1',
  ...values,
});

const exportRow = (values: Partial<PortabilityExportRow> = {}): PortabilityExportRow => ({
  id: EXPORT,
  org_id: ORG,
  grant_id: GRANT,
  state: 'asked',
  job_id: null,
  job_at: null,
  asked_at: NOW_ISO,
  checked_at: null,
  tries: 0,
  next_start_at: NOW_ISO,
  held_until: null,
  addresses_ciphertext: null,
  addresses_end_at: null,
  created_at: NOW_ISO,
  updated_at: 'version-1',
  ...values,
});
const RUNNING = exportRow({ state: 'in-progress', job_id: 'job-1', job_at: NOW_ISO });

/** Someone else changes the stored row between this worker's read and its write. */
function movedMeanwhile(table: 'portability_grants' | 'portability_exports', values: Row): void {
  state.db.beforeWrite = () => Object.assign(state.db.tables[table]?.[0] ?? {}, values);
}

/** The key rotation seals the same refresh token again, once, between a read and its write. */
function resealedOnce(): void {
  state.db.beforeWrite = () => {
    state.db.beforeWrite = undefined;
    Object.assign(state.db.tables.portability_grants?.[0] ?? {}, { refresh_ciphertext: encryptSecret('refresh-1') });
  };
}

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));
  state.db = fakeDatabase();
  sealedRefresh = encryptSecret('refresh-1');
});

describe('a grant', () => {
  it('is kept with both tokens sealed, and opened again for the organization that holds it', async () => {
    expect(await door.keepGrant(ORG, { channelId: CHANNEL, personId: PERSON, tokens: TOKENS })).toBe(true);
    expect(JSON.stringify(grants())).not.toMatch(/access-1|refresh-1/);
    const kept = await door.readGrant(ORG, CHANNEL);
    expect(kept).toMatchObject({ granted_by: PERSON, grant_ends_at: TOKENS.refreshExpiresAt });
    expect(door.grantTokens(kept as PortabilityGrantRow)).toEqual(TOKENS);
    expect(await door.readGrant(OTHER_ORG, CHANNEL)).toBeNull();
  });

  it('given again for the same channel replaces the tokens in its one row', async () => {
    await door.keepGrant(ORG, { channelId: CHANNEL, personId: PERSON, tokens: TOKENS });
    await door.keepGrant(ORG, { channelId: CHANNEL, personId: PERSON, tokens: { ...TOKENS, refreshToken: 'refresh-2' } });
    expect(grants()).toHaveLength(1);
    expect(door.grantTokens((await door.readGrant(ORG, CHANNEL)) as PortabilityGrantRow)).toMatchObject({ refreshToken: 'refresh-2' });
  });

  it('takes a renewed token, and a later end when the person prolonged it', async () => {
    state.db.tables.portability_grants = [grantRow()];
    const renewed = await door.keepRenewedToken(ORG, grantRow(), { accessToken: 'access-2', accessExpiresAt: '2026-12-01T14:00:00.000Z', refreshToken: null, refreshExpiresAt: '2027-08-01T00:00:00.000Z' });
    expect(renewed).toMatchObject({ token_expires_at: '2026-12-01T14:00:00.000Z', refresh_ciphertext: sealedRefresh, grant_ends_at: '2027-08-01T00:00:00.000Z' });
    expect(JSON.stringify(grants())).not.toContain('access-2');
  });

  it('seals a refresh token the renewal replaced', async () => {
    state.db.tables.portability_grants = [grantRow()];
    const renewed = await door.keepRenewedToken(ORG, grantRow(), { accessToken: 'access-2', accessExpiresAt: '2026-12-01T14:00:00.000Z', refreshToken: 'refresh-2', refreshExpiresAt: null });
    expect(JSON.stringify(grants())).not.toContain('refresh-2');
    expect(door.grantTokens(renewed as PortabilityGrantRow)).toMatchObject({ refreshToken: 'refresh-2' });
  });

  it('is not renewed or ended through another organization', async () => {
    state.db.tables.portability_grants = [grantRow()];
    expect(await door.endGrant(OTHER_ORG, grantRow(), NOW)).toBeNull();
    expect(grants()[0]).toMatchObject({ grant_ends_at: '2027-05-30T12:00:00.000Z' });
  });

  it('keeps the end it had when a renewal names none', async () => {
    state.db.tables.portability_grants = [grantRow()];
    await door.keepRenewedToken(ORG, grantRow(), { accessToken: 'access-2', accessExpiresAt: '2026-12-01T14:00:00.000Z', refreshToken: null, refreshExpiresAt: null });
    expect(grants()[0]).toMatchObject({ grant_ends_at: '2027-05-30T12:00:00.000Z' });
  });

  it('ends now when Google no longer honours it', async () => {
    state.db.tables.portability_grants = [grantRow()];
    expect(await door.endGrant(ORG, grantRow(), NOW)).toMatchObject({ grant_ends_at: NOW_ISO });
  });

  it('a renewal or a refusal of the old tokens leaves a consent given meanwhile as it is', async () => {
    const renewal = { accessToken: 'access-2', accessExpiresAt: '2026-12-01T14:00:00.000Z', refreshToken: null, refreshExpiresAt: null };
    for (const write of [() => door.keepRenewedToken(ORG, grantRow(), renewal), () => door.endGrant(ORG, grantRow(), NOW)]) {
      state.db.tables.portability_grants = [grantRow()];
      const newer = encryptSecret('refresh-9');
      movedMeanwhile('portability_grants', { refresh_ciphertext: newer });
      expect(await write()).toBeNull();
      expect(grants()[0]).toMatchObject({ refresh_ciphertext: newer, token_ciphertext: 'sealed-access', grant_ends_at: '2027-05-30T12:00:00.000Z' });
    }
  });

  it('keeps a renewal, and an end, over a consent the key rotation sealed again meanwhile', async () => {
    const renewal = { accessToken: 'access-2', accessExpiresAt: '2026-12-01T14:00:00.000Z', refreshToken: 'refresh-2', refreshExpiresAt: null };
    state.db.tables.portability_grants = [grantRow()];
    resealedOnce();
    const renewed = await door.keepRenewedToken(ORG, grantRow(), renewal);
    expect(door.grantTokens(renewed as PortabilityGrantRow)).toMatchObject({ accessToken: 'access-2', refreshToken: 'refresh-2' });

    state.db.tables.portability_grants = [grantRow()];
    resealedOnce();
    expect(await door.endGrant(ORG, grantRow(), NOW)).toMatchObject({ grant_ends_at: NOW_ISO });
  });

  it('gives a renewal up after three writes over a row that keeps changing, and says so in the log', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let turns = 0;
    state.db.tables.portability_grants = [grantRow()];
    state.db.beforeWrite = () => {
      turns += 1;
      Object.assign(grants()[0] ?? {}, { refresh_ciphertext: encryptSecret('refresh-1') });
    };
    expect(await door.keepRenewedToken(ORG, grantRow(), { accessToken: 'access-2', accessExpiresAt: '2026-12-01T14:00:00.000Z', refreshToken: null, refreshExpiresAt: null })).toBeNull();
    expect(turns).toBe(3);
    expect(warned).toHaveBeenCalledWith(expect.stringContaining('could not be kept'));
    warned.mockRestore();
  });

  it('is removed for its own organization only, handing back the token it is revoked with', async () => {
    await door.keepGrant(ORG, { channelId: CHANNEL, personId: PERSON, tokens: TOKENS });
    expect(await door.removeGrant(OTHER_ORG, CHANNEL)).toMatchObject({ ok: false, key: 'err.notFound' });
    expect(grants()).toHaveLength(1);
    expect(await door.removeGrant(ORG, CHANNEL)).toEqual({ refreshToken: 'refresh-1' });
    expect(grants()).toEqual([]);
  });
});

describe('a worker’s turn at an export', () => {
  it('writes the first export of a grant, held for the worker that asks for it', async () => {
    const mine = await door.takeTurn(ORG, GRANT, { call: 'start', record: null, nowMs: NOW });
    expect(mine).toMatchObject({ org_id: ORG, grant_id: GRANT, state: 'asked', asked_at: NOW_ISO, held_until: '2026-12-01T12:05:00.000Z' });
    expect(exportsKept()).toHaveLength(1);
  });

  it('is not taken when another worker wrote the running export first', async () => {
    state.db.failures['portability_exports:insert'] = { code: '23505', message: 'duplicate key value' };
    expect(await door.takeTurn(ORG, GRANT, { call: 'start', record: null, nowMs: NOW })).toBeNull();
  });

  it('starts one that Google refused earlier in its own row, and a new one after one that is over', async () => {
    state.db.tables.portability_exports = [exportRow()];
    expect(await door.takeTurn(ORG, GRANT, { call: 'start', record: exportRow(), nowMs: NOW + 1000 })).toMatchObject({ id: EXPORT, asked_at: '2026-12-01T12:00:01.000Z' });
    expect(exportsKept()).toHaveLength(1);

    const over = exportRow({ state: 'cancelled' });
    state.db.tables.portability_exports = [over];
    expect(await door.takeTurn(ORG, GRANT, { call: 'start', record: over, nowMs: NOW })).toMatchObject({ state: 'asked', tries: 0 });
    expect(exportsKept()).toHaveLength(2);
  });

  it('is not taken when the record moved since it was read', async () => {
    state.db.tables.portability_exports = [exportRow({ ...RUNNING })];
    movedMeanwhile('portability_exports', { updated_at: 'version-2' });
    expect(await door.takeTurn(ORG, GRANT, { call: 'ask', record: RUNNING, nowMs: NOW })).toBeNull();
    expect(exportsKept()[0]).toMatchObject({ held_until: null });
  });

  it('says so when the database refuses, and takes nothing', async () => {
    state.db.failures.portability_exports = { code: '42P01', message: 'relation does not exist' };
    expect(await door.takeTurn(ORG, GRANT, { call: 'start', record: null, nowMs: NOW })).toMatchObject({ ok: false });
  });
});

describe('what Google said, kept', () => {
  beforeEach(() => {
    state.db.tables.portability_exports = [exportRow({ ...RUNNING })];
  });

  it('the job of a start, and the hour to wait for when it was too soon', async () => {
    state.db.tables.portability_exports = [exportRow()];
    expect(await door.keepTooSoon(ORG, exportRow(), Date.parse('2026-12-02T07:00:00.000Z'), NOW)).toMatchObject({ state: 'asked', next_start_at: '2026-12-02T07:00:00.000Z' });
    expect(await door.keepStarted(ORG, exportRow(), 'job-1', NOW)).toMatchObject({ state: 'in-progress', job_id: 'job-1', next_start_at: '2026-12-02T12:00:00.000Z' });
  });

  it('the addresses of a complete export sealed, and opened again', async () => {
    const kept = await door.keepAnswer(ORG, RUNNING, { state: 'complete', urls: ADDRESSES }, NOW);
    expect(kept).toMatchObject({ state: 'complete', addresses_end_at: '2026-12-01T18:00:00.000Z' });
    expect(JSON.stringify(exportsKept())).not.toContain('storage.googleapis.com');
    expect(door.exportAddresses(kept as PortabilityExportRow)).toEqual(ADDRESSES);
  });

  it('no address of an export that is not complete', async () => {
    const kept = await door.keepAnswer(ORG, RUNNING, { state: 'failed', urls: ADDRESSES }, NOW);
    expect(kept).toMatchObject({ state: 'failed', addresses_ciphertext: null });
    expect(door.exportAddresses(kept as PortabilityExportRow)).toEqual([]);
  });

  it('nothing from a worker whose turn another has taken since', async () => {
    movedMeanwhile('portability_exports', { updated_at: 'version-2' });
    expect(await door.keepAnswer(ORG, RUNNING, { state: 'failed', urls: [] }, NOW)).toBeNull();
    expect(exportsKept()[0]).toMatchObject({ state: 'in-progress' });
  });

  it('nothing in another organization’s record', async () => {
    expect(await door.keepAnswer(OTHER_ORG, RUNNING, { state: 'failed', urls: [] }, NOW)).toBeNull();
    expect(await door.takeTurn(OTHER_ORG, GRANT, { call: 'ask', record: RUNNING, nowMs: NOW })).toBeNull();
    expect(await door.readExportFor(OTHER_ORG, GRANT, { videoPublicAt: NOW_ISO, nowMs: NOW })).toBeNull();
    expect(exportsKept()[0]).toMatchObject({ state: 'in-progress', held_until: null });
  });

});

describe('the export that answers a video', () => {
  const VIDEO = { videoPublicAt: '2026-11-01T00:00:00.000Z', nowMs: NOW };
  const LATER = '2026-12-03T12:00:00.000Z';
  const finished = (values: Partial<PortabilityExportRow> = {}) =>
    exportRow({ id: 'finished', state: 'complete', job_id: 'job-1', job_at: NOW_ISO, addresses_ciphertext: 'sealed', addresses_end_at: '2026-12-01T18:00:00.000Z', ...values });
  const next = exportRow({ id: 'next', asked_at: LATER, created_at: LATER });

  it('is the grant’s latest while none has finished', async () => {
    state.db.tables.portability_exports = [
      exportRow({ id: 'older', state: 'cancelled' }),
      exportRow({ id: 'newer', created_at: LATER }),
      exportRow({ id: 'elsewhere', grant_id: 'another', created_at: '2026-12-04T12:00:00.000Z' }),
      finished({ id: 'finished-elsewhere', grant_id: 'another' }),
      finished({ id: 'finished-by-others', org_id: OTHER_ORG }),
    ];
    expect(await door.readExportFor(ORG, GRANT, VIDEO)).toMatchObject({ id: 'newer' });
  });

  it('is the finished one for every video it holds, whatever has been asked for since', async () => {
    state.db.tables.portability_exports = [finished(), next];
    expect(await door.readExportFor(ORG, GRANT, VIDEO)).toMatchObject({ id: 'finished' });
  });

  it('is the latest for a video made public after the finished one was asked for, and once Google let its data go', async () => {
    state.db.tables.portability_exports = [finished(), next];
    expect(await door.readExportFor(ORG, GRANT, { ...VIDEO, videoPublicAt: '2026-12-01T12:00:00.001Z' })).toMatchObject({ id: 'next' });
    expect(await door.readExportFor(ORG, GRANT, { ...VIDEO, nowMs: Date.parse('2026-12-15T12:00:00.000Z') })).toMatchObject({ id: 'next' });
  });

  it('says so when the database refuses', async () => {
    state.db.failures.portability_exports = { code: '42P01', message: 'relation does not exist' };
    expect(await door.readExportFor(ORG, GRANT, VIDEO)).toMatchObject({ ok: false });
  });
});
