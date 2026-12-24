import { beforeEach, describe, expect, it, vi } from 'vitest';

import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import type { MemberRole } from '@/lib/org/types';
import { fakeRooms } from '@/test/fake-rooms';
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

/**
 * The search's action at its boundary: what a page sends is checked, the role is checked before anything is searched,
 * one organisation's requests are counted, and the answer is the search's own (`find-video.test.ts` holds that).
 */

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '33333333-3333-4333-8333-333333333333';

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  role: 'owner' as MemberRole,
  find: vi.fn(),
  env: null as Readonly<Record<string, unknown>> | null,
}));

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => {
    if (!state.env) throw new Error('not running on a Worker');
    return { env: state.env };
  },
}));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }));
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }));
vi.mock('@/lib/automation/find-video', () => ({ findVideo: state.find }));

const { findOwnVideo } = await import('./find-actions');

const FILE = { name: 'episode.mp4', sizeBytes: 734_003_200, durationMs: 1_200_000 };
const MATCH = { videoId: 'v0000000000', accountId: ACCOUNT, title: 'Episode', picture: '/api/channel-videos/row/picture' };
const CURSOR = { channel: 1, after: '2026-12-01T10:00:00.000Z|v0000000000', studio: [MATCH], length: true };
const FOUND = { state: 'found', video: MATCH } as const;

beforeEach(() => {
  state.db = fakeDatabase();
  state.role = 'owner';
  state.env = null;
  state.find.mockReset().mockResolvedValue(FOUND);
  _clearRateLimits();
});

describe('findOwnVideo', () => {
  it.each([null, CURSOR])('searches the person’s own organisation from the cursor %j', async (cursor) => {
    expect(await findOwnVideo(FILE, cursor)).toEqual({ ok: true, value: FOUND });
    expect(state.find).toHaveBeenCalledExactlyOnceWith(ORG, FILE, cursor, expect.any(Number));
  });

  it('takes a file whose length the browser could not read', async () => {
    expect(await findOwnVideo({ ...FILE, durationMs: null }, null)).toMatchObject({ ok: true });
  });

  it('refuses a viewer before anything is searched', async () => {
    state.role = 'viewer';
    expect(await findOwnVideo(FILE, null)).toEqual({ ok: false, key: 'err.forbidden' });
    expect(state.find).not.toHaveBeenCalled();
  });

  it('refuses a person who is signed out', async () => {
    state.db.user = null;
    expect(await findOwnVideo(FILE, null)).toEqual({ ok: false, key: 'err.signIn' });
    expect(state.find).not.toHaveBeenCalled();
  });

  it.each([
    ['no name', { ...FILE, name: '' }, null],
    ['a name too long', { ...FILE, name: 'a'.repeat(1025) }, null],
    ['an empty file', { ...FILE, sizeBytes: 0 }, null],
    ['a part of a byte', { ...FILE, sizeBytes: 1.5 }, null],
    ['a negative length', { ...FILE, durationMs: -1 }, null],
    ['no file', null, null],
    ['no cursor at all', FILE, undefined],
    ['a channel out of range', FILE, { ...CURSOR, channel: 51 }],
    ['a cursor key too long', FILE, { ...CURSOR, after: 'a'.repeat(81) }],
    ['three carried matches', FILE, { ...CURSOR, studio: [MATCH, MATCH, MATCH] }],
    ['a picture from elsewhere', FILE, { ...CURSOR, studio: [{ ...MATCH, picture: 'https://elsewhere.test/p.jpg' }] }],
    ['a length that is not a yes or no', FILE, { ...CURSOR, length: 'yes' }],
  ])('refuses %s', async (_name, file, cursor) => {
    expect(await findOwnVideo(file, cursor)).toEqual({ ok: false, key: 'err.invalid' });
    expect(state.find).not.toHaveBeenCalled();
  });

  it('counts an organisation’s requests: 120 in five minutes', async () => {
    for (let request = 0; request < 120; request += 1) await findOwnVideo(FILE, null);
    expect(await findOwnVideo(FILE, null)).toEqual({ ok: false, key: 'eng.err.tooMany' });
    expect(state.find).toHaveBeenCalledTimes(120);
  });

  it('counts them once for the organisation, whichever isolate each request reaches', async () => {
    state.env = { LIVE_ROOM: fakeRooms().binding };
    for (let request = 0; request < 120; request += 1) {
      _clearRateLimits();
      await findOwnVideo(FILE, null);
    }
    _clearRateLimits();
    expect(await findOwnVideo(FILE, null)).toEqual({ ok: false, key: 'eng.err.tooMany' });
  });

  it('answers the search’s own refusal as it is', async () => {
    state.find.mockResolvedValue({ ok: false, key: 'pub.err.limit' });
    expect(await findOwnVideo(FILE, null)).toEqual({ ok: false, key: 'pub.err.limit' });
  });
});
