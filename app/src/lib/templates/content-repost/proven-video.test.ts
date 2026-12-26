import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * The one rule a brought file is held to: the start asks it, and so does the field's own check of a file against a
 * video already chosen. The fake Supabase plays the kept lists and the accounts, and YouTube's answer is handed in.
 */

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const ACCOUNT = 'a0000000-0000-4000-8000-00000000f001';
const SECOND_ACCOUNT = 'a0000000-0000-4000-8000-00000000f002';
const FOREIGN_ACCOUNT = 'a0000000-0000-4000-8000-00000000f003';
const SOURCE = 'b0000000-0000-4000-8000-000000000001';
const FOREIGN_SOURCE = 'b0000000-0000-4000-8000-00000000f001';
const CHANNEL = `UC${'a'.repeat(22)}`;
const VIDEO = 'dQw4w9WgXcQ';
const TITLE = 'Episode 12: the shop';

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, read: vi.fn(), told: vi.fn() }));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/youtube/owned-video', () => ({ readOwnedVideo: state.read }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: state.told }));
vi.mock('@/lib/crypto/encryption', () => ({ encryptSecret: (plain: string) => plain, decryptSecret: (sealed: string) => sealed }));

const { provenVideo } = await import('./proven-video');

const ORIGINAL = { name: 'final cut.mp4', sizeBytes: 734_003_200, durationMs: 1_812_345 };
const STUDIO = { name: 'Episode 12 the shop.mp4', sizeBytes: 90_000_000, durationMs: 1_812_500 };

const owned = (over: Row = {}): Row => ({
  videoId: VIDEO,
  channelId: CHANNEL,
  channelTitle: 'My channel',
  title: TITLE,
  live: 'none',
  privacy: 'public',
  publishedAt: '2026-12-01T10:00:00.000Z',
  file: { name: 'final cut.mp4', sizeBytes: 734_003_200, durationMs: 1_812_345 },
  contentDurationMs: 1_812_000,
  ...over,
});
const account = (over: Row = {}): Row => ({
  id: ACCOUNT,
  org_id: ORG,
  platform: 'youtube',
  external_id: CHANNEL,
  name: 'My channel',
  handle: null,
  parent_id: null,
  status: 'connected',
  connected_at: '2026-11-14T16:50:00.000Z',
  token_ciphertext: 'the-owner-token',
  token_expires_at: '2099-01-01T00:00:00.000Z',
  refresh_ciphertext: null,
  refresh_expires_at: null,
  ...over,
});
/** A second video of the same title and length, kept on a channel's list. */
const twin = (over: Row = {}): Row => ({
  id: 'c0000000-0000-4000-8000-000000000001',
  org_id: ORG,
  source_id: SOURCE,
  video_id: 'twinVideo01',
  title: 'Episode 12 - The Shop',
  seconds: 1812,
  eligibility: 'eligible',
  ...over,
});
const named = (file: Row, accountId = ACCOUNT) => ({ videoId: VIDEO, accountId, file: file as never });
const expectEveryQueryScoped = (): void => {
  expect(state.db.queries.length).toBeGreaterThan(0);
  for (const query of state.db.queries) expect(query.filters, query.table).toContainEqual(['org_id', 'eq', ORG]);
};

beforeEach(() => {
  vi.clearAllMocks();
  state.read.mockResolvedValue({ ok: true, value: owned() });
  state.db = fakeDatabase();
  state.db.tables.publishing_accounts = [
    account(),
    account({ id: SECOND_ACCOUNT, external_id: `UC${'c'.repeat(22)}` }),
    account({ id: FOREIGN_ACCOUNT, org_id: OTHER_ORG }),
  ];
  state.db.tables.source_channels = [
    { id: SOURCE, org_id: ORG, account_id: SECOND_ACCOUNT },
    { id: FOREIGN_SOURCE, org_id: OTHER_ORG, account_id: FOREIGN_ACCOUNT },
  ];
  state.db.tables.channel_videos = [];
});

describe('the video a brought file is', () => {
  it('is the named one by its very size, with the owner record and the names YouTube gave', async () => {
    expect(await provenVideo(ORG, named(ORIGINAL))).toEqual({
      record: expect.objectContaining({ videoId: VIDEO, channelId: CHANNEL, fileSizeBytes: 734_003_200, durationMs: 1_812_345 }),
      facts: { title: TITLE, channel: 'My channel' },
    });
    expect(state.read.mock.calls).toEqual([['the-owner-token', VIDEO]]);
    expectEveryQueryScoped();
  });

  it('is the named one as Studio’s download of it: as long, and named after the title', async () => {
    expect(await provenVideo(ORG, named(STUDIO))).toMatchObject({ facts: { title: TITLE } });
    expectEveryQueryScoped();
  });

  it.each([
    ['nothing of it', { name: 'holiday.mp4', sizeBytes: 5, durationMs: 60_000 }],
    ['the length alone', { ...STUDIO, name: 'holiday.mp4' }],
    ['the title, and a length the browser could not read', { ...STUDIO, durationMs: null }],
  ])('is none when it shares %s', async (_name, file) => {
    expect(await provenVideo(ORG, named(file))).toEqual({ ok: false, key: 'clips.err.fileMismatch' });
  });

  it('is not known when a second video of the organisation is as long under the same title', async () => {
    state.db.tables.channel_videos = [twin()];
    expect(await provenVideo(ORG, named(STUDIO))).toEqual({ ok: false, key: 'lts.refuse.many' });
    expectEveryQueryScoped();
  });

  it('is told apart from another organisation’s video, one gone from YouTube, and any second one by its size', async () => {
    for (const other of [twin({ org_id: OTHER_ORG, source_id: FOREIGN_SOURCE }), twin({ eligibility: 'gone' })]) {
      state.db.tables.channel_videos = [other];
      expect(await provenVideo(ORG, named(STUDIO))).toMatchObject({ facts: { title: TITLE } });
    }
    state.db.tables.channel_videos = [twin()];
    expect(await provenVideo(ORG, named({ ...ORIGINAL, name: STUDIO.name }))).toMatchObject({ facts: { title: TITLE } });
  });

  it.each(['source_channels', 'channel_videos'])('is not known when %s cannot be read: a second one could be there', async (table) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    state.db.failures[`${table}:select`] = { code: '57014', message: 'canceling statement due to statement timeout' };
    expect(await provenVideo(ORG, named(STUDIO))).toEqual({ ok: false, key: 'err.unexpected' });
  });

  it('is asked of YouTube only through an account of the organisation, and is refused on another’s channel', async () => {
    expect(await provenVideo(ORG, named(ORIGINAL, FOREIGN_ACCOUNT))).toEqual({ ok: false, key: 'err.notFound' });
    expect(state.read).not.toHaveBeenCalled();
    state.read.mockResolvedValue({ ok: true, value: owned({ channelId: `UC${'z'.repeat(22)}` }) });
    expect(await provenVideo(ORG, named(ORIGINAL))).toEqual({ ok: false, key: 'clips.err.notOnChannel' });
  });
});
