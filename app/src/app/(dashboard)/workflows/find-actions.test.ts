import { beforeEach, describe, expect, it, vi } from 'vitest';

import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import type { MemberRole } from '@/lib/org/types';
import { fakeRooms } from '@/test/fake-rooms';
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

/**
 * The field's three asks at their boundary: what a page sends is checked, the role is checked before anything is asked
 * of YouTube, one organisation's requests are counted together, and the answer is the asked module's own
 * (`find-video.test.ts`, `linked-video.test.ts`, `proven-video.test.ts`).
 */

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '33333333-3333-4333-8333-333333333333';

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  role: 'owner' as MemberRole,
  find: vi.fn(),
  linked: vi.fn(),
  proven: vi.fn(),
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
vi.mock('@/lib/automation/linked-video', () => ({ readLinkedVideo: state.linked }));
vi.mock('@/lib/templates/content-repost/proven-video', () => ({ provenVideo: state.proven }));

const { checkOwnFile, findOwnVideo, readVideoLink } = await import('./find-actions');

const FILE = { name: 'episode.mp4', sizeBytes: 734_003_200, durationMs: 1_200_000 };
const MATCH = { videoId: 'v0000000000', accountId: ACCOUNT, title: 'Episode', picture: '/api/channel-videos/row/picture' };
const CURSOR = { channel: 1, after: '2026-12-01T10:00:00.000Z|v0000000000', studio: [MATCH], length: true };
const FOUND = { state: 'found', video: MATCH } as const;
const YOURS = { state: 'yours', video: { ...MATCH, seconds: 1200 } } as const;
const LINK = `https://youtu.be/${MATCH.videoId}?si=shared`;

beforeEach(() => {
  state.db = fakeDatabase();
  state.role = 'owner';
  state.env = null;
  state.find.mockReset().mockResolvedValue(FOUND);
  state.linked.mockReset().mockResolvedValue(YOURS);
  state.proven.mockReset().mockResolvedValue({ record: { any: 'record' }, facts: { title: 'Episode, renamed', channel: 'Corner Shop' } });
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

describe('readVideoLink', () => {
  it('asks whose the video is in the person’s own organisation, by the id alone', async () => {
    expect(await readVideoLink(LINK)).toEqual({ ok: true, value: YOURS });
    expect(state.linked).toHaveBeenCalledExactlyOnceWith(ORG, MATCH.videoId, false);
  });

  it.each([
    [true, true],
    ['true', false],
    [1, false],
  ])('takes %j for whether the page offers the file from Google as %j', async (sent, taken) => {
    await readVideoLink(LINK, sent);
    expect(state.linked).toHaveBeenCalledExactlyOnceWith(ORG, MATCH.videoId, taken);
  });

  it.each(['viewer', 'signed out'] as const)('refuses a person who is a %s before anything is asked', async (who) => {
    if (who === 'viewer') state.role = 'viewer';
    else state.db.user = null;
    expect(await readVideoLink(LINK)).toEqual({ ok: false, key: who === 'viewer' ? 'err.forbidden' : 'err.signIn' });
    expect(state.linked).not.toHaveBeenCalled();
  });

  it.each(['https://vimeo.com/76979871', 'https://www.youtube.com/@cornershop', 'my first episode', ''])('says that %j is no link to a video, and asks nothing', async (text) => {
    expect(await readVideoLink(text)).toEqual({ ok: false, key: 'lts.link.notALink' });
    expect(state.linked).not.toHaveBeenCalled();
  });

  it.each([null, 5, { link: LINK }])('refuses %j, which is no text', async (sent) => {
    expect(await readVideoLink(sent)).toEqual({ ok: false, key: 'err.invalid' });
  });

  it('answers what stopped the ask as it is', async () => {
    state.linked.mockResolvedValue({ ok: false, key: 'clips.err.connectChannel' });
    expect(await readVideoLink(LINK)).toEqual({ ok: false, key: 'clips.err.connectChannel' });
  });
});

describe('checkOwnFile', () => {
  const NAMED = { videoId: MATCH.videoId, accountId: ACCOUNT };

  it('holds the file to that one video in the person’s own organisation, and searches nothing', async () => {
    expect(await checkOwnFile(NAMED, FILE)).toEqual({ ok: true, value: { title: 'Episode, renamed' } });
    expect(state.proven).toHaveBeenCalledExactlyOnceWith(ORG, { ...NAMED, file: FILE });
    expect(state.find).not.toHaveBeenCalled();
  });

  it('refuses a viewer before anything is asked', async () => {
    state.role = 'viewer';
    expect(await checkOwnFile(NAMED, FILE)).toEqual({ ok: false, key: 'err.forbidden' });
    expect(state.proven).not.toHaveBeenCalled();
  });

  it.each([
    ['a video that is not an id', { ...NAMED, videoId: 'https://x' }, FILE],
    ['an account that is not one', { ...NAMED, accountId: 'mine' }, FILE],
    ['an empty file', NAMED, { ...FILE, sizeBytes: 0 }],
    ['no video', null, FILE],
  ])('refuses %s', async (_name, video, file) => {
    expect(await checkOwnFile(video, file)).toEqual({ ok: false, key: 'err.invalid' });
    expect(state.proven).not.toHaveBeenCalled();
  });

  it('answers why the file is not the video', async () => {
    state.proven.mockResolvedValue({ ok: false, key: 'clips.err.fileMismatch' });
    expect(await checkOwnFile(NAMED, FILE)).toEqual({ ok: false, key: 'clips.err.fileMismatch' });
  });
});

describe('the field’s asks together', () => {
  it('spend one allowance: 120 in five minutes, whichever they are', async () => {
    for (let request = 0; request < 40; request += 1) {
      await findOwnVideo(FILE, null);
      await readVideoLink(LINK);
      await checkOwnFile({ videoId: MATCH.videoId, accountId: ACCOUNT }, FILE);
    }
    const tooMany = { ok: false, key: 'eng.err.tooMany' };
    expect(await readVideoLink(LINK)).toEqual(tooMany);
    expect(await checkOwnFile({ videoId: MATCH.videoId, accountId: ACCOUNT }, FILE)).toEqual(tooMany);
    expect(await findOwnVideo(FILE, null)).toEqual(tooMany);
  });
});
