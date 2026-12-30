import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

/**
 * A server that is wanted and not there, or was to end and has not, at the seam of one minute (ADR-249): an in-memory
 * Supabase plays the journal's watch, `ops_desires_undone` of `0061`, which names a wish once. What is promised: a person
 * is told of every wish it names, with the word Rust Ops waits with where it waits for one; nobody is told when it names
 * none; an answer that cannot be read is told as such; and while no server is managed, the database is not asked.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, troubles: [] as unknown[][] }));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.troubles.push(args) }));

const { tellUndoneWishes } = await import('./undone-wishes');

const [FIRST, SECOND] = ['1', '2'].map((n) => `6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f1${n}`) as [string, string];
/** As PostgREST writes a moment. */
const AT = '2026-12-30T07:01:02.345678+00:00';
const WAITING = { server_id: FIRST, org_id: '11111111-1111-4111-8111-111111111111', desired: 'running', waits_for: 'unknown_outcome', since: AT };
const LATE = { ...WAITING, server_id: SECOND, desired: 'ended', waits_for: null };

const answer = (data: unknown): void => void (state.db.functions.ops_desires_undone = () => ({ data, error: null }));

beforeEach(() => {
  state.db = fakeDatabase();
  answer([]);
  state.troubles = [];
  vi.stubEnv('OPS_AGENT_DOOR', '1');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('tells a person of every wish the minute names, in one line, with what each waits for', async () => {
  answer([WAITING, LATE]);
  expect(await tellUndoneWishes()).toEqual({ undone: 2 });
  expect(state.troubles).toEqual([
    [
      'ops.order',
      expect.stringContaining(`${FIRST} to be running since ${AT} (unknown_outcome), ${SECOND} to be ended since ${AT} (late)`),
      'error',
      { why: 'undone' },
      { everyTime: true },
    ],
  ]);
});

it('asks once a minute, of wishes an hour old, and tells nobody of none', async () => {
  expect(await tellUndoneWishes()).toEqual({ undone: 0 });
  expect(state.troubles).toEqual([]);
  expect(state.db.calls).toEqual([{ client: 'admin', fn: 'ops_desires_undone', args: { p_hours: 1 } }]);
});

it.each([
  ['nothing', null],
  ['no list', 'none'],
  ['more than the database names', Array.from({ length: 101 }, () => WAITING)],
  ['a server that is none', [{ ...WAITING, server_id: 'a line\nof its own' }]],
  ['a state that is none', [{ ...WAITING, desired: 'wiped' }]],
  ['a word that is a line', [{ ...WAITING, waits_for: 'a line\nof its own' }]],
  ['a moment that is none', [{ ...WAITING, since: 'long ago' }]],
])('says that it could not read %s', async (_, data) => {
  answer(data);
  expect(await tellUndoneWishes()).toMatchObject({ ok: false });
  expect(state.troubles).toEqual([['ops.order', expect.any(String), 'error', { why: 'unread' }]]);
});

it('fails the minute when the database says no, which its own door has told', async () => {
  state.db.functions.ops_desires_undone = () => ({ data: null, error: { code: '42883', message: 'no such function' } });
  expect(await tellUndoneWishes()).toMatchObject({ ok: false });
  expect(state.troubles).toEqual([]);
});

it('asks nothing while no server is managed', async () => {
  vi.stubEnv('OPS_AGENT_DOOR', '0');
  expect(await tellUndoneWishes()).toEqual({ undone: 0 });
  expect(state.db.calls).toEqual([]);
});
