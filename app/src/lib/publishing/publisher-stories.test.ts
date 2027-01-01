import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

import type { ReachableAccount } from './accounts';
import type { InFlight } from './publications';
import type { Publish } from './publisher';

/**
 * StoryX through the publisher's own interface: an in-memory Supabase records every row, and the engine's doors and
 * Meta's calls are stubbed (`lib/meta/stories.test.ts` tests those against a fake Meta). What each promise here keeps:
 * a stories run's clip goes up as a story, never as a Reel, with what was chosen; it is kept as a story, so whoever
 * reads its row later sends it, asks about it and calls it off as one; a story for later waits with the control
 * plane on both platforms, since neither API schedules one; a clip longer than a story takes is not sent; and a
 * platform that publishes no story is refused before anything is claimed.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const CONN = '22222222-2222-4222-8222-222222222222';
const RUN = '77777777-7777-4777-8777-777777777777';
const PAGE = 'a0000000-0000-4000-8000-000000000001';
const INSTAGRAM = 'a0000000-0000-4000-8000-000000000002';
const CHANNEL = 'a0000000-0000-4000-8000-000000000003';

/** Test values kept in constants whose names say what they stand for (ISSUES ME-118). */
const APP_KEY = 'app-key-for-tests';
const PAGE_ACCESS = 'page-access';
const SEALED_WEBHOOK = 'sealed(webhook words)';

const NOW = Date.parse('2026-11-27T18:30:00.000Z');
const minutesFromNow = (minutes: number): string => new Date(NOW + minutes * 60_000).toISOString();

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  engine: { askAboutRun: vi.fn(), askForClip: vi.fn() },
  stories: { publishPageStory: vi.fn(), startInstagramStory: vi.fn() },
  reels: {
    publishPageReel: vi.fn(),
    startInstagramReel: vi.fn(),
    pageReelProgress: vi.fn(),
    instagramContainerStatus: vi.fn(),
    publishInstagramContainer: vi.fn(),
    instagramPermalink: vi.fn(),
    deleteReel: vi.fn(),
  },
}));

vi.mock('@/lib/live/publish', () => ({ publishLive: async () => undefined }));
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
vi.mock('@/lib/meta/stories', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/meta/stories')>()),
  ...state.stories,
}));
vi.mock('@/lib/meta/reels', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/meta/reels')>()),
  ...state.reels,
}));

const { advancePublication, cancelPublication, publishFrom, startScheduled } = await import('./publisher');
const { STORY_CHANNELS } = await import('./channels');
const { STORY_PLATFORMS } = await import('@/lib/templates/content-repost/stories');

const who = { orgId: ORG, userId: 'u-1' };
/** One send, as a door makes it: off the run's own engine, under whatever lease that takes (none here, ADR-199). */
const publishTo = (from: typeof who, ...sent: Parameters<Publish>) => publishFrom({ ...from, connectionId: CONN }, (publish) => publish(...sent));
const reachable = (id: string, platform: ReachableAccount['platform'], externalId: string): ReachableAccount => ({
  id,
  platform,
  externalId,
  name: 'Corner Shop',
  handle: null,
  token: PAGE_ACCESS,
  parentId: null,
});
const pageAccount = reachable(PAGE, 'facebook', '1234');
const instagramAccount = reachable(INSTAGRAM, 'instagram', '17841');
const youtubeAccount = reachable(CHANNEL, 'youtube', 'UCabcdefghijklmnopqrstuv');

const clip = (seconds: number | null = 30) => ({ door: { baseUrl: 'https://n8n.shop.example.com', runKey: 'run-key' }, engineRunId: '16', n: 1, reportedBytes: 5, seconds });

const delivery = (overrides: Row = {}) => ({
  runId: RUN,
  when: { mode: 'now' as const },
  alone: false,
  facebook: null,
  instagram: null,
  youtube: null,
  tiktok: null,
  snapchat: null,
  x: null,
  pinterest: null,
  vimeo: null,
  covers: { main: null, versions: [], pinterest: null },
  stories: { facebook: { aiLabel: true }, instagram: { aiLabel: false } },
  ...overrides,
});

const accountRow = (id: string, platform: string, externalId: string): Row => ({
  id,
  org_id: ORG,
  platform,
  external_id: externalId,
  name: 'Corner Shop',
  handle: null,
  parent_id: null,
  token_ciphertext: `sealed(${PAGE_ACCESS})`,
  token_expires_at: null,
  status: 'connected',
  last_error: null,
  connected_by: 'u-1',
  connected_at: '2026-11-13T09:00:00.000Z',
  updated_at: '2026-11-13T09:00:00.000Z',
});

const publications = (): Row[] => state.db.tables.publications ?? [];
const inFlight = (row: Row): InFlight => row as unknown as InFlight;

beforeEach(() => {
  vi.stubEnv('META_APP_ID', '123456789');
  vi.stubEnv('META_APP_SECRET', APP_KEY);
  state.db = fakeDatabase();
  state.db.user = null;
  state.db.tables.engine_connections = [
    { id: CONN, org_id: ORG, engine: 'n8n', base_url: 'https://n8n.shop.example.com', webhook_secret_ciphertext: SEALED_WEBHOOK, status: 'connected' },
  ];
  state.db.tables.workflow_runs = [{ id: RUN, org_id: ORG, connection_id: CONN, engine_run_id: '16', status: 'succeeded' }];
  state.db.tables.publishing_accounts = [accountRow(PAGE, 'facebook', '1234'), accountRow(INSTAGRAM, 'instagram', '17841')];
  state.db.tables.publications = [];
  for (const fn of [...Object.values(state.engine), ...Object.values(state.stories), ...Object.values(state.reels)]) fn.mockReset();
  state.engine.askAboutRun.mockResolvedValue({
    ok: true,
    value: { status: 'succeeded', finishedAt: '2026-11-27T18:00:00.000Z', error: null, progress: null, clips: [{ n: 1, seconds: 30, bytes: 5, checks: [] }], dropped: [], format: 'stories' },
  });
  state.engine.askForClip.mockImplementation(async () => ({
    ok: true,
    value: {
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3, 4, 5]));
          controller.close();
        },
      }),
      length: 5,
    },
  }));
  state.stories.publishPageStory.mockResolvedValue({ ok: true, value: { videoId: '555', postId: '9876' } });
  state.stories.startInstagramStory.mockResolvedValue({ ok: true, value: { containerId: '9001', refused: [], delivered: true } });
});

describe('a stories run’s clip, published (StoryX)', () => {
  it('goes up as a Page story with what was chosen, kept as a story, and is written up once its video is up', async () => {
    const outcome = await publishTo(who, pageAccount, clip(), delivery(), NOW);
    expect(outcome).toEqual({ accountId: PAGE, status: 'processing', key: null });
    expect(state.stories.publishPageStory).toHaveBeenCalledWith(expect.objectContaining({ pageId: '1234', aiLabel: true }));
    expect(state.reels.publishPageReel).not.toHaveBeenCalled();
    const [row] = publications();
    expect(row).toMatchObject({ account_id: PAGE, status: 'processing', external_id: '555', options: { story: { aiLabel: true } } });

    state.reels.pageReelProgress.mockResolvedValue({ ok: true, value: { state: 'published', permalink: 'https://www.facebook.com/stories/555/', reason: null } });
    await advancePublication(ORG, inFlight(row!), NOW);
    expect(publications()[0]).toMatchObject({ status: 'published', permalink: 'https://www.facebook.com/stories/555/' });
  });

  it('goes up as an Instagram story container, published once Meta has processed it', async () => {
    expect(await publishTo(who, instagramAccount, clip(), delivery(), NOW)).toEqual({ accountId: INSTAGRAM, status: 'processing', key: null });
    expect(state.stories.startInstagramStory).toHaveBeenCalledWith(expect.objectContaining({ instagramId: '17841', aiLabel: false }));
    expect(state.reels.startInstagramReel).not.toHaveBeenCalled();
    const [row] = publications();
    expect(row).toMatchObject({ status: 'processing', container_id: '9001', options: { story: { aiLabel: false } } });

    state.reels.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'FINISHED', detail: null } });
    state.reels.publishInstagramContainer.mockResolvedValue({ ok: true, value: { mediaId: '1790' } });
    state.reels.instagramPermalink.mockResolvedValue({ ok: true, value: 'https://www.instagram.com/stories/cornershop/1790/' });
    // Meta asks for a container's status once a minute: the row was last touched five minutes ago
    row!.updated_at = minutesFromNow(-5);
    await advancePublication(ORG, inFlight({ ...row! }), NOW);
    expect(publications()[0]).toMatchObject({ status: 'published', external_id: '1790' });
  });

  it('says at once that Instagram refused its file, and is not left as being prepared for a day (BUG-32)', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const refusal = { kind: 'rejected', status: 400, code: null, detail: 'ProcessingFailedError: Request processing failed' };
    state.stories.startInstagramStory.mockResolvedValue({ ok: true, value: { containerId: '9002', refused: [{ containerId: '9001', error: refusal }, { containerId: '9002', error: refusal }], delivered: false } });
    state.reels.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'IN_PROGRESS', detail: null } });
    expect(await publishTo(who, instagramAccount, clip(), delivery(), NOW)).toEqual({ accountId: INSTAGRAM, status: 'failed', key: 'pub.err.rejected' });
    expect(publications()).toEqual([expect.objectContaining({ status: 'failed', error: 'pub.err.rejected' })]);
    log.mockRestore();
  });

  it('is published once when Meta’s answer to its publishing is lost', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await publishTo(who, instagramAccount, clip(), delivery(), NOW);
    const [row] = publications();
    row!.updated_at = minutesFromNow(-5);
    state.reels.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'FINISHED', detail: null } });
    state.reels.publishInstagramContainer.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } });
    await advancePublication(ORG, inFlight({ ...row! }), NOW);
    expect(publications()[0]).toMatchObject({ status: 'processing', error: null });

    publications()[0]!.updated_at = minutesFromNow(-5);
    state.reels.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'PUBLISHED', detail: null } });
    await advancePublication(ORG, inFlight({ ...publications()[0]! }), NOW);
    expect(publications()[0]).toMatchObject({ status: 'published', permalink: null });
    expect(state.reels.publishInstagramContainer).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it('waits with the control plane when it is for later, on both platforms, and goes out at its time as a story', async () => {
    const later = { mode: 'schedule' as const, at: minutesFromNow(60) };
    expect(await publishTo(who, pageAccount, clip(), delivery({ when: later }), NOW)).toEqual({ accountId: PAGE, status: 'scheduled', key: null });
    expect(await publishTo(who, instagramAccount, clip(), delivery({ when: later }), NOW)).toEqual({ accountId: INSTAGRAM, status: 'scheduled', key: null });
    expect(state.stories.publishPageStory).not.toHaveBeenCalled();
    expect(publications().map((row) => [row.status, row.options])).toEqual([
      ['scheduled', { story: { aiLabel: true } }],
      ['scheduled', { story: { aiLabel: false } }],
    ]);

    const page = publications().find((row) => row.account_id === PAGE)!;
    const sent = await startScheduled(page.id as string, NOW + 61 * 60_000);
    expect(sent).toMatchObject({ accountId: PAGE, status: 'processing' });
    expect(state.stories.publishPageStory).toHaveBeenCalledWith(expect.objectContaining({ pageId: '1234', aiLabel: true }));
    expect(state.reels.publishPageReel).not.toHaveBeenCalled();
  });

  it('is called off while it waits without anything taken down at Meta', async () => {
    await publishTo(who, pageAccount, clip(), delivery({ when: { mode: 'schedule', at: minutesFromNow(60) } }), NOW);
    const [row] = publications();
    expect(await cancelPublication(ORG, row!.id as string, NOW)).toEqual({ runId: RUN });
    expect(publications()[0]).toMatchObject({ status: 'cancelled' });
    expect(state.reels.deleteReel).not.toHaveBeenCalled();
  });

  it('is not sent when it runs longer than a story takes, or its length is unknown, and says so in a story’s words', async () => {
    for (const seconds of [61, 2, null]) {
      expect(await publishTo(who, pageAccount, clip(seconds), delivery(), NOW)).toEqual({ accountId: PAGE, status: 'failed', key: 'pub.err.storyLength' });
    }
    expect(publications()).toEqual([]);
    expect(state.stories.publishPageStory).not.toHaveBeenCalled();
  });

  it('is refused for a platform that publishes no story, before anything is claimed', async () => {
    expect(await publishTo(who, youtubeAccount, clip(), delivery(), NOW)).toEqual({ accountId: CHANNEL, status: 'failed', key: 'pub.err.noStories' });
    expect(publications()).toEqual([]);
  });

  it('goes to the platforms "Customise" offers stories on, and those alone', () => {
    expect(Object.keys(STORY_CHANNELS).sort()).toEqual([...STORY_PLATFORMS].sort());
  });

  it('is refused for a platform whose story nobody chose', async () => {
    const outcome = await publishTo(who, instagramAccount, clip(), delivery({ stories: { facebook: { aiLabel: false }, instagram: null } }), NOW);
    expect(outcome).toEqual({ accountId: INSTAGRAM, status: 'failed', key: 'pub.err.noOptions' });
    expect(publications()).toEqual([]);
  });
});
