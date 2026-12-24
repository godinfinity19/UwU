import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { standInGoogle } from '@/lib/google-portability/stand-in';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';
import { serverLog } from '@/test/server-log';
import type { PortabilityGrantRow } from '@/types/db';

/**
 * A person's export walked to the hour its archive can be read, a call at a time, with Google's stand-in and the kept
 * record: nothing here calls Google. What `nextStep` decides from a record alone is `next-step.test.ts`'s.
 */

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const GRANT = '44444444-4444-4444-8444-444444444444';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = Date.parse('2026-12-24T12:00:00.000Z');
const ADDRESS = 'https://storage.googleapis.com/export/1.zip?X-Goog-Signature=one';
const PUBLIC_AT = '2026-12-01T09:00:00.000Z';

const state: { db: FakeDatabase; google: ReturnType<typeof standInGoogle>; told: unknown[][] } = { db: fakeDatabase(), google: standInGoogle(), told: [] };
vi.mock('@/lib/observability/server', async (importOriginal: () => Promise<never>) => (await import('@/test/server-log')).reporterHeard(importOriginal, (told) => state.told.push(told)));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/s, '$1'),
}));

const { READING_MS, walkExport } = await import('./walk');

const iso = (ms: number): string => new Date(ms).toISOString();
const grant = (): PortabilityGrantRow => state.db.tables.portability_grants?.[0] as unknown as PortabilityGrantRow;
const kept = (): Row => state.db.tables.portability_exports?.at(-1) ?? {};
const asked = (): string[] => state.google.calls.map(({ url }) => new URL(url).pathname);
const at = (ms: number) => {
  vi.setSystemTime(ms);
  return walkExport(ORG, grant(), { videoPublicAt: PUBLIC_AT, nowMs: ms });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.stubEnv('YOUTUBE_OAUTH_CLIENT_ID', 'client');
  vi.stubEnv('YOUTUBE_OAUTH_CLIENT_SECRET', 'made-up');
  state.google = standInGoogle();
  state.told = [];
  vi.stubGlobal('fetch', state.google.fetch);
  state.db = fakeDatabase();
  let made = 0;
  // the database's own defaults
  state.db.beforeWrite = (query) => {
    if (query.op === 'insert') Object.assign(query.values as Row, { id: `export-${(made += 1)}`, job_id: null, job_at: null, checked_at: null, created_at: iso(Date.now()), updated_at: 'v' });
  };
  state.db.tables.portability_exports = [];
  state.db.tables.portability_grants = [
    {
      id: GRANT,
      org_id: ORG,
      token_ciphertext: 'sealed(access-0)',
      token_expires_at: iso(START + 30 * 24 * HOUR),
      refresh_ciphertext: 'sealed(refresh-0)',
      grant_ends_at: iso(START + 30 * 24 * HOUR),
    },
  ];
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** The export asked for, and finished at Google an hour later. */
async function finished(urls: readonly string[] = [ADDRESS]): Promise<void> {
  await at(START);
  state.google.settle('job-1', 'COMPLETE', urls);
}

it('hands over addresses that outlast the media service’s own time for a file', () => {
  const read = (file: string): string => readFileSync(fileURLToPath(new URL(`../../../../addons/media/uwu_media/${file}`, import.meta.url)), 'utf8');
  const total = Number(/^FILE_TOTAL_SECONDS = ([\d.]+)$/m.exec(read('intake.py'))?.[1]);
  const less = Number(/^FETCH_SECONDS = FILE_TOTAL_SECONDS - ([\d.]+)$/m.exec(read('handover.py'))?.[1]);
  expect(READING_MS / 1000).toBeGreaterThan(total - less);
});

describe('an export walked until its archive can be read', () => {
  it('is asked for once, looked at later, and read once Google has finished it', async () => {
    expect(await at(START)).toEqual({ kind: 'wait', until: iso(START + 5 * MINUTE) });
    expect(await at(START + MINUTE)).toMatchObject({ kind: 'wait' });
    expect(asked()).toEqual(['/v1/portabilityArchive:initiate']);
    state.google.settle('job-1', 'COMPLETE', [ADDRESS]);
    expect(await at(START + HOUR)).toMatchObject({ kind: 'ready', record: { state: 'complete', addresses_ciphertext: `sealed(${JSON.stringify([ADDRESS])})` } });
    expect(asked()).toHaveLength(2);
    // a second video inside the day takes the same export, and Google is not asked at all
    expect(await at(START + 2 * HOUR)).toMatchObject({ kind: 'ready' });
    expect(asked()).toHaveLength(2);
  });

  it('is started once when two ask at the same moment', async () => {
    state.db.unique = { portability_exports: ['grant_id'] };
    const both = await Promise.all([at(START), at(START)]);
    expect(both.map((walked) => 'kind' in walked && walked.kind)).toEqual(['wait', 'wait']);
    expect(asked()).toEqual(['/v1/portabilityArchive:initiate']);
    expect(state.db.tables.portability_exports).toHaveLength(1);
  });

  it('takes fresh addresses when the ones it has would end under the video’s own reading', async () => {
    await finished();
    await at(START + HOUR);
    const fresh = 'https://storage.googleapis.com/export/1.zip?X-Goog-Signature=fresh';
    state.google.settle('job-1', 'COMPLETE', [fresh]);
    const end = START + HOUR + 6 * HOUR;
    expect(await at(end - READING_MS)).toMatchObject({ record: { addresses_ciphertext: `sealed(${JSON.stringify([ADDRESS])})` } });
    expect(await at(end - READING_MS + 1)).toMatchObject({ kind: 'ready', record: { addresses_ciphertext: `sealed(${JSON.stringify([fresh])})` } });
  });

  it('is still read in the last hours Google keeps it, when no fresh address can last longer', async () => {
    Object.assign(grant(), { grant_ends_at: null });
    await finished();
    const lastHour = START + 14 * 24 * HOUR - HOUR;
    expect(await at(lastHour)).toMatchObject({ kind: 'ready', record: { addresses_end_at: iso(lastHour + HOUR) } });
  });

  it('renews a sign-in that is about to end before it asks anything, and keeps the new one', async () => {
    Object.assign(grant(), { token_expires_at: iso(START + MINUTE) });
    await at(START);
    expect(asked()).toEqual(['/token', '/v1/portabilityArchive:initiate']);
    expect(grant()).toMatchObject({ token_ciphertext: 'sealed(access-1)', refresh_ciphertext: 'sealed(refresh-0)' });
    expect(new Headers(state.google.calls[1]?.init.headers).get('authorization')).toBe('Bearer access-1');
  });

  it('waits for the hour Google names when one was made less than a day ago', async () => {
    vi.setSystemTime(START);
    await state.google.fetch('https://dataportability.googleapis.com/v1/portabilityArchive:initiate', { method: 'POST' });
    expect(await at(START + HOUR)).toEqual({ kind: 'wait', until: iso(START + 24 * HOUR) });
    expect(kept()).toMatchObject({ state: 'asked', job_id: null, held_until: null });
  });

  it('follows the job Google made of a start whose answer was lost', async () => {
    const google = state.google.fetch;
    // the job is made, and the answer never comes back
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      await google(url, init);
      throw new TypeError('fetch failed');
    });
    expect(await at(START)).toEqual({ kind: 'again' });
    expect(kept()).toMatchObject({ state: 'asked', job_id: null });
    vi.stubGlobal('fetch', google);
    expect(await at(START + 10 * MINUTE)).toMatchObject({ kind: 'wait' });
    expect(kept()).toMatchObject({ state: 'in-progress', job_id: 'job-1' });
  });

  it('follows no job Google names when every ask before was answered', async () => {
    const tooSoon = (jobs: string) => state.google.answerNext(429, { error: { message: 'Exhausted.', details: [{ reason: 'RESOURCE_EXHAUSTED_TIME_BASED', domain: 'dataportability.googleapis.com', metadata: { previous_job_ids: jobs, timestamp_after_24hrs: iso(START + HOUR) } }] } });
    tooSoon('job-0');
    await at(START);
    tooSoon('job-0');
    // a job from before this video's ask may not hold it: the next start is waited for instead
    expect(await at(START + HOUR)).toMatchObject({ kind: 'wait' });
    expect(kept()).toMatchObject({ state: 'asked', job_id: null });
  });

  it('uses no token it renewed once a newer consent has taken the old one’s place', async () => {
    Object.assign(grant(), { token_expires_at: iso(START) });
    const insert = state.db.beforeWrite;
    state.db.beforeWrite = (query) => {
      if (query.table === 'portability_grants') Object.assign(grant(), { refresh_ciphertext: 'sealed(refresh-newer)' });
      else insert?.(query);
    };
    expect(await at(START)).toEqual({ kind: 'again' });
    expect(asked()).toEqual(['/token']);
  });

  it('has a failed export tried again three times, and then says so', async () => {
    await at(START);
    let now = START;
    for (const job of ['job-1', 'job-2', 'job-3']) {
      state.google.settle(job, 'FAILED');
      now += HOUR;
      expect(await at(now)).toMatchObject({ kind: 'wait' });
    }
    state.google.settle('job-4', 'FAILED');
    expect(await at(now + HOUR)).toEqual({ kind: 'give-up', word: 'export-failed' });
    expect(asked().filter((path) => path.endsWith(':retry'))).toHaveLength(3);
  });

  it('ends an export whose job Google no longer knows in a word, never in asking for ever', async () => {
    await at(START);
    Object.assign(kept(), { job_id: 'job-9' });
    expect(await at(START + HOUR)).toEqual({ kind: 'give-up', word: 'export-failed' });
    expect(asked().length).toBeLessThan(10);
  });

  it('says a start Google refuses for good has failed, and asks no second time', async () => {
    state.google.answerNext(400, { error: { code: 400, message: 'Bad request.', status: 'INVALID_ARGUMENT' } });
    expect(await at(START)).toEqual({ kind: 'give-up', word: 'export-failed' });
    expect(await at(START + HOUR)).toEqual({ kind: 'give-up', word: 'export-failed' });
    expect(asked()).toHaveLength(1);
  });

  it.each([
    ['the person took it back', () => state.google.answerNext(401, { error: { code: 401, message: 'Invalid credentials.', status: 'UNAUTHENTICATED' } })],
    ['the sign-in can no longer be renewed', () => (Object.assign(grant(), { token_expires_at: iso(START) }), state.google.answerNext(400, { error: 'invalid_grant' }))],
    [
      'it was good for one export alone',
      () =>
        state.google.answerNext(429, {
          error: { message: 'Exhausted.', details: [{ reason: 'RESOURCE_EXHAUSTED_ONE_TIME', domain: 'dataportability.googleapis.com', metadata: { previous_job_ids: 'job-0' } }] },
        }),
    ],
  ])('ends a grant when %s, and asks Google nothing under it again', async (_why, arrange) => {
    arrange();
    expect(await at(START)).toEqual({ kind: 'give-up', word: 'grant-ended' });
    expect(grant().grant_ends_at).toBe(iso(START));
    const before = asked().length;
    expect(await at(START + HOUR)).toEqual({ kind: 'give-up', word: 'grant-ended' });
    expect(asked()).toHaveLength(before);
  });

  it('tells an account Google does not offer this to, and leaves its grant', async () => {
    state.google.answerNext(403, { error: { code: 403, message: 'Not available for this account.', status: 'PERMISSION_DENIED' } });
    expect(await at(START)).toEqual({ kind: 'give-up', word: 'account' });
    expect(grant().grant_ends_at).toBe(iso(START + 30 * 24 * HOUR));
  });

  it.each([
    ['Google is down', () => state.google.answerNext(503, {})],
    ['too much was asked of it', () => state.google.answerNext(429, { error: { code: 429, message: 'Slow down.', status: 'RESOURCE_EXHAUSTED' } })],
    ['its answer cannot be read', () => state.google.answerNext(200, { nothing: true })],
  ])('may be asked again when %s, and nothing is given up', async (_why, arrange) => {
    arrange();
    expect(await at(START)).toEqual({ kind: 'again' });
    expect(kept()).toMatchObject({ state: 'asked' });
  });

  it('writes no token and no address in the log, whatever is refused', async () => {
    const said = serverLog();
    await finished();
    await at(START + HOUR);
    state.google.answerNext(403, { error: { code: 403, message: 'No.', status: 'PERMISSION_DENIED' } });
    await at(START + 7 * HOUR);
    expect(state.told).toEqual([['google-way.export', expect.any(String), 'warning', { kind: 'permission' }]]);
    expect(said()).not.toBe('');
    expect(said()).not.toMatch(/Signature|access-|refresh-/);
  });
});
