import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { IDEMPOTENT } from '@/lib/supabase/fetch';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

import type { ReachableAccount } from './accounts';
import type { TikTokOptions, VimeoOptions, YouTubeOptions } from './options/types';
import type { InFlight } from './publications';
import type { Publish } from './publisher';

/**
 * YouTube, TikTok (ADR-118), Snapchat (ADR-119), X (ADR-120), Pinterest (ADR-121) and Vimeo (ADR-136) through the publisher's own
 * interface: an in-memory Supabase records every row, and the engine's doors and the platforms' calls are stubbed
 * (each platform's own tests under `lib/<platform>/` test those against fake platforms). What each promise here
 * keeps: a clip goes up with what was chosen, on the account's own token, with no Meta app on the Worker; TikTok's
 * post is checked against the creator's settings as they are when it is posted; a post for later waits with the
 * control plane, a YouTube video too, so calling one off never deletes anything on YouTube (BUG-38); what a platform
 * holds is asked about at its own pace and written up with its link; an X post is made once and never twice; and a
 * Pin goes with its cover on its account's board, now or held for later with that cover kept until its time, and
 * never alone on an automation's timeline (ADR-156). Covers wait in the in-memory storage the fake Supabase keeps.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const CONN = '22222222-2222-4222-8222-222222222222';
const RUN = '77777777-7777-4777-8777-777777777777';
const USER = '33333333-3333-4333-8333-333333333333';
const CHANNEL = 'a0000000-0000-4000-8000-000000000011';
const CREATOR = 'a0000000-0000-4000-8000-000000000012';
const PUBLICATION = 'b0000000-0000-4000-8000-000000000001';

/** Test values kept in constants whose names say what they stand for (ISSUES ME-118). */
const CHANNEL_ACCESS = 'channel-access';
const CREATOR_ACCESS = 'creator-access';
const RUN_KEY = 'run-key-for-tests';
const SEALED_WEBHOOK = 'sealed(webhook words)';

const NOW = Date.parse('2026-11-20T18:30:00.000Z');
const minutesFromNow = (minutes: number): string => new Date(NOW + minutes * 60_000).toISOString();
const IN_AN_HOUR = minutesFromNow(60);

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  /** what the error tracker was told, each as where, line, level and tags */
  told: [] as unknown[][],
  engine: { askAboutRun: vi.fn(), askForClip: vi.fn() },
  youtube: { uploadYouTubeVideo: vi.fn(), youtubeProgress: vi.fn(), setYouTubeThumbnail: vi.fn() },
  tiktok: { readTikTokCreator: vi.fn(), postTikTokClip: vi.fn(), sendTikTokDraft: vi.fn(), tiktokProgress: vi.fn() },
  snapchat: { uploadSnapMedia: vi.fn(), postSpotlight: vi.fn(), postStory: vi.fn(), spotlightState: vi.fn() },
  x: { uploadXMedia: vi.fn(), xMediaState: vi.fn(), createXPost: vi.fn() },
  pinterest: { uploadPinterestVideo: vi.fn(), awaitPinterestMedia: vi.fn(), createPin: vi.fn(), readPinterestBoard: vi.fn() },
  vimeo: { readVimeoRoom: vi.fn(), createVimeoVideo: vi.fn(), sendVimeoBytes: vi.fn(), vimeoProgress: vi.fn(), setVimeoThumbnail: vi.fn() },
}));

vi.mock('@/lib/observability/server', async (importOriginal) =>
  (await import('@/test/server-log')).reporterHeard(importOriginal, (told) => state.told.push(told)),
);
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/net/safe-url', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/safe-url')>()),
  assertPublicHttpUrl: async () => ({ ok: true }),
}));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1'),
}));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  ...state.engine,
}));
vi.mock('@/lib/youtube/videos', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/youtube/videos')>()),
  ...state.youtube,
}));
vi.mock('@/lib/tiktok/posting', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/tiktok/posting')>()),
  ...state.tiktok,
}));
vi.mock('@/lib/snapchat/posting', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/snapchat/posting')>()),
  ...state.snapchat,
}));
vi.mock('@/lib/x/posting', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/x/posting')>()),
  ...state.x,
}));
vi.mock('@/lib/pinterest/posting', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/pinterest/posting')>()),
  ...state.pinterest,
}));
vi.mock('@/lib/vimeo/videos', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/vimeo/videos')>()),
  ...state.vimeo,
}));

const { advancePublication, cancelPublication, publishFrom, startScheduled } = await import('./publisher');
const { viewsOf: vimeoViewsOf } = await import('./channels/vimeo');
const { takeXPost } = await import('./x-allowance');
const { _clearRateLimits } = await import('@/lib/guardrails/rate-limit');

const youtubeAccount: ReachableAccount = {
  id: CHANNEL,
  platform: 'youtube',
  externalId: 'UCabcdefghijklmnopqrstuv',
  name: 'Corner Shop',
  handle: '@cornershop',
  token: CHANNEL_ACCESS,
  parentId: null,
};
const tiktokAccount: ReachableAccount = {
  id: CREATOR,
  platform: 'tiktok',
  externalId: 'open-id-1',
  name: 'Corner Shop',
  handle: 'cornershop',
  token: CREATOR_ACCESS,
  parentId: null,
};
const SNAP_PROFILE = 'a0000000-0000-4000-8000-000000000013';
const PROFILE_ACCESS = 'profile-access';
const snapchatAccount: ReachableAccount = {
  id: SNAP_PROFILE,
  platform: 'snapchat',
  externalId: 'b2f4c1d8-1e0a-4f6b-9c3d-7a5e2f1b0c9d',
  name: 'Corner Shop',
  handle: 'cornershop',
  token: PROFILE_ACCESS,
  parentId: null,
};
const X_ACCOUNT = 'a0000000-0000-4000-8000-000000000014';
const X_ACCESS = 'x-account-access';
const X_MEDIA = '1880028106020515840';
const X_POST_ID = '1346889436626259968';
const PIN_ACCOUNT = 'a0000000-0000-4000-8000-000000000015';
const PIN_ACCESS = 'pin-account-access';
const PIN_MEDIA = '12345678901234567';
const PIN_ID = '987654321098';
const BOARD = '549755885175';
const COVER = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const pinterestAccount: ReachableAccount = {
  id: PIN_ACCOUNT,
  platform: 'pinterest',
  externalId: '549755813888',
  name: 'Corner Shop',
  handle: 'cornershop',
  token: PIN_ACCESS,
  parentId: null,
};
const xAccount: ReachableAccount = {
  id: X_ACCOUNT,
  platform: 'x',
  externalId: '2244994945',
  name: 'Corner Shop',
  handle: 'cornershop',
  token: X_ACCESS,
  parentId: null,
};
const VIMEO_ACCOUNT = 'a0000000-0000-4000-8000-000000000016';
const VIMEO_ACCESS = 'vimeo-account-access';
const VIMEO_VIDEO = '987654321';
const VIMEO_UPLOAD = 'https://us-files.tus.vimeo.com/files/vimeo-prod-src-tus-us/5f1a2b3c';
const vimeoAccount: ReachableAccount = {
  id: VIMEO_ACCOUNT,
  platform: 'vimeo',
  externalId: '1234567',
  name: 'Corner Shop',
  handle: null,
  token: VIMEO_ACCESS,
  parentId: null,
};
/** An account on a paid plan with room for a clip of any size: no limit on its space, its week or its lifetime. */
const ROOM = {
  quota: { space: { free: null, unit: 'video_size' }, periodic: { free: null, unit: 'video_size' }, lifetime: { free: null, unit: null } },
  views: ['anybody', 'unlisted', 'nobody'],
};

const accountRow = (account: ReachableAccount, overrides: Row = {}): Row => ({
  id: account.id,
  org_id: ORG,
  platform: account.platform,
  external_id: account.externalId,
  name: account.name,
  handle: account.handle,
  parent_id: null,
  token_ciphertext: `sealed(${account.token})`,
  // a token good for hours: nothing here renews one (`accounts.test.ts` does)
  token_expires_at: minutesFromNow(120),
  refresh_ciphertext: 'sealed(refresh)',
  refresh_expires_at: null,
  status: 'connected',
  last_error: null,
  ...overrides,
});

const youtubeChoices = (overrides: Partial<YouTubeOptions> = {}): YouTubeOptions => ({
  title: 'New in the shop',
  description: 'Fresh bread every morning.',
  tags: ['bakery', 'Cairo'],
  privacy: 'public',
  madeForKids: false,
  syntheticMedia: false,
  hashtags: [],
  category: null,
  license: 'youtube',
  paidPromotion: false,
  notifySubscribers: true,
  language: null,
  translations: [],
  ...overrides,
});

/** What the YouTube client is handed for `youtubeChoices()`: the words with their hashtags, and no hashtag list. */
const sentFields = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  title: 'New in the shop',
  description: 'Fresh bread every morning.',
  tags: ['bakery', 'Cairo'],
  privacy: 'public',
  madeForKids: false,
  syntheticMedia: false,
  category: null,
  license: 'youtube',
  paidPromotion: false,
  notifySubscribers: true,
  language: null,
  translations: [],
  ...overrides,
});

const tiktokChoices = (overrides: Partial<TikTokOptions> = {}): TikTokOptions => ({
  caption: 'Fresh bread',
  hashtags: ['bakery'],
  privacy: 'PUBLIC_TO_EVERYONE',
  allowComments: true,
  allowDuet: true,
  allowStitch: false,
  coverAtMs: null,
  brandContent: false,
  brandOrganic: false,
  aiLabel: false,
  draft: false,
  ...overrides,
});

const vimeoChoices = (overrides: Partial<VimeoOptions> = {}): VimeoOptions => ({
  name: 'New in the shop',
  description: 'Fresh bread every morning.',
  view: 'anybody',
  comments: 'anybody',
  license: null,
  coverAtMs: null,
  ...overrides,
});

const clip = { door: { baseUrl: 'https://n8n.shop.example.com', runKey: RUN_KEY }, engineRunId: '16', n: 1, reportedBytes: 5, seconds: 61.5 };

const delivery = (overrides: Record<string, unknown> = {}) => ({
  runId: RUN,
  when: { mode: 'now' as const },
  alone: false,
  facebook: null,
  instagram: null,
  youtube: youtubeChoices(),
  tiktok: tiktokChoices(),
  snapchat: null,
  x: null,
  pinterest: null,
  vimeo: null,
  covers: { main: null, versions: [], pinterest: null },
  ...overrides,
});

const who = { orgId: ORG, userId: USER };
/** One send, as a door makes it: off the run's own engine, under whatever lease that takes (none here, ADR-199). */
const publishTo = (from: typeof who, ...sent: Parameters<Publish>) => publishFrom({ ...from, connectionId: CONN }, (publish) => publish(...sent));

const publication = (overrides: Row = {}): Row => ({
  id: PUBLICATION,
  org_id: ORG,
  account_id: CHANNEL,
  run_id: RUN,
  clip_number: 1,
  status: 'processing',
  external_id: 'dQw4w9WgXcQ',
  container_id: null,
  ab_test_id: null,
  permalink: null,
  caption: 'Fresh bread every morning.',
  options: {},
  scheduled_for: null,
  error: null,
  published_by: USER,
  created_at: minutesFromNow(-10),
  updated_at: minutesFromNow(-5),
  published_at: null,
  ...overrides,
});

const rows = (): Row[] => state.db.tables.publications ?? [];
/** A publication row as the publisher reads one a platform holds. */
const held = (row: Row): InFlight => row as unknown as InFlight;
const creatorAllows = (overrides: Record<string, unknown> = {}) => ({
  ok: true,
  value: {
    nickname: 'Corner Shop',
    username: 'cornershop',
    privacyOptions: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'],
    commentDisabled: false,
    duetDisabled: true,
    stitchDisabled: false,
    maxSeconds: 600,
    ...overrides,
  },
});

beforeEach(() => {
  // no Meta app on this Worker: YouTube and TikTok never wait for it
  vi.stubEnv('META_APP_ID', '');
  vi.stubEnv('META_APP_SECRET', '');
  state.db = fakeDatabase();
  state.db.user = null;
  state.told = [];
  state.db.tables.engine_connections = [
    { id: CONN, org_id: ORG, engine: 'n8n', base_url: 'https://n8n.shop.example.com', webhook_secret_ciphertext: SEALED_WEBHOOK, status: 'connected' },
  ];
  state.db.tables.workflow_runs = [{ id: RUN, org_id: ORG, connection_id: CONN, engine_run_id: '16', status: 'succeeded' }];
  state.db.tables.publishing_accounts = [
    ...[youtubeAccount, tiktokAccount, snapchatAccount, xAccount, pinterestAccount].map((account) => accountRow(account)),
    // Vimeo's token lasts while it is used: no end and no refresh token
    accountRow(vimeoAccount, { token_expires_at: null, refresh_ciphertext: null }),
  ];
  state.db.tables.publications = [];
  const stubs = [state.engine, state.youtube, state.tiktok, state.snapchat, state.x, state.pinterest, state.vimeo].flatMap((platform) => Object.values(platform));
  for (const fn of stubs) fn.mockReset();
  state.engine.askAboutRun.mockResolvedValue({
    ok: true,
    value: { status: 'succeeded', finishedAt: minutesFromNow(-30), error: null, progress: null, clips: [{ n: 1, seconds: 61.5, bytes: 5, checks: [] }], dropped: [] },
  });
  state.engine.askForClip.mockImplementation(async () => ({
    ok: true,
    value: { body: new ReadableStream<Uint8Array>({ start: (c) => (c.enqueue(new Uint8Array([1, 2, 3, 4, 5])), c.close()) }), length: 5 },
  }));
  state.youtube.uploadYouTubeVideo.mockResolvedValue({ ok: true, value: { videoId: 'dQw4w9WgXcQ' } });
  state.tiktok.readTikTokCreator.mockResolvedValue(creatorAllows());
  state.tiktok.postTikTokClip.mockResolvedValue({ ok: true, value: { publishId: 'v_pub_file~v2-1.7' } });
  state.tiktok.sendTikTokDraft.mockResolvedValue({ ok: true, value: { publishId: 'v_inbox_file~v2-1.9' } });
  state.snapchat.uploadSnapMedia.mockResolvedValue({ ok: true, value: { mediaId: 'media-1' } });
  state.snapchat.postSpotlight.mockResolvedValue({ ok: true, value: { spotlightId: 'W7_EDlXWTBiXAEEniNoMPwAAYZmJ2cHZmeGd6AYKzgDcrAYKzgDaiAAAAAA' } });
  state.snapchat.postStory.mockResolvedValue({ ok: true, value: undefined });
  state.x.uploadXMedia.mockResolvedValue({ ok: true, value: { mediaId: X_MEDIA, media: { state: 'ready' } } });
  state.x.createXPost.mockResolvedValue({ ok: true, value: { postId: X_POST_ID } });
  state.pinterest.uploadPinterestVideo.mockResolvedValue({ ok: true, value: { mediaId: PIN_MEDIA } });
  state.pinterest.awaitPinterestMedia.mockResolvedValue({ ok: true, value: 'ready' });
  state.pinterest.createPin.mockResolvedValue({ ok: true, value: { pinId: PIN_ID } });
  state.pinterest.readPinterestBoard.mockResolvedValue({ ok: true, value: 'here' });
  state.vimeo.readVimeoRoom.mockResolvedValue({ ok: true, value: ROOM });
  state.vimeo.createVimeoVideo.mockResolvedValue({ ok: true, value: { videoId: VIMEO_VIDEO, uploadLink: VIMEO_UPLOAD, link: `https://vimeo.com/${VIMEO_VIDEO}` } });
  state.vimeo.sendVimeoBytes.mockResolvedValue({ ok: true, value: undefined });
  state.vimeo.setVimeoThumbnail.mockResolvedValue({ ok: true, value: null });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('a clip on YouTube', () => {
  it('goes up now with what was chosen, on the channel’s own token, with no Meta app on the Worker', async () => {
    const outcome = await publishTo(who, youtubeAccount, clip, delivery(), NOW);

    expect(outcome).toEqual({ accountId: CHANNEL, status: 'processing', key: null });
    const sent = state.youtube.uploadYouTubeVideo.mock.calls[0]?.[0];
    expect(sent).toMatchObject({ token: CHANNEL_ACCESS, clip: { length: 5 } });
    expect(sent.fields).toEqual(sentFields());
    expect(rows()[0]).toMatchObject({ status: 'processing', external_id: 'dQw4w9WgXcQ', caption: 'Fresh bread every morning.', options: { youtube: youtubeChoices() } });
  });

  it('can open the clip again from the engine, for an upload that was cut to go on in its own session (BUG-72)', async () => {
    await publishTo(who, youtubeAccount, clip, delivery(), NOW);
    expect(state.engine.askForClip).toHaveBeenCalledOnce();
    const again = await state.youtube.uploadYouTubeVideo.mock.calls[0]?.[0].reopen();
    expect(again).toMatchObject({ length: 5 });
    expect(state.engine.askForClip.mock.calls[1]).toEqual(state.engine.askForClip.mock.calls[0]);
  });

  it('sends the hashtags inside the description, with the category, the licence, a paid promotion and a quiet upload (ADR-153)', async () => {
    const chosen = youtubeChoices({ hashtags: ['bakery'], category: '26', license: 'creativeCommon', paidPromotion: true, notifySubscribers: false });
    await publishTo(who, youtubeAccount, clip, delivery({ youtube: chosen }), NOW);

    expect(state.youtube.uploadYouTubeVideo.mock.calls[0]?.[0].fields).toEqual(
      sentFields({ description: 'Fresh bread every morning.\n\n#bakery', category: '26', license: 'creativeCommon', paidPromotion: true, notifySubscribers: false }),
    );
    // the words a publication keeps are what was sent
    expect(rows()[0]).toMatchObject({ caption: 'Fresh bread every morning.\n\n#bakery', options: { youtube: chosen } });
  });

  it('sends the words in each other language with the video’s hashtags after them, and the language of the title (ADR-155)', async () => {
    const arabic = { language: 'ar', title: 'جديد في المحل', description: 'خبز طازج كل صباح.' };
    const chosen = youtubeChoices({ hashtags: ['bakery'], language: 'en', translations: [arabic, { language: 'fr', title: 'Nouveau', description: '' }] });
    await publishTo(who, youtubeAccount, clip, delivery({ youtube: chosen }), NOW);

    expect(state.youtube.uploadYouTubeVideo.mock.calls[0]?.[0].fields).toEqual(
      sentFields({
        description: 'Fresh bread every morning.\n\n#bakery',
        language: 'en',
        translations: [
          { ...arabic, description: 'خبز طازج كل صباح.\n\n#bakery' },
          { language: 'fr', title: 'Nouveau', description: '#bakery' },
        ],
      }),
    );
    // the row keeps the choices as they were made, so a video held for later is sent the same way
    expect(rows()[0]).toMatchObject({ options: { youtube: chosen } });
  });

  it('waits with the control plane for its time, then goes up with what was chosen, read again', async () => {
    const outcome = await publishTo(who, youtubeAccount, clip, delivery({ when: { mode: 'schedule', at: IN_AN_HOUR } }), NOW);
    expect(outcome).toEqual({ accountId: CHANNEL, status: 'scheduled', key: null });
    expect(state.youtube.uploadYouTubeVideo).not.toHaveBeenCalled();
    expect(rows()[0]).toMatchObject({ status: 'scheduled', external_id: null, scheduled_for: IN_AN_HOUR, options: { youtube: youtubeChoices() } });

    const sent = await startScheduled(String(rows()[0]?.id), NOW + 61 * 60_000);

    expect(sent).toMatchObject({ status: 'processing' });
    expect(state.youtube.uploadYouTubeVideo.mock.calls[0]?.[0].fields).toEqual(sentFields());
    expect(rows()[0]).toMatchObject({ status: 'processing', external_id: 'dQw4w9WgXcQ' });
  });

  it('keeps a video’s cover for its thumbnail, and schedules the video all the same when the cover cannot be kept (ADR-151)', async () => {
    const withThumbnail = { when: { mode: 'schedule' as const, at: IN_AN_HOUR }, covers: { main: null, versions: [], pinterest: null, youtube: COVER } };
    expect(await publishTo(who, youtubeAccount, clip, delivery(withThumbnail), NOW)).toEqual({ accountId: CHANNEL, status: 'scheduled', key: null });
    expect(Object.keys(state.db.objects)).toEqual([`covers/${ORG}/${String(rows()[0]?.id)}.jpg`]);

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.db.tables.publications = [];
    state.db.objects = {};
    state.db.failures['storage:upload'] = { code: '503', message: 'storage is away' };
    // YouTube shows the frame it chooses itself: a thumbnail is never a reason to hold a video back
    expect(await publishTo(who, youtubeAccount, clip, delivery(withThumbnail), NOW)).toEqual({ accountId: CHANNEL, status: 'scheduled', key: null });
    expect(Object.keys(state.db.objects)).toEqual([]);
    expect(state.told).toEqual([['publish.cover', expect.stringContaining('could not be kept'), 'warning', { platform: 'youtube', kind: 'unkept' }]]);
  });

  it('keeps a cover with an upload that may be sent again, since it replaces its own bytes (ADR-193)', async () => {
    const withThumbnail = { when: { mode: 'schedule' as const, at: IN_AN_HOUR }, covers: { main: null, versions: [], pinterest: null, youtube: COVER } };
    await publishTo(who, youtubeAccount, clip, delivery(withThumbnail), NOW);
    const uploads = state.db.calls.filter((call) => call.fn === 'storage.upload');
    expect(uploads.map((call) => call.args)).toMatchObject([{ headers: { [IDEMPOTENT.header]: IDEMPOTENT.value } }]);
  });

  describe('when YouTube refuses a held video for its daily quota (ADR-158)', () => {
    const withThumbnail = { when: { mode: 'schedule' as const, at: IN_AN_HOUR }, covers: { main: null, versions: [], pinterest: null, youtube: COVER } };
    const AT_ITS_TIME = NOW + 61 * 60_000;
    // when the reader says the quota resets (midnight Pacific in life; here within the channel's token, which lasts two hours)
    const RESET = NOW + 90 * 60_000;
    const quota = { ok: false, error: { kind: 'limit', detail: 'quota', retryAt: RESET } };

    it('waits for the quota’s reset with its cover, then goes up', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      await publishTo(who, youtubeAccount, clip, delivery(withThumbnail), NOW);
      const id = String(rows()[0]?.id);
      state.youtube.uploadYouTubeVideo.mockResolvedValueOnce(quota);

      expect(await startScheduled(id, AT_ITS_TIME)).toEqual({ accountId: CHANNEL, status: 'scheduled', key: 'pub.wait.limit' });
      expect(rows()[0]).toMatchObject({ status: 'scheduled', error: 'pub.err.limit' });
      expect(Date.parse(String(rows()[0]?.scheduled_for))).toBeGreaterThanOrEqual(RESET);
      expect(Object.keys(state.db.objects)).toEqual([`covers/${ORG}/${id}.jpg`]);

      expect(await startScheduled(id, RESET + 5 * 60_000)).toMatchObject({ status: 'processing' });
      expect(rows()[0]).toMatchObject({ status: 'processing', external_id: 'dQw4w9WgXcQ', error: null });
    });

    it('is told when the quota refuses it again at its new time, and lets its cover go', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      await publishTo(who, youtubeAccount, clip, delivery(withThumbnail), NOW);
      const id = String(rows()[0]?.id);
      state.youtube.uploadYouTubeVideo.mockResolvedValue(quota);
      await startScheduled(id, AT_ITS_TIME);

      expect(await startScheduled(id, RESET + 5 * 60_000)).toEqual({ accountId: CHANNEL, status: 'failed', key: 'pub.err.limit' });
      expect(Object.keys(state.db.objects)).toEqual([]);
    });

    it('tells a person who publishes now at once, whatever time YouTube named', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      state.youtube.uploadYouTubeVideo.mockResolvedValue(quota);

      expect(await publishTo(who, youtubeAccount, clip, delivery(), NOW)).toEqual({ accountId: CHANNEL, status: 'failed', key: 'pub.err.limit' });
      expect(rows()[0]).toMatchObject({ status: 'failed', error: 'pub.err.limit' });
    });
  });

  it('lets a held video’s cover go when the video ends before it is sent, so the clip published again carries no cover of the first try', async () => {
    const withThumbnail = { when: { mode: 'schedule' as const, at: IN_AN_HOUR }, covers: { main: null, versions: [], pinterest: null, youtube: COVER } };
    await publishTo(who, youtubeAccount, clip, delivery(withThumbnail), NOW);
    const channel = state.db.tables.publishing_accounts?.find((row) => row.id === CHANNEL);
    if (channel) channel.status = 'error';

    expect(await startScheduled(String(rows()[0]?.id), NOW + 61 * 60_000)).toMatchObject({ status: 'failed', key: 'pub.err.expired' });
    expect(state.youtube.uploadYouTubeVideo).not.toHaveBeenCalled();
    expect(Object.keys(state.db.objects)).toEqual([]);
  });

  it.each([
    ['waits for its time', { status: 'scheduled', external_id: null, scheduled_for: IN_AN_HOUR }, (now: number) => startScheduled(PUBLICATION, now)],
    ['Instagram still processes', { status: 'processing', external_id: null, container_id: '17900000000000001' }, (now: number) => advancePublication(ORG, held(rows()[0] as Row), now)],
  ])('ends a clip that %s, unsent and with the reason, when its Instagram account is no longer linked to its Page', async (_state, kept, move) => {
    const sent = vi.fn();
    vi.stubGlobal('fetch', sent);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const account = { ...youtubeAccount, platform: 'instagram' as const, parentId: 'a0000000-0000-4000-8000-000000000019' };
    state.db.tables.publishing_accounts = [accountRow(account, { status: 'error', last_error: 'pub.err.unlinked', parent_id: account.parentId })];
    state.db.tables.publications = [publication({ ...kept, options: {} })];

    await move(NOW + 61 * 60_000);

    expect(rows()[0]).toMatchObject({ status: 'failed', error: 'pub.err.unlinked' });
    expect(sent).not.toHaveBeenCalled();
    expect(state.told).toEqual([]);
  });

  it('lets a held video’s cover go when YouTube refuses its upload at its time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const withThumbnail = { when: { mode: 'schedule' as const, at: IN_AN_HOUR }, covers: { main: null, versions: [], pinterest: null, youtube: COVER } };
    await publishTo(who, youtubeAccount, clip, delivery(withThumbnail), NOW);
    state.youtube.uploadYouTubeVideo.mockResolvedValue({ ok: false, error: { kind: 'rejected', status: 400, code: null, detail: 'invalid video' } });

    expect(await startScheduled(String(rows()[0]?.id), NOW + 61 * 60_000)).toMatchObject({ status: 'failed' });
    expect(Object.keys(state.db.objects)).toEqual([]);
  });

  it('lets a held video’s cover go when its clip cannot be opened at its time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const withThumbnail = { when: { mode: 'schedule' as const, at: IN_AN_HOUR }, covers: { main: null, versions: [], pinterest: null, youtube: COVER } };
    await publishTo(who, youtubeAccount, clip, delivery(withThumbnail), NOW);
    state.engine.askForClip.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'timeout' } });

    expect(await startScheduled(String(rows()[0]?.id), NOW + 61 * 60_000)).toMatchObject({ status: 'failed', key: 'pub.err.clip' });
    expect(state.youtube.uploadYouTubeVideo).not.toHaveBeenCalled();
    expect(Object.keys(state.db.objects)).toEqual([]);
  });

  it('keeps the visibility chosen for a video for later: an unlisted one goes up unlisted at its time', async () => {
    const outcome = await publishTo(who, youtubeAccount, clip, delivery({ when: { mode: 'schedule', at: IN_AN_HOUR }, youtube: youtubeChoices({ privacy: 'unlisted' }) }), NOW);
    expect(outcome).toMatchObject({ status: 'scheduled' });

    await startScheduled(String(rows()[0]?.id), NOW + 61 * 60_000);

    expect(state.youtube.uploadYouTubeVideo.mock.calls[0]?.[0].fields).toMatchObject({ privacy: 'unlisted' });
  });

  it('writes YouTube’s refusal on the row in our words, and marks an account whose sign-in ended', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.youtube.uploadYouTubeVideo.mockResolvedValue({ ok: false, error: { kind: 'expired', detail: 'Invalid Credentials' } });

    const outcome = await publishTo(who, youtubeAccount, clip, delivery(), NOW);

    expect(outcome).toMatchObject({ status: 'failed', key: 'pub.err.expired' });
    expect(rows()[0]).toMatchObject({ status: 'failed', error: 'pub.err.expired' });
    expect(state.db.tables.publishing_accounts?.find((row) => row.id === CHANNEL)).toMatchObject({ status: 'error' });
  });

  it('publishes a video whose kept thumbnail YouTube refuses all the same, lets the cover go, and tells why', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    state.db.tables.publications = [publication()];
    const id = String(publication().id);
    state.db.objects = { [`covers/${ORG}/${id}.jpg`]: { bytes: COVER, contentType: 'image/jpeg' } };
    state.youtube.youtubeProgress.mockResolvedValueOnce({ ok: true, value: { state: 'published', reason: null } });
    state.youtube.setYouTubeThumbnail.mockResolvedValueOnce({ ok: false, error: { kind: 'permission', detail: 'The authenticated user does not have permissions to upload and set custom video thumbnails' } });

    await advancePublication(ORG, held(publication()), NOW);

    expect(state.youtube.setYouTubeThumbnail).toHaveBeenCalledWith('dQw4w9WgXcQ', CHANNEL_ACCESS, COVER, 'image/jpeg');
    expect(rows()[0]).toMatchObject({ status: 'published' });
    expect(state.db.objects).toEqual({});
    expect(state.told).toEqual([['publish.cover', expect.stringContaining('thumbnail of video dQw4w9WgXcQ: permission'), 'warning', { platform: 'youtube', kind: 'permission' }]]);
  });

  it('writes a processed video up with its link, and leaves one YouTube is still processing as it is', async () => {
    state.db.tables.publications = [publication()];
    state.youtube.youtubeProgress.mockResolvedValueOnce({ ok: true, value: { state: 'processing', reason: null } });

    await advancePublication(ORG, held(publication()), NOW);
    expect(rows()[0]).toMatchObject({ status: 'processing', external_id: 'dQw4w9WgXcQ' });

    const later = NOW + 2 * 60_000;
    const asked = { ...rows()[0], updated_at: minutesFromNow(-5) };
    state.db.tables.publications = [asked];
    state.youtube.youtubeProgress.mockResolvedValueOnce({ ok: true, value: { state: 'published', reason: null } });
    await advancePublication(ORG, held(asked), later);

    expect(state.youtube.youtubeProgress).toHaveBeenLastCalledWith('dQw4w9WgXcQ', CHANNEL_ACCESS);
    expect(rows()[0]).toMatchObject({ status: 'published', permalink: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
  });

  it('asks about a video at most once a minute, since every read spends the day’s quota', async () => {
    const fresh = publication({ updated_at: minutesFromNow(-0.5) });
    state.db.tables.publications = [fresh];

    await advancePublication(ORG, held(fresh), NOW);

    expect(state.youtube.youtubeProgress).not.toHaveBeenCalled();
  });

  it('fails a video YouTube did not keep in our words, its reason in the server’s log', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.db.tables.publications = [publication()];
    state.youtube.youtubeProgress.mockResolvedValue({ ok: true, value: { state: 'failed', reason: 'duplicate' } });

    await advancePublication(ORG, held(publication()), NOW);

    expect(rows()[0]).toMatchObject({ status: 'failed', error: 'pub.err.rejected' });
    expect(logged.mock.calls.flat().join(' ')).toContain('duplicate');
  });

  it('calls off a video waiting with the control plane without asking YouTube anything (BUG-38)', async () => {
    state.db.tables.publications = [publication({ status: 'scheduled', external_id: null, scheduled_for: IN_AN_HOUR })];

    expect(await cancelPublication(ORG, PUBLICATION, NOW)).toEqual({ runId: RUN });
    expect(rows()[0]).toMatchObject({ status: 'cancelled' });
    expect(state.youtube.uploadYouTubeVideo).not.toHaveBeenCalled();
    expect(state.youtube.youtubeProgress).not.toHaveBeenCalled();
  });
});

describe('a clip on TikTok', () => {
  it('is posted with the creator’s settings as they are now: an interaction turned off in TikTok stays off', async () => {
    const outcome = await publishTo(who, tiktokAccount, clip, delivery(), NOW);

    expect(outcome).toEqual({ accountId: CREATOR, status: 'processing', key: null });
    expect(state.tiktok.readTikTokCreator).toHaveBeenCalledWith(CREATOR_ACCESS);
    const sent = state.tiktok.postTikTokClip.mock.calls[0]?.[0];
    expect(sent).toMatchObject({ token: CREATOR_ACCESS, clip: { length: 5 } });
    expect(sent.fields).toMatchObject({ caption: 'Fresh bread\n\n#bakery', privacy: 'PUBLIC_TO_EVERYONE', allowComments: true, allowDuet: false, allowStitch: false });
    expect(rows()[0]).toMatchObject({ status: 'processing', container_id: 'v_pub_file~v2-1.7', external_id: null });
  });

  it('refuses a visibility the account no longer offers, and a clip longer than it may post, before the clip is opened', async () => {
    state.tiktok.readTikTokCreator.mockResolvedValueOnce(creatorAllows({ privacyOptions: ['SELF_ONLY'] }));
    expect(await publishTo(who, tiktokAccount, clip, delivery(), NOW)).toMatchObject({ status: 'failed', key: 'pub.err.privacyMismatch' });

    state.db.tables.publications = [];
    state.tiktok.readTikTokCreator.mockResolvedValueOnce(creatorAllows({ maxSeconds: 60 }));
    expect(await publishTo(who, tiktokAccount, clip, delivery(), NOW)).toMatchObject({ status: 'failed', key: 'pub.err.tooLong' });

    expect(state.engine.askForClip).not.toHaveBeenCalled();
    expect(state.tiktok.postTikTokClip).not.toHaveBeenCalled();
  });

  it('posts nothing while TikTok will not hand over the creator’s settings, and tells why once, in TikTok’s words', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    state.tiktok.readTikTokCreator.mockResolvedValueOnce({ ok: false, error: { kind: 'limit', detail: 'spam_risk_too_many_posts' } });
    expect(await publishTo(who, tiktokAccount, clip, delivery(), NOW)).toMatchObject({ status: 'failed', key: 'pub.err.limit' });
    expect(state.tiktok.postTikTokClip).not.toHaveBeenCalled();
    expect(state.told).toEqual([['account.facts', expect.stringContaining('spam_risk_too_many_posts'), 'warning', { platform: 'tiktok', kind: 'limit' }]]);
  });

  it('waits with the control plane for its time, then is posted with what was chosen, read again', async () => {
    const outcome = await publishTo(who, tiktokAccount, clip, delivery({ when: { mode: 'schedule', at: IN_AN_HOUR } }), NOW);
    expect(outcome).toEqual({ accountId: CREATOR, status: 'scheduled', key: null });
    expect(state.tiktok.postTikTokClip).not.toHaveBeenCalled();
    expect(rows()[0]).toMatchObject({ status: 'scheduled', external_id: null, options: { tiktok: tiktokChoices() } });

    const posted = await startScheduled(String(rows()[0]?.id), NOW + 61 * 60_000);

    expect(posted).toMatchObject({ status: 'processing' });
    expect(state.tiktok.postTikTokClip.mock.calls[0]?.[0].fields).toMatchObject({ caption: 'Fresh bread\n\n#bakery', privacy: 'PUBLIC_TO_EVERYONE' });
  });

  it('posts nothing for a post whose kept choices no longer read', async () => {
    state.db.tables.publications = [
      publication({ account_id: CREATOR, status: 'scheduled', external_id: null, scheduled_for: minutesFromNow(-1), options: { tiktok: { privacy: 'EVERYONE' } } }),
    ];

    expect(await startScheduled(PUBLICATION, NOW)).toMatchObject({ status: 'failed', key: 'pub.err.noOptions' });
    expect(state.tiktok.postTikTokClip).not.toHaveBeenCalled();
  });

  it('writes a post up with its link once TikTok has it, asked at most once a minute', async () => {
    const processing = publication({ account_id: CREATOR, external_id: null, container_id: 'v_pub_file~v2-1.7' });
    state.db.tables.publications = [processing];
    state.tiktok.tiktokProgress.mockResolvedValue({ ok: true, value: { state: 'published', postId: '7311111111111111111', reason: null } });

    await advancePublication(ORG, held({ ...processing, updated_at: minutesFromNow(-0.5) }), NOW);
    expect(state.tiktok.tiktokProgress).not.toHaveBeenCalled();

    await advancePublication(ORG, held(processing), NOW);
    expect(state.tiktok.tiktokProgress).toHaveBeenCalledWith('v_pub_file~v2-1.7', CREATOR_ACCESS);
    expect(rows()[0]).toMatchObject({
      status: 'published',
      external_id: '7311111111111111111',
      permalink: 'https://www.tiktok.com/@cornershop/video/7311111111111111111',
    });
  });

  it('fails a post TikTok did not publish in our words, and tells of TikTok’s', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const processing = publication({ account_id: CREATOR, external_id: null, container_id: 'v_pub_file~v2-1.7' });
    state.db.tables.publications = [processing];
    state.tiktok.tiktokProgress.mockResolvedValue({ ok: true, value: { state: 'failed', postId: null, reason: 'frame_rate_check_failed' } });

    await advancePublication(ORG, held(processing), NOW);
    expect(rows()[0]).toMatchObject({ status: 'failed', error: 'pub.err.rejected' });
    expect(state.told).toEqual([['publish.refused', expect.stringContaining('frame_rate_check_failed'), 'error', { platform: 'tiktok', kind: 'processing' }]]);
  });

  it('calls off a post waiting with the control plane without asking TikTok anything', async () => {
    state.db.tables.publications = [publication({ account_id: CREATOR, status: 'scheduled', external_id: null, scheduled_for: IN_AN_HOUR })];

    expect(await cancelPublication(ORG, PUBLICATION, NOW)).toEqual({ runId: RUN });
    expect(rows()[0]).toMatchObject({ status: 'cancelled' });
    expect(state.tiktok.readTikTokCreator).not.toHaveBeenCalled();
  });

  it('sends a draft to the creator’s inbox with the file alone: no words, visibility or interactions go with it', async () => {
    const outcome = await publishTo(who, tiktokAccount, clip, delivery({ tiktok: tiktokChoices({ draft: true, privacy: null }) }), NOW);

    expect(outcome).toEqual({ accountId: CREATOR, status: 'processing', key: null });
    expect(state.tiktok.postTikTokClip).not.toHaveBeenCalled();
    const sent = state.tiktok.sendTikTokDraft.mock.calls[0]?.[0];
    expect(sent).toMatchObject({ token: CREATOR_ACCESS, clip: { length: 5 } });
    expect(sent).not.toHaveProperty('fields');
    expect(rows()[0]).toMatchObject({ status: 'processing', container_id: 'v_inbox_file~v2-1.9', external_id: null, caption: '' });
  });

  it('holds a draft for later with the control plane, then sends it to the inbox from its kept choices', async () => {
    const later = delivery({ when: { mode: 'schedule', at: IN_AN_HOUR }, tiktok: tiktokChoices({ draft: true, privacy: null }) });
    expect(await publishTo(who, tiktokAccount, clip, later, NOW)).toEqual({ accountId: CREATOR, status: 'scheduled', key: null });
    expect(rows()[0]).toMatchObject({ status: 'scheduled', caption: '', options: { tiktok: { draft: true, privacy: null } } });

    expect(await startScheduled(String(rows()[0]?.id), NOW + 61 * 60_000)).toMatchObject({ status: 'processing' });
    expect(state.tiktok.postTikTokClip).not.toHaveBeenCalled();
    expect(state.tiktok.sendTikTokDraft).toHaveBeenCalledTimes(1);
    expect(rows()[0]).toMatchObject({ status: 'processing', container_id: 'v_inbox_file~v2-1.9' });
  });

  it('refuses a draft longer than the account may post before the clip is opened', async () => {
    state.tiktok.readTikTokCreator.mockResolvedValueOnce(creatorAllows({ maxSeconds: 60 }));

    expect(await publishTo(who, tiktokAccount, clip, delivery({ tiktok: tiktokChoices({ draft: true, privacy: null }) }), NOW)).toMatchObject({
      status: 'failed',
      key: 'pub.err.tooLong',
    });
    expect(state.engine.askForClip).not.toHaveBeenCalled();
    expect(state.tiktok.sendTikTokDraft).not.toHaveBeenCalled();
  });

  it('posts nothing for a post that is no draft and has no visibility', async () => {
    expect(await publishTo(who, tiktokAccount, clip, delivery({ tiktok: tiktokChoices({ privacy: null }) }), NOW)).toMatchObject({ status: 'failed', key: 'pub.err.noOptions' });
    expect(state.tiktok.postTikTokClip).not.toHaveBeenCalled();
  });

  it('writes a draft up as one once TikTok has put it in the creator’s inbox, with no link: the post is finished in TikTok', async () => {
    const processing = publication({ account_id: CREATOR, external_id: null, container_id: 'v_inbox_file~v2-1.9', caption: '' });
    state.db.tables.publications = [processing];
    state.tiktok.tiktokProgress.mockResolvedValue({ ok: true, value: { state: 'inbox', postId: null, reason: null } });

    await advancePublication(ORG, held(processing), NOW);

    expect(state.tiktok.tiktokProgress).toHaveBeenCalledWith('v_inbox_file~v2-1.9', CREATOR_ACCESS);
    expect(rows()[0]).toMatchObject({ status: 'draft', external_id: null, permalink: null, error: null });
  });
});

describe('a clip on Snapchat', () => {
  const SPOTLIGHT = 'W7_EDlXWTBiXAEEniNoMPwAAYZmJ2cHZmeGd6AYKzgDcrAYKzgDaiAAAAAA';
  const snapchatChoices = (overrides: Record<string, unknown> = {}) => ({
    kind: 'spotlight' as const,
    description: 'Fresh bread',
    hashtags: ['bakery'],
    locale: 'en_US' as const,
    storyDays: 1 as const,
    link: '',
    ...overrides,
  });

  it('goes up as a Spotlight on the profile’s own token, its words in their language, and waits for Snapchat’s review', async () => {
    const outcome = await publishTo(who, snapchatAccount, clip, delivery({ snapchat: snapchatChoices() }), NOW);

    expect(outcome).toEqual({ accountId: SNAP_PROFILE, status: 'processing', key: null });
    expect(state.snapchat.uploadSnapMedia.mock.calls[0]?.[0]).toMatchObject({ token: PROFILE_ACCESS, profileId: snapchatAccount.externalId, clip: { length: 5 } });
    expect(state.snapchat.postSpotlight.mock.calls[0]?.[0]).toMatchObject({ mediaId: 'media-1', description: 'Fresh bread\n\n#bakery', locale: 'en_US', link: null });
    expect(rows()[0]).toMatchObject({ status: 'processing', external_id: SPOTLIGHT, options: { snapchat: snapchatChoices() } });
  });

  it('goes up as a Story for its days, with no words, and is up once Snapchat has taken it', async () => {
    const outcome = await publishTo(who, snapchatAccount, clip, delivery({ snapchat: snapchatChoices({ kind: 'story', storyDays: 3, link: 'https://shop.example.com' }) }), NOW);

    expect(outcome).toEqual({ accountId: SNAP_PROFILE, status: 'published', key: null });
    expect(state.snapchat.postStory.mock.calls[0]?.[0]).toMatchObject({ mediaId: 'media-1', days: 3, link: 'https://shop.example.com' });
    expect(state.snapchat.postSpotlight).not.toHaveBeenCalled();
    expect(rows()[0]).toMatchObject({ status: 'published', caption: '', external_id: null });
    expect(rows()[0]?.published_at).toBeTruthy();
  });

  it('refuses a clip outside Snapchat’s 5 to 300 seconds before anything is claimed or sent', async () => {
    const outcome = await publishTo(who, snapchatAccount, { ...clip, seconds: 3 }, delivery({ snapchat: snapchatChoices() }), NOW);

    expect(outcome).toEqual({ accountId: SNAP_PROFILE, status: 'failed', key: 'pub.err.snapchatLength' });
    expect(rows()).toEqual([]);
    expect(state.snapchat.uploadSnapMedia).not.toHaveBeenCalled();
  });

  it('waits with the control plane for its time, then goes up with what was chosen, read again', async () => {
    const outcome = await publishTo(who, snapchatAccount, clip, delivery({ when: { mode: 'schedule', at: IN_AN_HOUR }, snapchat: snapchatChoices() }), NOW);
    expect(outcome).toEqual({ accountId: SNAP_PROFILE, status: 'scheduled', key: null });
    expect(state.snapchat.uploadSnapMedia).not.toHaveBeenCalled();

    expect(await startScheduled(String(rows()[0]?.id), NOW + 61 * 60_000)).toMatchObject({ status: 'processing' });
    expect(state.snapchat.postSpotlight.mock.calls[0]?.[0]).toMatchObject({ description: 'Fresh bread\n\n#bakery', locale: 'en_US' });
  });

  it('writes a Spotlight up once it is live and fails it once rejected, asking at most every five minutes', async () => {
    const inReview = publication({ account_id: SNAP_PROFILE, external_id: SPOTLIGHT, updated_at: minutesFromNow(-6) });
    state.db.tables.publications = [inReview];
    state.snapchat.spotlightState.mockResolvedValueOnce({ ok: true, value: 'live' });

    await advancePublication(ORG, held({ ...inReview, updated_at: minutesFromNow(-2) }), NOW);
    expect(state.snapchat.spotlightState).not.toHaveBeenCalled();

    await advancePublication(ORG, held(inReview), NOW);
    expect(state.snapchat.spotlightState).toHaveBeenCalledWith({ token: PROFILE_ACCESS, profileId: snapchatAccount.externalId, spotlightId: SPOTLIGHT });
    expect(rows()[0]).toMatchObject({ status: 'published' });

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const another = publication({ account_id: SNAP_PROFILE, external_id: SPOTLIGHT, updated_at: minutesFromNow(-6) });
    state.db.tables.publications = [another];
    state.snapchat.spotlightState.mockResolvedValueOnce({ ok: true, value: 'rejected' });
    await advancePublication(ORG, held(another), NOW);
    expect(rows()[0]).toMatchObject({ status: 'failed', error: 'pub.err.rejected' });
    expect(state.told).toEqual([['publish.refused', expect.stringContaining('in its review'), 'error', { platform: 'snapchat', kind: 'processing' }]]);
  });
});

describe('a clip on X', () => {
  const xChoices = (overrides: Record<string, unknown> = {}) => ({
    text: 'Fresh bread',
    hashtags: ['bakery'],
    replySettings: 'everyone' as const,
    aiLabel: false,
    partnership: false,
    ...overrides,
  });

  it('is posted at once when X has the video ready as its upload ends, on the account’s own token, with its link', async () => {
    const outcome = await publishTo(who, xAccount, clip, delivery({ x: xChoices({ replySettings: 'following', partnership: true }) }), NOW);

    expect(outcome).toEqual({ accountId: X_ACCOUNT, status: 'published', key: null });
    expect(state.x.uploadXMedia.mock.calls[0]?.[0]).toMatchObject({ token: X_ACCESS, clip: { length: 5 } });
    expect(state.x.createXPost.mock.calls[0]?.[0]).toEqual({
      token: X_ACCESS,
      mediaId: X_MEDIA,
      fields: { text: 'Fresh bread\n\n#bakery', replySettings: 'following', aiLabel: false, partnership: true },
    });
    expect(rows()[0]).toMatchObject({ status: 'published', external_id: X_POST_ID, permalink: `https://x.com/cornershop/status/${X_POST_ID}` });
  });

  it('waits on its row while X processes the video, then is posted once with the words and options it kept', async () => {
    state.x.uploadXMedia.mockResolvedValue({ ok: true, value: { mediaId: X_MEDIA, media: { state: 'processing' } } });
    expect(await publishTo(who, xAccount, clip, delivery({ x: xChoices({ aiLabel: true }) }), NOW)).toEqual({ accountId: X_ACCOUNT, status: 'processing', key: null });
    expect(state.x.createXPost).not.toHaveBeenCalled();
    const waiting = { ...rows()[0], updated_at: minutesFromNow(-2) };
    // the row as a second, slower call read it before the first moved it (the fake database writes rows in place)
    const readBefore = { ...waiting };
    state.db.tables.publications = [waiting];

    state.x.xMediaState.mockResolvedValue({ ok: true, value: { state: 'ready' } });
    await advancePublication(ORG, held(waiting), NOW);
    expect(state.x.createXPost).toHaveBeenCalledTimes(1);
    expect(state.x.createXPost.mock.calls[0]?.[0]).toMatchObject({ mediaId: X_MEDIA, fields: { text: 'Fresh bread\n\n#bakery', aiLabel: true } });
    expect(rows()[0]).toMatchObject({ status: 'published', external_id: X_POST_ID });

    // a second ask about the row as it was read before, or about the row as it is now, posts nothing more
    await advancePublication(ORG, held(readBefore), NOW + 60_000);
    await advancePublication(ORG, held({ ...rows()[0] }), NOW + 120_000);
    expect(state.x.createXPost).toHaveBeenCalledTimes(1);
  });

  it('leaves processing before X is asked for the post, so a refused post is never tried again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const waiting = publication({ account_id: X_ACCOUNT, external_id: null, container_id: X_MEDIA, caption: 'Fresh', options: { x: xChoices() }, updated_at: minutesFromNow(-2) });
    state.db.tables.publications = [waiting];
    state.x.xMediaState.mockResolvedValue({ ok: true, value: { state: 'ready' } });
    let statusWhenAsked: unknown = null;
    state.x.createXPost.mockImplementation(async () => {
      statusWhenAsked = rows()[0]?.status;
      return { ok: false, error: { kind: 'unreachable', detail: 'network connection lost' } };
    });

    await advancePublication(ORG, held(waiting), NOW);
    expect(statusWhenAsked).toBe('uploading');
    expect(rows()[0]).toMatchObject({ status: 'failed', error: 'pub.err.unreachable' });
  });

  it('sends no post with a clip X refused as soon as it had it, and tells of it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.x.uploadXMedia.mockResolvedValue({ ok: true, value: { mediaId: X_MEDIA, media: { state: 'failed', reason: 'Unsupported video' } } });

    expect(await publishTo(who, xAccount, clip, delivery({ x: xChoices() }), NOW)).toEqual({ accountId: X_ACCOUNT, status: 'failed', key: 'pub.err.rejected' });
    expect(state.x.createXPost).not.toHaveBeenCalled();
    expect(state.told).toEqual([['publish.refused', expect.stringContaining('Unsupported video'), 'error', { platform: 'x', kind: 'processing' }]]);
  });

  it('fails a video X will not process, with its reason in the server’s log', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const waiting = publication({ account_id: X_ACCOUNT, external_id: null, container_id: X_MEDIA, options: { x: xChoices() }, updated_at: minutesFromNow(-2) });
    state.db.tables.publications = [waiting];
    state.x.xMediaState.mockResolvedValue({ ok: true, value: { state: 'failed', reason: 'Unsupported video' } });

    await advancePublication(ORG, held(waiting), NOW);
    expect(rows()[0]).toMatchObject({ status: 'failed', error: 'pub.err.rejected' });
    expect(state.x.createXPost).not.toHaveBeenCalled();
    expect(logged.mock.calls.flat().join(' ')).toContain('Unsupported video');
  });

  it('is never asked of X past the account’s day, whether its video was ready at once or X was still processing it', async () => {
    vi.stubEnv('X_POST_LIMITS', '1');
    onTestFinished(() => {
      vi.unstubAllEnvs();
      _clearRateLimits();
    });
    for (let post = 0; post < 10; post++) expect(await takeXPost({ orgId: ORG, accountId: X_ACCOUNT, text: 'Fresh bread' })).toBeNull();

    expect(await publishTo(who, xAccount, clip, delivery({ x: xChoices() }), NOW)).toEqual({ accountId: X_ACCOUNT, status: 'failed', key: 'pub.err.xDay' });
    expect(rows()[0]).toMatchObject({ status: 'failed', error: 'pub.err.xDay' });

    const waiting = publication({ account_id: X_ACCOUNT, external_id: null, container_id: X_MEDIA, options: { x: xChoices() }, updated_at: minutesFromNow(-2) });
    state.db.tables.publications = [waiting];
    state.x.xMediaState.mockResolvedValue({ ok: true, value: { state: 'ready' } });
    await advancePublication(ORG, held(waiting), NOW);
    expect(rows()[0]).toMatchObject({ status: 'failed', error: 'pub.err.xDay' });
    expect(state.x.createXPost).not.toHaveBeenCalled();
  });

  it('tells the tracker of a pause for everyone as a fault, and of one account’s day as a warning', async () => {
    vi.stubEnv('X_POST_LIMITS', '1');
    onTestFinished(() => {
      vi.unstubAllEnvs();
      _clearRateLimits();
    });
    for (let n = 0; n < 38; n++) await takeXPost({ orgId: `other-${n}`, accountId: `other-${n}`, text: 'shop.com' });
    expect(await publishTo(who, xAccount, clip, delivery({ x: xChoices({ text: 'shop.com' }) }), NOW)).toMatchObject({ status: 'failed', key: 'pub.err.xPaused' });
    expect(state.told).toEqual([['publish.failed', expect.stringContaining('pub.err.xPaused'), 'error', { why: 'pub.err.xPaused' }]]);
  });

  it('waits with the control plane for its time, then goes up with what was chosen, read again', async () => {
    const outcome = await publishTo(who, xAccount, clip, delivery({ when: { mode: 'schedule', at: IN_AN_HOUR }, x: xChoices() }), NOW);
    expect(outcome).toEqual({ accountId: X_ACCOUNT, status: 'scheduled', key: null });
    expect(state.x.uploadXMedia).not.toHaveBeenCalled();

    expect(await startScheduled(String(rows()[0]?.id), NOW + 61 * 60_000)).toMatchObject({ status: 'published' });
    expect(state.x.createXPost.mock.calls[0]?.[0]).toMatchObject({ fields: { text: 'Fresh bread\n\n#bakery' } });
  });
});

describe('a clip on Pinterest', () => {
  const pinChoices = (overrides: Record<string, unknown> = {}) => ({
    title: 'Fresh bread',
    description: 'Every morning',
    hashtags: ['bakery'],
    link: 'https://shop.example.com',
    altText: 'Loaves on a counter',
    aiModified: false,
    boards: { [PIN_ACCOUNT]: BOARD },
    ...overrides,
  });
  const withCover = { main: null, versions: [], pinterest: COVER };
  const forLater = (overrides: Record<string, unknown> = {}) => delivery({ when: { mode: 'schedule', at: IN_AN_HOUR }, pinterest: pinChoices(), covers: withCover, ...overrides });
  /** where covers wait, as the storage holds them */
  const keptCovers = (): string[] => Object.keys(state.db.objects);
  const AT_ITS_TIME = NOW + 61 * 60_000;

  it('is pinned now on the board chosen for the account, with its cover, once Pinterest has processed the video', async () => {
    const outcome = await publishTo(who, pinterestAccount, clip, delivery({ pinterest: pinChoices(), covers: withCover }), NOW);

    expect(outcome).toEqual({ accountId: PIN_ACCOUNT, status: 'published', key: null });
    expect(state.pinterest.uploadPinterestVideo.mock.calls[0]?.[0]).toMatchObject({ token: PIN_ACCESS, clip: { length: 5 } });
    expect(state.pinterest.createPin.mock.calls[0]?.[0]).toEqual({
      token: PIN_ACCESS,
      mediaId: PIN_MEDIA,
      cover: COVER,
      fields: { boardId: BOARD, title: 'Fresh bread', description: 'Every morning\n\n#bakery', link: 'https://shop.example.com', altText: 'Loaves on a counter', aiModified: false },
    });
    expect(rows()[0]).toMatchObject({ status: 'published', external_id: PIN_ID, permalink: `https://www.pinterest.com/pin/${PIN_ID}/` });
    // the window read this account's boards moments ago
    expect(state.pinterest.readPinterestBoard).not.toHaveBeenCalled();
  });

  it('holds a Pin for later with its cover, pins it at its time with that cover, then lets the cover go', async () => {
    const later = await publishTo(who, pinterestAccount, clip, forLater(), NOW);

    expect(later).toEqual({ accountId: PIN_ACCOUNT, status: 'scheduled', key: null });
    expect(state.pinterest.uploadPinterestVideo).not.toHaveBeenCalled();
    const id = String(rows()[0]?.id);
    expect(keptCovers()).toEqual([`covers/${ORG}/${id}.jpg`]);

    expect(await startScheduled(id, AT_ITS_TIME)).toMatchObject({ accountId: PIN_ACCOUNT, status: 'published' });
    const pinned = state.pinterest.createPin.mock.calls[0]?.[0];
    expect(pinned).toMatchObject({ mediaId: PIN_MEDIA, fields: { boardId: BOARD, description: 'Every morning\n\n#bakery' } });
    expect([...pinned.cover]).toEqual([...COVER]);
    expect(keptCovers()).toEqual([]);
    expect(state.pinterest.readPinterestBoard).toHaveBeenCalledWith(PIN_ACCESS, BOARD);
  });

  it('uploads nothing when a held Pin’s board is gone by its time, says so, and lets its cover go', async () => {
    await publishTo(who, pinterestAccount, clip, forLater(), NOW);
    state.pinterest.readPinterestBoard.mockResolvedValue({ ok: true, value: 'gone' });

    expect(await startScheduled(String(rows()[0]?.id), AT_ITS_TIME)).toEqual({ accountId: PIN_ACCOUNT, status: 'failed', key: 'pub.err.pinterestBoardGone' });
    expect(state.pinterest.uploadPinterestVideo).not.toHaveBeenCalled();
    expect(keptCovers()).toEqual([]);
  });

  it('still sends a held Pin whose board could not be read at its time: the check spares an upload and never costs a Pin', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await publishTo(who, pinterestAccount, clip, forLater(), NOW);
    state.pinterest.readPinterestBoard.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'socket hang up' } });

    expect(await startScheduled(String(rows()[0]?.id), AT_ITS_TIME)).toMatchObject({ status: 'published' });
  });

  it('schedules nothing when the cover of a Pin for later cannot be kept: the Pin could not go without it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.db.failures['storage:upload'] = { code: '503', message: 'storage is away' };

    const later = await publishTo(who, pinterestAccount, clip, forLater(), NOW);

    expect(later).toEqual({ accountId: PIN_ACCOUNT, status: 'failed', key: 'pub.err.coverNotKept' });
    expect(rows()[0]).toMatchObject({ status: 'failed', error: 'pub.err.coverNotKept' });
    expect(keptCovers()).toEqual([]);
    expect(state.told).toEqual([['publish.failed', expect.anything(), 'error', { why: 'pub.err.coverNotKept' }]]);
  });

  it('pins nothing when a held Pin finds no cover at its time, and says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await publishTo(who, pinterestAccount, clip, forLater(), NOW);
    const id = String(rows()[0]?.id);
    delete state.db.objects[`covers/${ORG}/${id}.jpg`];

    expect(await startScheduled(id, AT_ITS_TIME)).toEqual({ accountId: PIN_ACCOUNT, status: 'failed', key: 'pub.err.pinterestCoverLost' });
    expect(state.pinterest.uploadPinterestVideo).not.toHaveBeenCalled();
  });

  it('waits for Pinterest’s limit with its cover, then pins it with that cover (ADR-158)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await publishTo(who, pinterestAccount, clip, forLater(), NOW);
    const id = String(rows()[0]?.id);
    state.pinterest.createPin.mockResolvedValueOnce({ ok: false, error: { kind: 'limit', detail: 'Too many requests' } });

    expect(await startScheduled(id, AT_ITS_TIME)).toEqual({ accountId: PIN_ACCOUNT, status: 'scheduled', key: 'pub.wait.limit' });
    expect(keptCovers()).toEqual([`covers/${ORG}/${id}.jpg`]);

    expect(await startScheduled(id, AT_ITS_TIME + 16 * 60_000)).toMatchObject({ status: 'published' });
    expect([...(state.pinterest.createPin.mock.calls[1]?.[0].cover ?? [])]).toEqual([...COVER]);
    expect(keptCovers()).toEqual([]);
  });

  it('makes no Pin of a video Pinterest could not process, and tells of it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.pinterest.awaitPinterestMedia.mockResolvedValue({ ok: true, value: 'failed' });

    const outcome = await publishTo(who, pinterestAccount, clip, delivery({ pinterest: pinChoices(), covers: withCover }), NOW);
    expect(outcome).toEqual({ accountId: PIN_ACCOUNT, status: 'failed', key: 'pub.err.rejected' });
    expect(state.pinterest.createPin).not.toHaveBeenCalled();
    expect(state.told).toEqual([['publish.refused', expect.stringContaining('did not process media'), 'error', { platform: 'pinterest', kind: 'processing' }]]);
  });

  it('lets a held Pin’s cover go when the Pin could not be made at its time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await publishTo(who, pinterestAccount, clip, forLater(), NOW);
    state.pinterest.awaitPinterestMedia.mockResolvedValue({ ok: true, value: 'processing' });

    expect(await startScheduled(String(rows()[0]?.id), AT_ITS_TIME)).toMatchObject({ status: 'failed', key: 'pub.err.pinterestSlow' });
    expect(keptCovers()).toEqual([]);
  });

  it('lets a held Pin’s cover go when the Pin is called off', async () => {
    await publishTo(who, pinterestAccount, clip, forLater(), NOW);

    expect(await cancelPublication(ORG, String(rows()[0]?.id), NOW)).toEqual({ runId: RUN });
    expect(rows()[0]).toMatchObject({ status: 'cancelled' });
    expect(keptCovers()).toEqual([]);
  });

  it('lets a held Pin’s cover go when its account’s sign-in has stopped working by its time: no send is left to do it', async () => {
    await publishTo(who, pinterestAccount, clip, forLater(), NOW);
    const account = (state.db.tables.publishing_accounts ?? []).find((row) => row.id === PIN_ACCOUNT);
    if (account) account.status = 'error';

    expect(await startScheduled(String(rows()[0]?.id), AT_ITS_TIME)).toMatchObject({ status: 'failed', key: 'pub.err.expired' });
    expect(state.pinterest.uploadPinterestVideo).not.toHaveBeenCalled();
    expect(keptCovers()).toEqual([]);
  });

  it('lets a held Pin’s cover go when its run no longer has the clip at its time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await publishTo(who, pinterestAccount, clip, forLater(), NOW);
    state.engine.askAboutRun.mockResolvedValue({
      ok: true,
      value: { status: 'succeeded', finishedAt: minutesFromNow(-30), error: null, progress: null, clips: [], dropped: [] },
    });

    expect(await startScheduled(String(rows()[0]?.id), AT_ITS_TIME)).toMatchObject({ status: 'failed', key: 'pub.err.clip' });
    expect(state.pinterest.uploadPinterestVideo).not.toHaveBeenCalled();
    expect(keptCovers()).toEqual([]);
  });

  it('lets a held Pin’s cover go when its kept choices no longer read at its time', async () => {
    await publishTo(who, pinterestAccount, clip, forLater(), NOW);
    const held = rows()[0];
    if (held) held.options = { pinterest: { title: 5 } };

    expect(await startScheduled(String(held?.id), AT_ITS_TIME)).toMatchObject({ status: 'failed', key: 'pub.err.noOptions' });
    expect(state.pinterest.uploadPinterestVideo).not.toHaveBeenCalled();
    expect(keptCovers()).toEqual([]);
  });

  it('refuses a clip that goes alone, on an automation’s timeline, before anything is claimed: Pinterest asks that a person chooses each Pin', async () => {
    const alone = await publishTo(who, pinterestAccount, clip, forLater({ alone: true }), NOW);

    expect(alone).toEqual({ accountId: PIN_ACCOUNT, status: 'failed', key: 'pub.err.pinterestAlone' });
    expect(rows()).toEqual([]);
    expect(keptCovers()).toEqual([]);
  });

  it('refuses a Pin without a cover before anything is claimed or sent', async () => {
    const bare = await publishTo(who, pinterestAccount, clip, delivery({ pinterest: pinChoices() }), NOW);
    expect(bare).toEqual({ accountId: PIN_ACCOUNT, status: 'failed', key: 'pub.err.pinterestCover' });
    expect(rows()).toEqual([]);
    expect(state.pinterest.uploadPinterestVideo).not.toHaveBeenCalled();
  });

  it('sends nothing for an account no board was chosen for', async () => {
    const outcome = await publishTo(who, pinterestAccount, clip, delivery({ pinterest: pinChoices({ boards: {} }), covers: withCover }), NOW);
    expect(outcome).toEqual({ accountId: PIN_ACCOUNT, status: 'failed', key: 'pub.err.pinterestBoard' });
    expect(state.pinterest.uploadPinterestVideo).not.toHaveBeenCalled();
  });

  it('makes no Pin while Pinterest is still processing the video at the end of the wait', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.pinterest.awaitPinterestMedia.mockResolvedValue({ ok: true, value: 'processing' });
    const outcome = await publishTo(who, pinterestAccount, clip, delivery({ pinterest: pinChoices(), covers: withCover }), NOW);
    expect(outcome).toEqual({ accountId: PIN_ACCOUNT, status: 'failed', key: 'pub.err.pinterestSlow' });
    expect(state.pinterest.createPin).not.toHaveBeenCalled();
  });
});

describe('a clip on Vimeo', () => {
  const vimeoDelivery = (overrides: Record<string, unknown> = {}) => delivery({ youtube: null, tiktok: null, vimeo: vimeoChoices(), ...overrides });
  const vimeoPublication = (overrides: Row = {}) => publication({ account_id: VIMEO_ACCOUNT, external_id: VIMEO_VIDEO, permalink: `https://vimeo.com/${VIMEO_VIDEO}`, ...overrides });

  describe('when Vimeo refuses a held video for a limit (ADR-158)', () => {
    const later = () => vimeoDelivery({ when: { mode: 'schedule', at: IN_AN_HOUR } });
    const minute = { ok: false, error: { kind: 'limit', detail: 'slow down', retryAt: NOW + 62 * 60_000 } };

    it('waits when Vimeo refused before it made the video', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      await publishTo(who, vimeoAccount, clip, later(), NOW);
      state.vimeo.createVimeoVideo.mockResolvedValueOnce(minute);

      expect(await startScheduled(String(rows()[0]?.id), NOW + 61 * 60_000)).toMatchObject({ status: 'scheduled', key: 'pub.wait.limit' });
    });

    it('is told at once when Vimeo refused the file of a video it had made: sent again, a second video would follow', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await publishTo(who, vimeoAccount, clip, later(), NOW);
      state.vimeo.sendVimeoBytes.mockResolvedValueOnce(minute);

      expect(await startScheduled(String(rows()[0]?.id), NOW + 61 * 60_000)).toMatchObject({ status: 'failed', key: 'pub.err.limit' });
      expect(state.vimeo.createVimeoVideo).toHaveBeenCalledTimes(1);
    });
  });

  it('goes up now with what was chosen, on the account’s lasting token, once its quota has room for the clip', async () => {
    const outcome = await publishTo(who, vimeoAccount, clip, vimeoDelivery(), NOW);

    expect(outcome).toEqual({ accountId: VIMEO_ACCOUNT, status: 'processing', key: null });
    expect(state.vimeo.readVimeoRoom).toHaveBeenCalledWith(VIMEO_ACCESS);
    expect(state.vimeo.createVimeoVideo).toHaveBeenCalledWith({
      token: VIMEO_ACCESS,
      size: 5,
      fields: { name: 'New in the shop', description: 'Fresh bread every morning.', view: 'anybody', comments: 'anybody', license: null },
    });
    expect(state.vimeo.sendVimeoBytes.mock.calls[0]?.[0]).toMatchObject({ uploadLink: VIMEO_UPLOAD, first: { length: 5 } });
    expect(rows()[0]).toMatchObject({
      status: 'processing',
      external_id: VIMEO_VIDEO,
      permalink: `https://vimeo.com/${VIMEO_VIDEO}`,
      caption: 'Fresh bread every morning.',
      options: { vimeo: vimeoChoices() },
    });
  });

  it('creates nothing on Vimeo when the account’s quota has no room for the clip', async () => {
    state.vimeo.readVimeoRoom.mockResolvedValue({ ok: true, value: { ...ROOM, quota: { ...ROOM.quota, periodic: { free: 3, unit: 'video_size' } } } });

    const outcome = await publishTo(who, vimeoAccount, clip, vimeoDelivery(), NOW);

    expect(outcome).toEqual({ accountId: VIMEO_ACCOUNT, status: 'failed', key: 'pub.err.quota' });
    expect(state.vimeo.createVimeoVideo).not.toHaveBeenCalled();
    expect(state.vimeo.sendVimeoBytes).not.toHaveBeenCalled();
  });

  it('opens no clip and creates nothing when an unlisted video is asked of a free plan', async () => {
    state.vimeo.readVimeoRoom.mockResolvedValue({ ok: true, value: { ...ROOM, views: ['anybody', 'nobody'] } });

    const outcome = await publishTo(who, vimeoAccount, clip, vimeoDelivery({ vimeo: vimeoChoices({ view: 'unlisted' }) }), NOW);

    expect(outcome).toEqual({ accountId: VIMEO_ACCOUNT, status: 'failed', key: 'pub.err.vimeoUnlisted' });
    expect(state.engine.askForClip).not.toHaveBeenCalled();
    expect(state.vimeo.createVimeoVideo).not.toHaveBeenCalled();
  });

  it('waits with the control plane for its time, then goes up with what was chosen, read again', async () => {
    const outcome = await publishTo(who, vimeoAccount, clip, vimeoDelivery({ when: { mode: 'schedule', at: IN_AN_HOUR }, vimeo: vimeoChoices({ view: 'unlisted' }) }), NOW);
    expect(outcome).toEqual({ accountId: VIMEO_ACCOUNT, status: 'scheduled', key: null });
    expect(state.vimeo.createVimeoVideo).not.toHaveBeenCalled();

    const sent = await startScheduled(String(rows()[0]?.id), NOW + 61 * 60_000);

    expect(sent).toMatchObject({ status: 'processing' });
    expect(state.vimeo.createVimeoVideo.mock.calls[0]?.[0].fields).toMatchObject({ view: 'unlisted' });
    expect(rows()[0]).toMatchObject({ status: 'processing', external_id: VIMEO_VIDEO });
  });

  it('writes Vimeo’s refusal on the row in our words, and marks an account whose token Vimeo no longer knows', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.vimeo.sendVimeoBytes.mockResolvedValue({ ok: false, error: { kind: 'expired', detail: 'You must provide a valid authenticated access token.' } });

    const outcome = await publishTo(who, vimeoAccount, clip, vimeoDelivery(), NOW);

    expect(outcome).toMatchObject({ status: 'failed', key: 'pub.err.expired' });
    expect(state.db.tables.publishing_accounts?.find((row) => row.id === VIMEO_ACCOUNT)).toMatchObject({ status: 'error' });
  });

  it('tells the window which privacy views the account’s plan allows, and marks a sign-in Vimeo no longer takes', async () => {
    state.vimeo.readVimeoRoom.mockResolvedValueOnce({ ok: true, value: { ...ROOM, views: ['anybody', 'nobody'] } });
    expect(await vimeoViewsOf(ORG, vimeoAccount)).toEqual(['anybody', 'nobody']);

    state.vimeo.readVimeoRoom.mockResolvedValueOnce({ ok: false, error: { kind: 'expired', detail: 'You must provide a valid authenticated access token.' } });
    expect(await vimeoViewsOf(ORG, vimeoAccount)).toBe('pub.err.expired');
    expect(state.db.tables.publishing_accounts?.find((row) => row.id === VIMEO_ACCOUNT)).toMatchObject({ status: 'error' });
  });

  it('writes a video up once Vimeo has it available, leaving one still on its way as it is, at most once a minute', async () => {
    state.db.tables.publications = [vimeoPublication()];
    state.vimeo.vimeoProgress.mockResolvedValueOnce({ ok: true, value: { state: 'processing', link: `https://vimeo.com/${VIMEO_VIDEO}`, reason: null } });
    await advancePublication(ORG, held(vimeoPublication()), NOW);
    expect(rows()[0]).toMatchObject({ status: 'processing' });

    const fresh = { ...rows()[0], updated_at: minutesFromNow(-0.5) };
    state.db.tables.publications = [fresh];
    await advancePublication(ORG, held(fresh), NOW);
    expect(state.vimeo.vimeoProgress).toHaveBeenCalledTimes(1);

    const asked = { ...rows()[0], updated_at: minutesFromNow(-5) };
    state.db.tables.publications = [asked];
    state.vimeo.vimeoProgress.mockResolvedValueOnce({ ok: true, value: { state: 'published', link: `https://vimeo.com/${VIMEO_VIDEO}`, reason: null } });
    await advancePublication(ORG, held(asked), NOW + 2 * 60_000);

    expect(state.vimeo.vimeoProgress).toHaveBeenLastCalledWith(VIMEO_ACCESS, VIMEO_VIDEO);
    expect(rows()[0]).toMatchObject({ status: 'published', permalink: `https://vimeo.com/${VIMEO_VIDEO}` });
  });

  it('gives a video its cover at the moment chosen once Vimeo has it available, after writing it up (ADR-157)', async () => {
    const withMoment = vimeoPublication({ options: { vimeo: vimeoChoices({ coverAtMs: 12_400 }) } });
    state.db.tables.publications = [withMoment];
    state.vimeo.vimeoProgress.mockResolvedValueOnce({ ok: true, value: { state: 'published', link: `https://vimeo.com/${VIMEO_VIDEO}`, reason: null } });

    await advancePublication(ORG, held(withMoment), NOW);

    expect(rows()[0]).toMatchObject({ status: 'published' });
    expect(state.vimeo.setVimeoThumbnail).toHaveBeenCalledWith(VIMEO_ACCESS, VIMEO_VIDEO, 12_400);
    expect(state.vimeo.setVimeoThumbnail.mock.invocationCallOrder[0]).toBeGreaterThan(state.vimeo.vimeoProgress.mock.invocationCallOrder[0] ?? 0);
  });

  it('leaves Vimeo’s own cover when no moment was chosen, and for a video still on its way', async () => {
    state.db.tables.publications = [vimeoPublication({ options: { vimeo: vimeoChoices() } })];
    state.vimeo.vimeoProgress.mockResolvedValueOnce({ ok: true, value: { state: 'published', link: null, reason: null } });
    await advancePublication(ORG, held(rows()[0] ?? {}), NOW);
    const later = vimeoPublication({ options: { vimeo: vimeoChoices({ coverAtMs: 5000 }) } });
    state.db.tables.publications = [later];
    state.vimeo.vimeoProgress.mockResolvedValueOnce({ ok: true, value: { state: 'processing', link: null, reason: null } });
    await advancePublication(ORG, held(later), NOW);

    expect(state.vimeo.setVimeoThumbnail).not.toHaveBeenCalled();
  });

  it('sets no cover while the video’s row could not be written up, since the next minute asks about it again', async () => {
    const withMoment = vimeoPublication({ options: { vimeo: vimeoChoices({ coverAtMs: 12_400 }) } });
    state.db.tables.publications = [withMoment];
    // the claim goes through; the write-up after it does not
    state.db.beforeWrite = () => {
      state.db.failures['publications:update'] = { code: '08006', message: 'connection failure' };
    };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.vimeo.vimeoProgress.mockResolvedValueOnce({ ok: true, value: { state: 'published', link: null, reason: null } });

    await advancePublication(ORG, held(withMoment), NOW);

    expect(state.vimeo.vimeoProgress).toHaveBeenCalledTimes(1);
    expect(rows()[0]).toMatchObject({ status: 'processing' });
    expect(state.vimeo.setVimeoThumbnail).not.toHaveBeenCalled();
  });

  it('never fails a video over its cover: written up all the same, and why is told', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const withMoment = vimeoPublication({ options: { vimeo: vimeoChoices({ coverAtMs: 12_400 }) } });
    state.db.tables.publications = [withMoment];
    state.vimeo.vimeoProgress.mockResolvedValueOnce({ ok: true, value: { state: 'published', link: null, reason: null } });
    state.vimeo.setVimeoThumbnail.mockResolvedValueOnce({ ok: false, error: { kind: 'permission', detail: 'You do not have permission to do this.' } });

    await advancePublication(ORG, held(withMoment), NOW);

    expect(rows()[0]).toMatchObject({ status: 'published' });
    expect(state.told).toEqual([['publish.cover', expect.stringContaining(`cover of Vimeo video ${VIMEO_VIDEO}`), 'warning', { platform: 'vimeo', kind: 'permission' }]]);
  });

  it('fails a video Vimeo could not take in our words, its quota apart, its status in the server’s log', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.db.tables.publications = [vimeoPublication()];
    state.vimeo.vimeoProgress.mockResolvedValueOnce({ ok: true, value: { state: 'failed', link: null, reason: 'transcoding_error' } });
    await advancePublication(ORG, held(vimeoPublication()), NOW);
    expect(rows()[0]).toMatchObject({ status: 'failed', error: 'pub.err.rejected' });
    expect(logged.mock.calls.flat().join(' ')).toContain('transcoding_error');

    state.db.tables.publications = [vimeoPublication()];
    state.vimeo.vimeoProgress.mockResolvedValueOnce({ ok: true, value: { state: 'quota', link: null, reason: 'quota_exceeded' } });
    await advancePublication(ORG, held(vimeoPublication()), NOW);
    expect(rows()[0]).toMatchObject({ status: 'failed', error: 'pub.err.quota' });
  });
});

describe('a clip whose last send was cut off half way (W-90)', () => {
  beforeEach(() => {
    state.db.tables.publications = [publication({ status: 'failed', error: 'pub.err.cutOff', external_id: null })];
  });

  it('goes again for a person, in its own row', async () => {
    expect(await publishTo(who, youtubeAccount, clip, delivery(), NOW)).toMatchObject({ status: 'processing', key: null });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ id: PUBLICATION, status: 'processing', error: null });
  });

  it('is left by an automation’s timeline: it may be up, and nobody has looked', async () => {
    expect(await publishTo(who, youtubeAccount, clip, delivery({ alone: true }), NOW)).toEqual({ accountId: CHANNEL, status: 'failed', key: 'pub.err.already' });
    expect(state.youtube.uploadYouTubeVideo).not.toHaveBeenCalled();
    expect(rows()[0]).toMatchObject({ status: 'failed', error: 'pub.err.cutOff' });
  });

  it('goes again on that timeline when it failed any other way', async () => {
    Object.assign(rows()[0] ?? {}, { error: 'pub.err.unreachable' });
    expect(await publishTo(who, youtubeAccount, clip, delivery({ alone: true }), NOW)).toMatchObject({ status: 'processing', key: null });
  });
});
