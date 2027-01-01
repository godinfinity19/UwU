import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import type { MemberRole } from '@/lib/org/types';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';
import { serverLog } from '@/test/server-log';
import { leasesTaken, runOnOurServer } from '@/test/start-journal';

/**
 * Publishing a clip at its boundary (ADR-108): an in-memory Supabase records every query with its filters, and the
 * engine's doors and Meta's calls are stubbed (`lib/meta/*.test.ts` tests those against a fake Meta). Each test is
 * a promise the actions make: the role is checked before anything happens, a clip reaches an account once, a Page
 * Reel is never sent a clip it would refuse, another organisation's account cannot be reached, a sign-in Meta no
 * longer accepts is marked, Instagram is asked no more than once a minute, and no token reaches a page.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const CONN = '22222222-2222-4222-8222-222222222222';
const INSTALL = '66666666-6666-4666-8666-666666666666';
const RUN = '77777777-7777-4777-8777-777777777777';
const PAGE = 'a0000000-0000-4000-8000-000000000001';
const INSTAGRAM = 'a0000000-0000-4000-8000-000000000002';
const FOREIGN = 'a0000000-0000-4000-8000-000000000009';
const IN_FLIGHT = 'b0000000-0000-4000-8000-000000000001';

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  role: 'owner' as MemberRole,
  engine: { askAboutRun: vi.fn(), askForClip: vi.fn() },
  /** what the organisation's open pages were told (`publishLive`) */
  live: vi.fn(),
  meta: {
    publishPageReel: vi.fn(),
    startInstagramReel: vi.fn(),
    pageReelProgress: vi.fn(),
    instagramContainerStatus: vi.fn(),
    publishInstagramContainer: vi.fn(),
    instagramPermalink: vi.fn(),
    deleteReel: vi.fn(),
    reelPermalink: vi.fn(),
  },
  pageVideos: { publishPageVideo: vi.fn(), pageVideoProgress: vi.fn() },
  covers: { setReelCover: vi.fn() },
  tests: { createAbTest: vi.fn(), readAbTest: vi.fn() },
  stories: { publishPageStory: vi.fn(), startInstagramStory: vi.fn() },
  pinterest: { listPinterestBoards: vi.fn() },
  /** the address Meta fetches a clip no request may carry from (ADR-172) */
  clipAddress: vi.fn(async (subject: { n: number }) => `https://dashboard.example.com/api/clip-fetch/clip-${subject.n}.mp4?t=a-ticket`),
  /** what the error tracker was told, each as where, line, level and tags */
  told: [] as unknown[][],
}));

vi.mock('@/lib/observability/server', async (importOriginal) =>
  (await import('@/test/server-log')).reporterHeard(importOriginal, (told) => state.told.push(told)),
);

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('@/lib/publishing/clip-address', () => ({ clipAddress: state.clipAddress }));
vi.mock('@/lib/live/publish', () => ({ publishLive: async (...told: unknown[]) => state.live(...told) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }));
vi.mock('@/lib/locale-server', () => ({ readLocale: async () => 'en' }));
vi.mock('@/lib/net/safe-url', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/safe-url')>()),
  assertPublicHttpUrl: async () => ({ ok: true }),
}));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1'),
}));
vi.mock('@/lib/env', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/env')>()),
  metaSettings: () => ({ ok: true, appId: '123456789', appSecret: 'app-secret', loginConfigId: null }),
}));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  askAboutRun: state.engine.askAboutRun,
  askForClip: state.engine.askForClip,
}));
vi.mock('@/lib/meta/reels', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/meta/reels')>()),
  ...state.meta,
}));
vi.mock('@/lib/meta/page-videos', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/meta/page-videos')>()),
  ...state.pageVideos,
}));
vi.mock('@/lib/meta/covers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/meta/covers')>()),
  ...state.covers,
}));
vi.mock('@/lib/meta/ab-tests', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/meta/ab-tests')>()),
  ...state.tests,
}));
vi.mock('@/lib/meta/stories', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/meta/stories')>()),
  ...state.stories,
}));
vi.mock('@/lib/pinterest/posting', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/pinterest/posting')>()),
  ...state.pinterest,
}));

const { advancePublications, cancelPublication, publishClip, readDestinations, readPublishing, readWindowFacts, setAsideDraft } = await import('./publish-actions');

/** What a person chose for a Page Reel, all left as it was but the words. */
const facebookOptions = (description: string) => ({
  title: '',
  description,
  hashtags: [] as string[],
  countries: [] as string[],
  minAge: null,
  aiLabel: false,
  draft: false,
  cover: false,
  abTest: null as null | { goal: string; minutes: number; versions: { title: string; description: string }[] },
});

/** What a person chose for an Instagram Reel, all left as it was but the words. */
const instagramOptions = (caption: string) => ({
  caption,
  hashtags: [] as string[],
  shareToFeed: true,
  collaborators: [] as string[],
  peopleTags: [] as string[],
  coverAtMs: null as number | null,
  audioName: '',
  trial: 'off',
  aiLabel: false,
});

/** A request as the window sends it: one clip, the accounts, now, and each platform's fields with the words. */
const request = (input: { clip: number; accountIds: string[]; caption: string }) => ({
  runId: RUN,
  clip: input.clip,
  accountIds: input.accountIds,
  when: { mode: 'now' } as { mode: 'now' } | { mode: 'schedule'; at: string },
  facebook: facebookOptions(input.caption),
  instagram: instagramOptions(input.caption),
});

const connection: Row = {
  id: CONN,
  org_id: ORG,
  engine: 'n8n',
  base_url: 'https://n8n.shop.example.com',
  api_key_ciphertext: 'sealed(engine key)',
  webhook_secret_ciphertext: 'sealed(webhook secret)',
  status: 'connected',
};

const progress = {
  seq: 9,
  stages: [
    { id: 'fetch-info', expected: 20, state: 'done', elapsed: 11 },
    { id: 'pick', expected: 2, state: 'done', elapsed: 2 },
    { id: 'store', expected: 3, state: 'done', elapsed: 3 },
  ],
  receivedAt: '2026-11-13T10:00:30.000Z',
  floor: 1,
};

const account = (overrides: Row = {}): Row => ({
  id: PAGE,
  org_id: ORG,
  platform: 'facebook',
  external_id: '1234',
  name: 'Corner Shop',
  handle: null,
  parent_id: null,
  token_ciphertext: 'sealed(page-token)',
  token_expires_at: null,
  status: 'connected',
  last_error: null,
  connected_by: 'u-1',
  connected_at: '2026-11-13T09:00:00.000Z',
  updated_at: '2026-11-13T09:00:00.000Z',
  ...overrides,
});

const clipStream = () => ({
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
});

const publication = (overrides: Row = {}): Row => ({
  id: IN_FLIGHT,
  org_id: ORG,
  account_id: INSTAGRAM,
  run_id: RUN,
  clip_number: 1,
  status: 'processing',
  external_id: null,
  container_id: '9001',
  ab_test_id: null,
  permalink: null,
  caption: '',
  // a row as the table holds it since 0023: a column it has is null, never missing
  options: {},
  scheduled_for: null,
  error: null,
  created_at: '2026-11-13T10:00:00.000Z',
  updated_at: new Date(Date.now() - 5 * 60_000).toISOString(),
  published_at: null,
  ...overrides,
});

/** Every query an action made: a write carries the caller's organization, every other query filters on it. */
function expectEveryQueryScoped(): void {
  expect(state.db.queries.length).toBeGreaterThan(0);
  for (const query of state.db.queries) {
    if (query.op === 'insert') expect((query.values as Row).org_id, query.table).toBe(ORG);
    else expect(query.filters, `${query.op} ${query.table}`).toContainEqual(['org_id', 'eq', ORG]);
  }
}

const rowsOf = (table: string) => state.db.tables[table] ?? [];

beforeEach(() => {
  _clearRateLimits();
  state.told = [];
  state.db = fakeDatabase();
  state.db.tables.engine_connections = [connection];
  state.db.tables.workflow_installs = [{ id: INSTALL, org_id: ORG, connection_id: CONN, template_id: 'content-repost', status: 'active' }];
  state.db.tables.workflow_runs = [
    { id: RUN, org_id: ORG, connection_id: CONN, install_id: INSTALL, engine_run_id: '16', engine_workflow_id: 'uwuContentRepost', status: 'succeeded', progress },
  ];
  state.db.tables.publishing_accounts = [
    account(),
    account({ id: INSTAGRAM, platform: 'instagram', external_id: '17841', name: 'cornershop', handle: 'cornershop', parent_id: PAGE }),
    account({ id: FOREIGN, org_id: OTHER_ORG, external_id: '5678', name: 'Someone else', token_ciphertext: 'sealed(their-token)' }),
  ];
  state.db.tables.publications = [];
  state.db.unique = { publications: ['account_id', 'run_id', 'clip_number'] };
  state.role = 'owner';
  state.live.mockReset();
  for (const fn of [
    ...Object.values(state.engine),
    ...Object.values(state.meta),
    ...Object.values(state.pageVideos),
    ...Object.values(state.covers),
    ...Object.values(state.tests),
    ...Object.values(state.stories),
  ]) {
    fn.mockReset();
  }
  state.pageVideos.publishPageVideo.mockResolvedValue({ ok: true, value: { videoId: '888' } });
  state.covers.setReelCover.mockResolvedValue({ ok: true, value: undefined });
  state.tests.createAbTest.mockResolvedValue({ ok: true, value: { id: '777' } });
  state.meta.deleteReel.mockResolvedValue({ ok: true, value: undefined });
  state.engine.askAboutRun.mockResolvedValue({
    ok: true,
    value: {
      status: 'succeeded',
      finishedAt: '2026-11-13T10:15:00.000Z',
      error: null,
      progress: null,
      clips: [
        { n: 1, seconds: 61.5, bytes: 5, checks: [] },
        { n: 2, seconds: 120, bytes: 5, checks: [] },
      ],
      dropped: [],
    },
  });
  state.engine.askForClip.mockImplementation(async () => clipStream());
  state.meta.publishPageReel.mockResolvedValue({ ok: true, value: { videoId: '555' } });
  state.meta.startInstagramReel.mockResolvedValue({ ok: true, value: { containerId: '9001', refused: [], delivered: true } });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('publishClip, for a stories run (StoryX)', () => {
  /** The run as `startFromVideo` kept a stories run, and the engine's answer: a thirty-second story, said to be one or not. */
  const storiesRun = (made: 'stories' | null = 'stories') => {
    const [run] = rowsOf('workflow_runs');
    state.db.tables.workflow_runs = [
      { ...run, request: { v: 1, source: 'youtube', videoId: 'dQw4w9WgXcQ', title: null, channel: null, quality: 'max', format: 'stories', style: 'highlights', count: 8, destinations: [] } },
    ];
    state.engine.askAboutRun.mockResolvedValue({
      ok: true,
      value: { status: 'succeeded', finishedAt: '2026-11-27T10:15:00.000Z', error: null, progress: null, clips: [{ n: 1, seconds: 30, bytes: 5, checks: [] }], dropped: [], ...(made ? { format: made } : {}) },
    });
  };
  const storyRequest = (stories: unknown) => ({ ...request({ clip: 1, accountIds: [PAGE, INSTAGRAM], caption: 'hello' }), stories });

  beforeEach(() => {
    state.stories.publishPageStory.mockResolvedValue({ ok: true, value: { videoId: '555', postId: '9876' } });
    state.stories.startInstagramStory.mockResolvedValue({ ok: true, value: { containerId: '9001', refused: [], delivered: true } });
  });

  it('sends its clip as a story to each account chosen, never as a Reel', async () => {
    storiesRun();
    const res = await publishClip(storyRequest({ facebook: { aiLabel: true }, instagram: { aiLabel: false } }));
    expect(res).toEqual({
      ok: true,
      value: { outcomes: [{ accountId: PAGE, status: 'processing', key: null }, { accountId: INSTAGRAM, status: 'processing', key: null }] },
    });
    expect(state.stories.publishPageStory).toHaveBeenCalledWith(expect.objectContaining({ pageId: '1234', aiLabel: true }));
    expect(state.stories.startInstagramStory).toHaveBeenCalledWith(expect.objectContaining({ instagramId: '17841', aiLabel: false }));
    expect(state.meta.publishPageReel).not.toHaveBeenCalled();
    expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
    expectEveryQueryScoped();
  });

  it('sends nothing when the window sent no story for it', async () => {
    storiesRun();
    expect(await publishClip(storyRequest(null))).toMatchObject({ ok: false, key: 'pub.err.noOptions' });
    expect(rowsOf('publications')).toEqual([]);
  });

  it('sends nothing when its server made clips and not stories', async () => {
    storiesRun(null);
    expect(await publishClip(storyRequest({ facebook: { aiLabel: false }, instagram: null }))).toMatchObject({ ok: false, key: 'clips.why.bad-format' });
    expect(state.stories.publishPageStory).not.toHaveBeenCalled();
    expect(state.meta.publishPageReel).not.toHaveBeenCalled();
  });

  it('sends a clips run’s clip as a Reel even when a story came with it', async () => {
    const res = await publishClip({ ...request({ clip: 1, accountIds: [PAGE], caption: 'hello' }), stories: { facebook: { aiLabel: true }, instagram: null } });
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: PAGE, status: 'processing', key: null }] } });
    expect(state.meta.publishPageReel).toHaveBeenCalled();
    expect(state.stories.publishPageStory).not.toHaveBeenCalled();
  });
});

describe('publishClip', () => {
  it('lets no viewer publish, and reads or sends nothing for one', async () => {
    state.role = 'viewer';
    const res = await publishClip(request({clip: 1, accountIds: [PAGE], caption: 'hello' }));
    expect(res).toMatchObject({ ok: false, key: 'err.forbidden' });
    expect(state.db.queries).toHaveLength(0);
    expect(state.meta.publishPageReel).not.toHaveBeenCalled();
  });

  it('sends the clip to the Page with the Page’s own token and the words, and keeps its row on its way', async () => {
    const res = await publishClip(request({clip: 1, accountIds: [PAGE], caption: 'hello' }));
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: PAGE, status: 'processing', key: null }] } });
    const sent = state.meta.publishPageReel.mock.calls[0]?.[0];
    expect(sent).toMatchObject({ pageId: '1234', auth: { token: 'page-token', appSecret: 'app-secret' }, description: 'hello', state: 'PUBLISHED' });
    expect(sent.source).toMatchObject({ kind: 'bytes', clip: { length: 5 } });
    expect(rowsOf('publications')).toEqual([expect.objectContaining({ account_id: PAGE, clip_number: 1, status: 'processing', external_id: '555', caption: 'hello' })]);
    expectEveryQueryScoped();
  });

  it('sends a clip the engine streamed without a declared length, with the size the run reported (BUG-30)', async () => {
    // an n8n 2.x engine streams a file from its binary store with no Content-Length (Respond to Webhook, binary)
    state.engine.askForClip.mockImplementation(async () => ({ ok: true, value: { body: clipStream().value.body, length: null } }));
    const res = await publishClip(request({clip: 1, accountIds: [PAGE], caption: 'hello' }));
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: PAGE, status: 'processing', key: null }] } });
    expect(state.meta.publishPageReel.mock.calls[0]?.[0].source.clip.length).toBe(5);
  });

  it('keeps the length the engine declared over the size the run reported', async () => {
    state.engine.askAboutRun.mockResolvedValue({
      ok: true,
      value: { status: 'succeeded', finishedAt: '2026-11-13T10:15:00.000Z', error: null, progress: null, clips: [{ n: 1, seconds: 61.5, bytes: 999, checks: [] }], dropped: [] },
    });
    await publishClip(request({clip: 1, accountIds: [PAGE], caption: 'hello' }));
    expect(state.meta.publishPageReel.mock.calls[0]?.[0].source.clip.length).toBe(5);
  });

  it('sends nothing when neither the engine nor the run says how long the clip is, and says why in the server’s log', async () => {
    const logged = serverLog();
    state.engine.askAboutRun.mockResolvedValue({
      ok: true,
      value: { status: 'succeeded', finishedAt: '2026-11-13T10:15:00.000Z', error: null, progress: null, clips: [{ n: 1, seconds: 61.5, bytes: 0, checks: [] }], dropped: [] },
    });
    state.engine.askForClip.mockImplementation(async () => ({ ok: true, value: { body: clipStream().value.body, length: null } }));
    const res = await publishClip(request({clip: 1, accountIds: [PAGE], caption: 'hello' }));
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: PAGE, status: 'failed', key: 'pub.err.clip' }] } });
    expect(state.meta.publishPageReel).not.toHaveBeenCalled();
    expect(logged()).toMatch(/clip 1 .*no length/);
  });

  it('says in the server’s log why the engine did not hand a clip over', async () => {
    const logged = serverLog();
    state.engine.askForClip.mockResolvedValue({ ok: false, error: { kind: 'rejected', status: 500, detail: 'Error in workflow' } });
    const res = await publishClip(request({clip: 1, accountIds: [PAGE], caption: 'hello' }));
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: PAGE, status: 'failed', key: 'pub.err.clip' }] } });
    const lines = logged();
    expect(lines).toMatch(/clip 1 .*rejected 500.*Error in workflow/);
    // the Page's key as it is opened from its row: it never reaches the log
    expect(lines).not.toContain(String(account().token_ciphertext).replace(/^sealed\((.*)\)$/, '$1'));
  });

  it('sends a clip to one account once: a second click finds the first', async () => {
    await publishClip(request({clip: 1, accountIds: [PAGE], caption: 'hello' }));
    const again = await publishClip(request({clip: 1, accountIds: [PAGE], caption: 'hello' }));
    expect(again).toEqual({ ok: true, value: { outcomes: [{ accountId: PAGE, status: 'processing', key: 'pub.err.already' }] } });
    expect(state.meta.publishPageReel).toHaveBeenCalledTimes(1);
  });

  it('tries a failed one again in its own row', async () => {
    state.meta.publishPageReel.mockResolvedValueOnce({ ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } });
    await publishClip(request({clip: 1, accountIds: [PAGE], caption: 'hello' }));
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'failed', error: 'pub.err.unreachable' });
    await publishClip(request({clip: 1, accountIds: [PAGE], caption: 'hello' }));
    expect(rowsOf('publications')).toHaveLength(1);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'processing', error: null, external_id: '555' });
  });

  it('sends the Page a clip longer than a Reel as a Page video, and Instagram the same clip as a Reel (PRD-37)', async () => {
    const res = await publishClip(request({ clip: 2, accountIds: [PAGE, INSTAGRAM], caption: 'hello' }));
    expect(res).toEqual({
      ok: true,
      value: {
        outcomes: [
          { accountId: PAGE, status: 'processing', key: null },
          { accountId: INSTAGRAM, status: 'processing', key: null },
        ],
      },
    });
    expect(state.meta.publishPageReel).not.toHaveBeenCalled();
    expect(state.pageVideos.publishPageVideo.mock.calls[0]?.[0]).toMatchObject({ pageId: '1234', description: 'hello', clip: { length: 5 } });
    expect(rowsOf('publications').find((row) => row.account_id === PAGE)).toMatchObject({
      status: 'processing',
      external_id: '888',
      options: { facebook: expect.objectContaining({ door: 'video' }) },
    });
    expect(state.meta.startInstagramReel.mock.calls[0]?.[0]).toMatchObject({ instagramId: '17841', auth: { token: 'page-token' } });
  });

  it('schedules a Page video for Meta to publish at its time, and keeps it as scheduled', async () => {
    const at = new Date(Date.now() + 3600_000).toISOString();
    const res = await publishClip({ ...request({ clip: 2, accountIds: [PAGE], caption: 'hello' }), when: { mode: 'schedule', at } });
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: PAGE, status: 'scheduled', key: null }] } });
    expect(state.pageVideos.publishPageVideo.mock.calls[0]?.[0]).toMatchObject({ scheduledAt: Date.parse(at) });
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'scheduled', external_id: '888' });
  });

  it('refuses a Reel’s own choices on a clip that goes as a Page video, before anything is sent', async () => {
    for (const chosen of [{ aiLabel: true }, { draft: true }, { abTest: { goal: 'REELS_PLAYS', minutes: 60, versions: [{ title: 'B', description: '' }] } }]) {
      state.db.tables.publications = [];
      const res = await publishClip({ ...request({ clip: 2, accountIds: [PAGE], caption: '' }), facebook: { ...facebookOptions(''), ...chosen } });
      expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: PAGE, status: 'failed', key: 'pub.err.reelOnly' }] } });
    }
    expect(state.pageVideos.publishPageVideo).not.toHaveBeenCalled();
    expect(state.engine.askForClip).not.toHaveBeenCalled();
  });

  it('uploads the accounts of one request one after another, and answers each in the order they were asked for (BUG-60)', async () => {
    // side by side, one Worker request cut two of three clips' streams from the engine ten seconds in: each goes alone
    const seen: string[] = [];
    state.engine.askForClip.mockImplementation(async () => {
      seen.push('clip opened');
      return clipStream();
    });
    const uploading =
      <T>(platform: string, answer: T) =>
      async (): Promise<T> => {
        seen.push(`${platform} started`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        seen.push(`${platform} answered`);
        return answer;
      };
    state.meta.publishPageReel.mockImplementationOnce(uploading('facebook', { ok: true, value: { videoId: '555' } }));
    state.meta.startInstagramReel.mockImplementationOnce(uploading('instagram', { ok: true, value: { containerId: '9001', refused: [], delivered: true } }));
    const res = await publishClip(request({ clip: 1, accountIds: [PAGE, INSTAGRAM], caption: '' }));
    expect(seen).toEqual(['clip opened', 'facebook started', 'facebook answered', 'clip opened', 'instagram started', 'instagram answered']);
    expect(res.ok && res.value.outcomes.map((outcome) => outcome.accountId)).toEqual([PAGE, INSTAGRAM]);
    expect(res.ok && res.value.outcomes.every((outcome) => outcome.status === 'processing')).toBe(true);
  });

  it('cannot reach another organisation’s account', async () => {
    const res = await publishClip(request({clip: 1, accountIds: [FOREIGN], caption: '' }));
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: FOREIGN, status: 'failed', key: 'err.notFound' }] } });
    expect(state.meta.publishPageReel).not.toHaveBeenCalled();
    expect(JSON.stringify(state.meta.startInstagramReel.mock.calls)).not.toContain('their-token');
  });

  it('marks an account whose sign-in Meta no longer accepts, and the clip as not published', async () => {
    state.meta.publishPageReel.mockResolvedValueOnce({ ok: false, error: { kind: 'expired', detail: 'Error validating access token' } });
    const res = await publishClip(request({clip: 1, accountIds: [PAGE], caption: '' }));
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: PAGE, status: 'failed', key: 'pub.err.expired' }] } });
    expect(rowsOf('publishing_accounts').find((row) => row.id === PAGE)).toMatchObject({ status: 'error' });
    const next = await publishClip(request({clip: 2, accountIds: [INSTAGRAM, PAGE], caption: '' }));
    expect(next.ok && next.value.outcomes.find((outcome) => outcome.accountId === PAGE)).toMatchObject({ key: 'pub.err.expired' });
  });

  it('writes Meta’s words for a clip it refused to the server’s log, and only our words to its row', async () => {
    const logged = serverLog();
    const words = 'The video format is not supported. Please check spec for supported codec formats';
    state.meta.startInstagramReel.mockResolvedValueOnce({ ok: false, error: { kind: 'rejected', status: 400, code: 352, detail: words } });
    const res = await publishClip(request({clip: 1, accountIds: [INSTAGRAM], caption: '' }));
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'failed', key: 'pub.err.rejected' }] } });
    expect(logged()).toMatch(/not sent to instagram: rejected \(HTTP 400, code 352\): The video format is not supported/);
    expect(JSON.stringify(rowsOf('publications'))).not.toContain('supported');
  });

  /**
   * Clip 1 of 31 December 2026: Meta refused its file twice within a minute and left the container `IN_PROGRESS`, which
   * it ends only a day later, so the person read "being prepared" all that day (BUG-32).
   */
  describe('when Meta refuses the file of an Instagram clip (BUG-32)', () => {
    const certain = { kind: 'rejected', status: 400, code: null, detail: 'ProcessingFailedError: Request processing failed' };
    /** a send whose last answer from Meta is `last`, and what Meta says of its container when it is asked */
    const refusedWith = (last: object, container: object) => {
      state.meta.startInstagramReel.mockResolvedValueOnce({ ok: true, value: { containerId: '9002', refused: [{ containerId: '9001', error: certain }, { containerId: '9002', error: last }], delivered: false } });
      state.meta.instagramContainerStatus.mockResolvedValue(container);
      return publishClip(request({ clip: 1, accountIds: [INSTAGRAM], caption: '' }));
    };
    const stillPreparing = { ok: true, value: { code: 'IN_PROGRESS', detail: null } };

    it('says so at once, and tells the error tracker in Meta’s words', async () => {
      const res = await refusedWith(certain, stillPreparing);
      expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'failed', key: 'pub.err.rejected' }] } });
      expect(rowsOf('publications')).toEqual([expect.objectContaining({ account_id: INSTAGRAM, status: 'failed', error: 'pub.err.rejected', container_id: null })]);
      expect(state.told).toEqual([['publish.refused', expect.stringMatching(/not sent to instagram: rejected \(HTTP 400\): ProcessingFailedError/), 'error', { platform: 'instagram', kind: 'rejected' }]]);
      expect(JSON.stringify(rowsOf('publications'))).not.toContain('ProcessingFailedError');
    });

    it('says so at once when Meta’s word on its container cannot be read either', async () => {
      const res = await refusedWith(certain, { ok: false, error: { kind: 'unreachable', detail: 'timeout' } });
      expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'failed', key: 'pub.err.rejected' }] } });
    });

    it('lets it be sent again at once: the earlier container is never asked to be published', async () => {
      await refusedWith(certain, stillPreparing);
      const res = await publishClip(request({ clip: 1, accountIds: [INSTAGRAM], caption: '' }));
      expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'processing', key: null }] } });
      expect(state.meta.publishInstagramContainer).not.toHaveBeenCalled();
    });

    it('is being prepared when Meta took it the second time, and nothing is called refused', async () => {
      state.meta.startInstagramReel.mockResolvedValueOnce({ ok: true, value: { containerId: '9002', refused: [{ containerId: '9001', error: certain }], delivered: true } });
      const res = await publishClip(request({ clip: 1, accountIds: [INSTAGRAM], caption: '' }));
      expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'processing', key: null }] } });
      expect(rowsOf('publications')).toEqual([expect.objectContaining({ status: 'processing', container_id: '9002', error: null })]);
      expect(state.told).toEqual([]);
    });

    it.each([
      ['Meta broke on the last send', { kind: 'rejected', status: 503, code: null, detail: 'Service unavailable' }, stillPreparing],
      ['the answer to the last send was lost', { kind: 'unreachable', detail: 'socket hang up' }, stillPreparing],
      ['Meta says it has the file after all', certain, { ok: true, value: { code: 'FINISHED', detail: null } }],
    ])('waits for the container when %s, and calls nothing failed', async (_when, last, container) => {
      const res = await refusedWith(last, container);
      expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'processing', key: null }] } });
      expect(rowsOf('publications')).toEqual([expect.objectContaining({ status: 'processing', container_id: '9002', error: null })]);
      expect(state.told).toEqual([]);
    });
  });

  it('opens the clip from the engine again when Instagram is sent it a second time', async () => {
    await publishClip(request({clip: 1, accountIds: [INSTAGRAM], caption: '' }));
    expect(state.engine.askForClip).toHaveBeenCalledTimes(1);
    const reopened = await state.meta.startInstagramReel.mock.calls[0]?.[0].source.reopen();
    expect(state.engine.askForClip).toHaveBeenCalledTimes(2);
    expect(reopened).toMatchObject({ length: 5 });
  });

  it('opens the clip from the engine again for a Page Reel whose upload goes on from what Meta holds (BUG-61)', async () => {
    await publishClip(request({clip: 1, accountIds: [PAGE], caption: '' }));
    expect(state.engine.askForClip).toHaveBeenCalledTimes(1);
    const reopened = await state.meta.publishPageReel.mock.calls[0]?.[0].source.reopen();
    expect(state.engine.askForClip).toHaveBeenCalledTimes(2);
    expect(reopened).toMatchObject({ length: 5 });
  });

  /**
   * Clip 1 of run 1126 (144,079,417 bytes) failed on Instagram four times (BUG-61): no request of ours may carry more
   * than 95 MiB, and Meta keeps no byte of one the Worker cuts. A clip past that goes as an address Meta fetches it
   * from (ADR-172), and the engine is not opened for the send.
   */
  it('hands Instagram a clip no request may carry as an address of this publication’s clip, without opening the engine', async () => {
    state.engine.askAboutRun.mockResolvedValue({
      ok: true,
      value: { status: 'succeeded', finishedAt: '2026-12-16T10:15:00.000Z', error: null, progress: null, clips: [{ n: 1, seconds: 180, bytes: 144_079_417, checks: [] }], dropped: [] },
    });
    const res = await publishClip(request({ clip: 1, accountIds: [INSTAGRAM], caption: '' }));
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'processing', key: null }] } });
    const [publication] = rowsOf('publications');
    expect(state.clipAddress).toHaveBeenCalledWith({ orgId: ORG, publicationId: publication?.id, n: 1, bytes: 144_079_417 });
    expect(state.meta.startInstagramReel.mock.calls[0]?.[0].source).toEqual({ kind: 'address', url: 'https://dashboard.example.com/api/clip-fetch/clip-1.mp4?t=a-ticket' });
    expect(state.engine.askForClip).not.toHaveBeenCalled();
  });

  it('writes a clip that never reached Meta to the server’s log by its kind only', async () => {
    const logged = serverLog();
    const address = 'https://rupload.facebook.com/video-upload/v25.0/555?marker=kept-out-of-the-log';
    state.meta.publishPageReel.mockResolvedValueOnce({ ok: false, error: { kind: 'unreachable', detail: `connection lost: ${address}` } });
    await publishClip(request({clip: 1, accountIds: [PAGE], caption: '' }));
    const line = logged();
    expect(line).toMatch(/not sent to facebook: unreachable/);
    expect(line).not.toContain('kept-out-of-the-log');
  });

  it('refuses a clip the run did not make', async () => {
    const res = await publishClip(request({clip: 7, accountIds: [PAGE], caption: '' }));
    expect(res).toMatchObject({ ok: false, key: 'clips.err.notFound' });
    expect(rowsOf('publications')).toHaveLength(0);
  });
});

describe('publishClip, for a clip whose last step was sent before its account was unlinked (BUG-71)', () => {
  const unlinked = (overrides: Row = {}): Row => publication({ status: 'failed', error: 'pub.err.unlinked', ...overrides });
  const again = () => publishClip(request({ clip: 1, accountIds: [INSTAGRAM], caption: 'hello' }));
  const sentOn = () => state.meta.startInstagramReel.mockResolvedValue({ ok: true, value: { containerId: '9002', refused: [], delivered: true } });

  beforeEach(() => {
    state.db.tables.publications = [unlinked()];
    sentOn();
  });

  it('asks Meta first and writes the post up when it is already on the account, sending nothing', async () => {
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'PUBLISHED', detail: null } });
    expect(await again()).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'published', key: 'pub.err.already' }] } });
    expect(rowsOf('publications')).toEqual([expect.objectContaining({ status: 'published', error: null, container_id: '9001', published_at: expect.any(String) })]);
    expect(state.meta.instagramContainerStatus).toHaveBeenCalledWith('9001', expect.anything());
    expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
    expectEveryQueryScoped();
  });

  it('sends it again when its container was never published', async () => {
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'EXPIRED', detail: null } });
    expect(await again()).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'processing', key: null }] } });
    expect(rowsOf('publications')).toEqual([expect.objectContaining({ status: 'processing', container_id: '9002', error: null })]);
  });

  it('claims and sends nothing while Meta cannot be asked, and says so', async () => {
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'timeout' } });
    expect(await again()).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'failed', key: 'pub.err.notAsked' }] } });
    expect(rowsOf('publications')).toEqual([expect.objectContaining({ status: 'failed', error: 'pub.err.unlinked', container_id: '9001' })]);
    expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
  });

  it('claims and sends nothing while Meta still has the container in hand, since it may go up yet', async () => {
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'IN_PROGRESS', detail: null } });
    expect(await again()).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'failed', key: 'pub.err.notAsked' }] } });
    expect(rowsOf('publications')).toEqual([expect.objectContaining({ status: 'failed', error: 'pub.err.unlinked', container_id: '9001' })]);
    expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
  });

  it('sends nothing when the row of an earlier send cannot be read', async () => {
    state.db.failures['publications:select'] = { code: 'XX000', message: 'down' };
    const res = await again();
    expect(res.ok && res.value.outcomes[0]?.status).toBe('failed');
    expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
  });

  it('asks nothing about a clip that failed for another reason, or of another clip', async () => {
    state.db.tables.publications = [unlinked({ error: 'pub.err.rejected' })];
    await again();
    state.db.tables.publications = [unlinked({ clip_number: 2 })];
    await again();
    expect(state.meta.instagramContainerStatus).not.toHaveBeenCalled();
    expect(state.meta.startInstagramReel).toHaveBeenCalledTimes(2);
  });

  it('asks the same of a story', async () => {
    const asked = { v: 1, source: 'youtube', videoId: 'dQw4w9WgXcQ', title: null, channel: null, quality: 'max', format: 'stories', style: 'highlights', count: 8, destinations: [] };
    state.db.tables.workflow_runs = [{ ...rowsOf('workflow_runs')[0], request: asked }];
    state.engine.askAboutRun.mockResolvedValue({ ok: true, value: { status: 'succeeded', format: 'stories', progress: null, clips: [{ n: 1, bytes: 5, seconds: 30 }] } });
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'PUBLISHED', detail: null } });
    const res = await publishClip({ ...request({ clip: 1, accountIds: [INSTAGRAM], caption: '' }), stories: { facebook: null, instagram: { aiLabel: false } } });
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'published', key: 'pub.err.already' }] } });
    expect(state.stories.startInstagramStory).not.toHaveBeenCalled();
  });
});

describe('publishClip with each platform’s own fields (ADR-117)', () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]);
  const inAnHour = () => new Date(Date.now() + 3600_000).toISOString();
  const coverForm = (bytes: Uint8Array, field = 'cover') => {
    const form = new FormData();
    form.set(field, new Blob([bytes], { type: 'image/jpeg' }), 'cover.jpg');
    return form;
  };

  it('sends a Page Reel its title, audience, AI label, and the hashtags after its words', async () => {
    const asked = request({ clip: 1, accountIds: [PAGE], caption: 'hello' });
    const res = await publishClip({
      ...asked,
      facebook: { ...asked.facebook, title: 'A title', hashtags: ['#cairo'], countries: ['EG'], minAge: 18, aiLabel: true },
    });
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: PAGE, status: 'processing', key: null }] } });
    expect(state.meta.publishPageReel.mock.calls[0]?.[0]).toMatchObject({
      description: 'hello\n\n#cairo',
      title: 'A title',
      audience: { countries: ['EG'], minAge: 18 },
      aiLabel: true,
      state: 'PUBLISHED',
    });
    expect(rowsOf('publications')[0]).toMatchObject({ caption: 'hello\n\n#cairo', options: { facebook: expect.objectContaining({ title: 'A title' }) } });
  });

  it('sends a scheduled Page Reel now for Meta to hold, and keeps it as scheduled with its time', async () => {
    const at = inAnHour();
    const res = await publishClip({ ...request({ clip: 1, accountIds: [PAGE], caption: 'hello' }), when: { mode: 'schedule', at } });
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: PAGE, status: 'scheduled', key: null }] } });
    expect(state.meta.publishPageReel.mock.calls[0]?.[0]).toMatchObject({ state: 'SCHEDULED', scheduledAt: Date.parse(at) });
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'scheduled', scheduled_for: new Date(at).toISOString(), external_id: '555' });
  });

  it('holds a scheduled Instagram Reel itself: nothing is read from the engine or sent to Meta before its time', async () => {
    const at = inAnHour();
    const res = await publishClip({ ...request({ clip: 1, accountIds: [INSTAGRAM], caption: 'hello' }), when: { mode: 'schedule', at } });
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'scheduled', key: null }] } });
    expect(state.engine.askForClip).not.toHaveBeenCalled();
    expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'scheduled', options: { instagram: expect.objectContaining({ caption: 'hello' }) } });
    expectEveryQueryScoped();
  });

  it('sends nothing for a time outside the window, and keeps no row', async () => {
    const soon = new Date(Date.now() + 5 * 60_000).toISOString();
    const res = await publishClip({ ...request({ clip: 1, accountIds: [PAGE], caption: 'hello' }), when: { mode: 'schedule', at: soon } });
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: PAGE, status: 'failed', key: 'pub.err.when' }] } });
    expect(state.meta.publishPageReel).not.toHaveBeenCalled();
    expect(rowsOf('publications')).toHaveLength(0);
  });

  it('sends nothing to a platform no fields were sent for', async () => {
    const res = await publishClip({ ...request({ clip: 1, accountIds: [INSTAGRAM], caption: 'hello' }), instagram: null });
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'failed', key: 'pub.err.noOptions' }] } });
    expect(state.meta.startInstagramReel).not.toHaveBeenCalled();
  });

  it('lays the cover on the Page Reel once it is up', async () => {
    await publishClip(request({ clip: 1, accountIds: [PAGE], caption: 'hello' }), coverForm(JPEG));
    expect(state.covers.setReelCover).toHaveBeenCalledWith('555', JPEG, { token: 'page-token', appSecret: 'app-secret' });
  });

  it('refuses the whole request when a cover is not a picture, before anything is read or sent', async () => {
    const res = await publishClip(request({ clip: 1, accountIds: [PAGE], caption: 'hello' }), coverForm(new Uint8Array([1, 2, 3, 4])));
    expect(res).toMatchObject({ ok: false, key: 'pub.err.cover' });
    expect(state.db.queries).toHaveLength(0);
    expect(state.meta.publishPageReel).not.toHaveBeenCalled();
  });

  it('leaves out an Instagram cover that is not a JPEG, the one kind Instagram takes, publishes the Reel and tells of it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
    const res = await publishClip(request({ clip: 1, accountIds: [INSTAGRAM], caption: 'hello' }), coverForm(PNG, 'cover-instagram'));
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: INSTAGRAM, status: 'processing', key: null }] } });
    expect(state.db.objects).toEqual({});
    expect(state.told).toEqual([['publish.cover', expect.stringContaining('not a JPEG'), 'warning', { platform: 'instagram', kind: 'not-jpeg' }]]);
  });

  it('keeps the Reel up when a Page connected before covers refuses its cover, says to connect again, and tells why', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    state.covers.setReelCover.mockResolvedValueOnce({ ok: false, error: { kind: 'permission', detail: '(#200) permission' } });
    const res = await publishClip(request({ clip: 1, accountIds: [PAGE], caption: 'hello' }), coverForm(JPEG));
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: PAGE, status: 'processing', key: 'pub.note.coverReconnect' }] } });
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'processing', error: null });
    expect(state.told).toEqual([['publish.cover', expect.stringContaining('(#200) permission'), 'warning', { platform: 'facebook', kind: 'permission' }]]);
  });

  it('uploads every version of an A/B test as a draft, then the test with the Reel’s own version as the control', async () => {
    state.meta.publishPageReel
      .mockResolvedValueOnce({ ok: true, value: { videoId: '1001' } })
      .mockResolvedValueOnce({ ok: true, value: { videoId: '1002' } });
    const asked = request({ clip: 1, accountIds: [PAGE], caption: 'hello' });
    const res = await publishClip({
      ...asked,
      facebook: { ...asked.facebook, abTest: { goal: 'REELS_PLAYS', minutes: 60, versions: [{ title: 'B', description: 'other words' }] } },
    });
    expect(res).toEqual({ ok: true, value: { outcomes: [{ accountId: PAGE, status: 'testing', key: null }] } });
    expect(state.meta.publishPageReel.mock.calls.map((call) => [call[0].state, call[0].description])).toEqual([
      ['DRAFT', 'hello'],
      ['DRAFT', 'other words'],
    ]);
    expect(state.tests.createAbTest.mock.calls[0]?.[0]).toMatchObject({ pageId: '1234', goal: 'REELS_PLAYS', videoIds: ['1001', '1002'], controlId: '1001', minutes: 60 });
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'testing', ab_test_id: '777', external_id: '1001' });
  });
});

describe('cancelPublication (ADR-117)', () => {
  const waiting = (overrides: Row = {}): Row =>
    publication({ status: 'scheduled', container_id: null, scheduled_for: '2026-11-20T18:30:00.000Z', options: {}, ...overrides });

  it('calls off an Instagram Reel the control plane holds, and sends nothing to Meta', async () => {
    state.db.tables.publications = [waiting()];
    const res = await cancelPublication(IN_FLIGHT);
    expect(res.ok).toBe(true);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'cancelled' });
    expect(state.meta.deleteReel).not.toHaveBeenCalled();
    expectEveryQueryScoped();
  });

  it('takes a scheduled Page Reel down at Meta before it marks it called off', async () => {
    state.db.tables.publications = [waiting({ account_id: PAGE, external_id: '555' })];
    await cancelPublication(IN_FLIGHT);
    expect(state.meta.deleteReel).toHaveBeenCalledWith('555', { token: 'page-token', appSecret: 'app-secret' });
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'cancelled' });
  });

  it('leaves a scheduled Page Reel waiting when Meta would not take it down', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.meta.deleteReel.mockResolvedValueOnce({ ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } });
    state.db.tables.publications = [waiting({ account_id: PAGE, external_id: '555' })];
    expect(await cancelPublication(IN_FLIGHT)).toMatchObject({ ok: false, key: 'pub.err.unreachable' });
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'scheduled' });
  });

  it('calls off nothing that no longer waits, and lets no viewer call off anything', async () => {
    state.db.tables.publications = [publication()];
    expect(await cancelPublication(IN_FLIGHT)).toMatchObject({ ok: false, key: 'pub.err.notWaiting' });
    state.role = 'viewer';
    state.db.tables.publications = [waiting()];
    expect(await cancelPublication(IN_FLIGHT)).toMatchObject({ ok: false, key: 'err.forbidden' });
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'scheduled' });
  });
});

describe('advancePublications', () => {
  it('keeps an A/B test’s winner, published by Meta, with its link', async () => {
    state.db.tables.publications = [publication({ account_id: PAGE, status: 'testing', container_id: null, external_id: '1001', ab_test_id: '777' })];
    state.tests.readAbTest.mockResolvedValue({ ok: true, value: { winner: '1002' } });
    state.meta.reelPermalink.mockResolvedValue({ ok: true, value: 'https://www.facebook.com/reel/1002/' });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'published', external_id: '1002', permalink: 'https://www.facebook.com/reel/1002/' });
  });

  it('asks Meta nothing about a Page Reel it holds for a time still to come, and leaves it scheduled', async () => {
    const later = new Date(Date.now() + 3 * 86_400_000).toISOString();
    state.db.tables.publications = [publication({ account_id: PAGE, status: 'scheduled', container_id: null, external_id: '555', scheduled_for: later })];
    await advancePublications(RUN);
    expect(state.meta.pageReelProgress).not.toHaveBeenCalled();
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'scheduled' });
  });

  it('asks Meta nothing about an A/B test that starts later, and leaves it testing', async () => {
    const later = new Date(Date.now() + 3 * 86_400_000).toISOString();
    state.db.tables.publications = [publication({ account_id: PAGE, status: 'testing', container_id: null, external_id: '1001', ab_test_id: '777', scheduled_for: later })];
    await advancePublications(RUN);
    expect(state.tests.readAbTest).not.toHaveBeenCalled();
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'testing' });
  });

  it('asks about a Page Reel Meta held once its time has come, and keeps its link when Meta published it', async () => {
    const earlier = new Date(Date.now() - 60_000).toISOString();
    state.db.tables.publications = [publication({ account_id: PAGE, status: 'scheduled', container_id: null, external_id: '555', scheduled_for: earlier })];
    state.meta.pageReelProgress.mockResolvedValue({ ok: true, value: { state: 'published', permalink: 'https://www.facebook.com/reel/555/', reason: null } });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'published', permalink: 'https://www.facebook.com/reel/555/' });
  });

  it('asks about a Page video through its own door, and keeps its link once Meta published it (PRD-37)', async () => {
    state.db.tables.publications = [
      publication({ account_id: PAGE, status: 'processing', container_id: null, external_id: '888', options: { facebook: { ...facebookOptions(''), door: 'video' } } }),
    ];
    state.pageVideos.pageVideoProgress.mockResolvedValue({ ok: true, value: { state: 'published', permalink: 'https://www.facebook.com/1234/videos/888/', reason: null } });
    await advancePublications(RUN);
    expect(state.pageVideos.pageVideoProgress).toHaveBeenCalledWith('888', { token: 'page-token', appSecret: 'app-secret' });
    expect(state.meta.pageReelProgress).not.toHaveBeenCalled();
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'published', permalink: 'https://www.facebook.com/1234/videos/888/' });
  });

  it('asks Meta nothing about a publication another call moved since it was read, so a container is published once', async () => {
    state.db.tables.publications = [publication()];
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'FINISHED', detail: null } });
    state.meta.publishInstagramContainer.mockResolvedValue({ ok: true, value: { mediaId: '18000' } });
    // the minute's call takes the row between this call's read and its check
    state.db.beforeWrite = (query) => {
      state.db.beforeWrite = undefined;
      const row = rowsOf('publications')[0];
      if (query.table === 'publications' && row) row.updated_at = new Date(Date.now() + 1).toISOString();
    };
    await advancePublications(RUN);
    expect(state.meta.instagramContainerStatus).not.toHaveBeenCalled();
    expect(state.meta.publishInstagramContainer).not.toHaveBeenCalled();
  });

  it('never asks Meta about an Instagram Reel the control plane still holds', async () => {
    state.db.tables.publications = [publication({ status: 'scheduled', container_id: null, scheduled_for: '2026-11-20T18:30:00.000Z' })];
    await advancePublications(RUN);
    expect(state.meta.instagramContainerStatus).not.toHaveBeenCalled();
  });

  it('publishes an Instagram container Meta finished, with its link', async () => {
    state.db.tables.publications = [publication()];
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'FINISHED', detail: null } });
    state.meta.publishInstagramContainer.mockResolvedValue({ ok: true, value: { mediaId: '18000' } });
    state.meta.instagramPermalink.mockResolvedValue({ ok: true, value: 'https://www.instagram.com/reel/AbC/' });
    const res = await advancePublications(RUN);
    expect(res.ok).toBe(true);
    expect(state.meta.publishInstagramContainer).toHaveBeenCalledWith('17841', '9001', { token: 'page-token', appSecret: 'app-secret' });
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'published', external_id: '18000', permalink: 'https://www.instagram.com/reel/AbC/' });
    expectEveryQueryScoped();
  });

  it('asks about an Instagram container no more than once a minute', async () => {
    state.db.tables.publications = [publication({ updated_at: new Date(Date.now() - 10_000).toISOString() })];
    await advancePublications(RUN);
    expect(state.meta.instagramContainerStatus).not.toHaveBeenCalled();
  });

  it('keeps a Page Reel’s link once Meta has published it', async () => {
    state.db.tables.publications = [publication({ account_id: PAGE, container_id: null, external_id: '555' })];
    state.meta.pageReelProgress.mockResolvedValue({ ok: true, value: { state: 'published', permalink: 'https://www.facebook.com/reel/555/', reason: null } });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'published', permalink: 'https://www.facebook.com/reel/555/' });
  });

  it('marks a Page Reel Meta did not publish as failed, and writes Meta’s reason to the server’s log only (BUG-31)', async () => {
    const logged = serverLog();
    state.db.tables.publications = [publication({ account_id: PAGE, container_id: null, external_id: '555' })];
    const reason = 'Resolution too low. Video must have a minimum resolution of 540p.';
    state.meta.pageReelProgress.mockResolvedValue({ ok: true, value: { state: 'failed', permalink: null, reason } });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'failed', error: 'pub.err.rejected', permalink: null, published_at: null });
    expect(logged()).toMatch(/Reel 555 .*Resolution too low/);
    expect(state.told).toEqual([['publish.refused', expect.stringContaining('Resolution too low'), 'error', { platform: 'facebook', kind: 'processing' }]]);
    expect(JSON.stringify(rowsOf('publications'))).not.toContain('Resolution');
  });

  it('writes a Reel Meta would not say anything about to the server’s log, by its kind only, and leaves it processing', async () => {
    const logged = serverLog();
    state.db.tables.publications = [publication({ account_id: PAGE, container_id: null, external_id: '555' })];
    const address = 'https://graph.facebook.com/v25.0/555?fields=status&marker=kept-out-of-the-log';
    state.meta.pageReelProgress.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: `connection lost: ${address}` } });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'processing', permalink: null });
    const line = logged();
    expect(line).toMatch(/Reel 555 .*unreachable/);
    expect(line).not.toContain('kept-out-of-the-log');
  });

  it('leaves a Page Reel Meta is still working on as processing, with no link', async () => {
    state.db.tables.publications = [publication({ account_id: PAGE, container_id: null, external_id: '555' })];
    state.meta.pageReelProgress.mockResolvedValue({ ok: true, value: { state: 'processing', permalink: null, reason: null } });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'processing', permalink: null, published_at: null });
  });

  it('writes Meta’s words for a Reel status it would not give to the server’s log, and leaves it processing', async () => {
    const logged = serverLog();
    state.db.tables.publications = [publication({ account_id: PAGE, container_id: null, external_id: '555' })];
    const words = "Unsupported get request. Object with ID '555' does not exist";
    state.meta.pageReelProgress.mockResolvedValue({ ok: false, error: { kind: 'rejected', status: 400, code: 100, detail: words } });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'processing', permalink: null });
    expect(logged()).toMatch(/Reel 555 could not be read from Meta: rejected \(HTTP 400, code 100\): Unsupported get request/);
  });

  it('marks an Instagram container Meta could not process as failed, and writes Meta’s words to the server’s log only', async () => {
    const logged = serverLog();
    state.db.tables.publications = [publication()];
    const words = 'Error: Media upload has failed with error code 2207026';
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'ERROR', detail: words } });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'failed', error: 'pub.err.rejected' });
    expect(logged()).toMatch(/Instagram container 9001: ERROR, Error: Media upload has failed with error code 2207026/);
    expect(state.told).toEqual([['publish.refused', expect.stringContaining('2207026'), 'error', { platform: 'instagram', kind: 'processing' }]]);
    expect(JSON.stringify(rowsOf('publications'))).not.toContain('2207026');
  });

  it('writes an Instagram container Meta would not say anything about to the server’s log, and leaves it processing', async () => {
    const logged = serverLog();
    state.db.tables.publications = [publication()];
    state.meta.instagramContainerStatus.mockResolvedValue({
      ok: false,
      error: { kind: 'rejected', status: 400, code: 100, detail: 'Unsupported get request' },
    });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'processing' });
    expect(logged()).toMatch(
      /Instagram container 9001 could not be read from Meta: rejected \(HTTP 400, code 100\): Unsupported get request/,
    );
  });

  it('marks a container Meta would not publish as failed, and writes Meta’s words to the server’s log only', async () => {
    const logged = serverLog();
    state.db.tables.publications = [publication()];
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'FINISHED', detail: null } });
    const words = 'The Instagram account is restricted from publishing';
    state.meta.publishInstagramContainer.mockResolvedValue({ ok: false, error: { kind: 'rejected', status: 400, code: 9004, detail: words } });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'failed', error: 'pub.err.rejected' });
    expect(logged()).toMatch(/Instagram container 9001 was not published by Meta: rejected \(HTTP 400, code 9004\): The Instagram account/);
    expect(state.told).toEqual([['publish.refused', expect.stringContaining('code 9004'), 'error', { platform: 'instagram', kind: 'rejected' }]]);
    expect(JSON.stringify(rowsOf('publications'))).not.toContain('restricted');
  });

  it.each([
    ['lost on the way', { kind: 'unreachable', detail: 'The operation was aborted due to timeout' }],
    ['an error of Meta’s own', { kind: 'rejected', status: 500, code: 2, detail: 'An unexpected error has occurred. Please retry your request later.' }],
  ])('keeps a container whose publishing was answered with nothing (%s), and writes it up once Meta says it is published', async (_name, error) => {
    const logged = serverLog();
    state.db.tables.publications = [publication()];
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'FINISHED', detail: null } });
    state.meta.publishInstagramContainer.mockResolvedValue({ ok: false, error });
    await advancePublications(RUN);
    // a failed row may be claimed again, and the post would go up twice (BUG-71)
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'processing', container_id: '9001', error: null });
    expect(logged()).toMatch(/Instagram container 9001 was asked to be published and may be up/);
    expect(state.told).toEqual([]);

    rowsOf('publications')[0]!.updated_at = new Date(Date.now() - 61_000).toISOString();
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'PUBLISHED', detail: null } });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'published', external_id: null, permalink: null, published_at: expect.any(String) });
    expect(state.meta.publishInstagramContainer).toHaveBeenCalledTimes(1);
  });

  it('publishes a container whose publishing was lost and never reached Meta', async () => {
    serverLog();
    state.db.tables.publications = [publication()];
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'FINISHED', detail: null } });
    state.meta.publishInstagramContainer.mockResolvedValueOnce({ ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } });
    await advancePublications(RUN);
    rowsOf('publications')[0]!.updated_at = new Date(Date.now() - 61_000).toISOString();
    state.meta.publishInstagramContainer.mockResolvedValue({ ok: true, value: { mediaId: '18000' } });
    state.meta.instagramPermalink.mockResolvedValue({ ok: true, value: 'https://www.instagram.com/reel/abc/' });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'published', external_id: '18000', permalink: 'https://www.instagram.com/reel/abc/' });
  });

  it('takes the container’s word over a refusal to publish what is already up', async () => {
    serverLog();
    state.db.tables.publications = [publication()];
    state.meta.instagramContainerStatus
      .mockResolvedValueOnce({ ok: true, value: { code: 'FINISHED', detail: null } })
      .mockResolvedValue({ ok: true, value: { code: 'PUBLISHED', detail: null } });
    state.meta.publishInstagramContainer.mockResolvedValue({ ok: false, error: { kind: 'rejected', status: 400, code: 9007, detail: 'The media is not ready for publishing' } });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'published', error: null });
    expect(state.told).toEqual([]);
  });

  it('calls no container refused while Meta has not said whether it is up', async () => {
    const logged = serverLog();
    state.db.tables.publications = [publication()];
    state.meta.instagramContainerStatus
      .mockResolvedValueOnce({ ok: true, value: { code: 'FINISHED', detail: null } })
      .mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } });
    state.meta.publishInstagramContainer.mockResolvedValue({ ok: false, error: { kind: 'rejected', status: 400, code: 9007, detail: 'The media is not ready for publishing' } });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'processing', error: null });
    expect(logged()).toMatch(/Instagram container 9001 was refused, and whether it is up could not be read from Meta/);
    expect(state.told).toEqual([]);
  });

  it('publishes a container once when its row could not be written the first time', async () => {
    serverLog();
    state.db.tables.publications = [publication()];
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'FINISHED', detail: null } });
    state.meta.publishInstagramContainer.mockImplementation(async () => {
      // Meta took it, and the database stopped answering before the row said so
      state.db.failures['publications:update'] = { message: 'canceling statement due to statement timeout', code: '57014' };
      return { ok: true, value: { mediaId: '18000' } };
    });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'processing' });

    delete state.db.failures['publications:update'];
    rowsOf('publications')[0]!.updated_at = new Date(Date.now() - 61_000).toISOString();
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'PUBLISHED', detail: null } });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'published' });
    expect(state.meta.publishInstagramContainer).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['once it is up', { ok: true, value: { mediaId: '18000' } }, 'published', false],
    ['once Meta has refused it', { ok: false, error: { kind: 'rejected', status: 400, code: 36003, detail: 'aspect ratio' } }, 'failed', false],
    ['never while nobody knows', { ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } }, 'processing', true],
  ])('lets a container’s kept cover go %s', async (_name, answer, status, kept) => {
    serverLog();
    const cover = `covers/${ORG}/${IN_FLIGHT}.jpg`;
    state.db.objects[cover] = { bytes: new Uint8Array([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' };
    state.db.tables.publications = [publication()];
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'FINISHED', detail: null } });
    state.meta.publishInstagramContainer.mockResolvedValue(answer);
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status });
    expect(cover in state.db.objects).toBe(kept);
  });

  it('marks the account when its sign-in had ended by the time Meta was asked to publish the container', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    state.db.tables.publications = [publication()];
    state.meta.instagramContainerStatus.mockResolvedValue({ ok: true, value: { code: 'FINISHED', detail: null } });
    state.meta.publishInstagramContainer.mockResolvedValue({ ok: false, error: { kind: 'expired', detail: 'Error validating access token' } });
    await advancePublications(RUN);
    expect(rowsOf('publications')[0]).toMatchObject({ status: 'failed', error: 'pub.err.expired' });
    expect(rowsOf('publishing_accounts').find((row) => row.id === INSTAGRAM)).toMatchObject({ status: 'error', last_error: 'Error validating access token' });
    // told where an ended sign-in is: on its account
    expect(state.told).toEqual([]);
  });
});

describe('readPublishing', () => {
  it('lets any member read the accounts and publications, and hands out no token', async () => {
    state.role = 'viewer';
    state.db.tables.publications = [publication()];
    const res = await readPublishing(RUN);
    expect(res.ok).toBe(true);
    const shown = JSON.stringify(res);
    expect(shown).not.toContain('page-token');
    expect(shown).not.toContain('sealed(');
    expect(shown).not.toContain('their-token');
    expect(res.ok && res.value.accounts.map((shownAccount) => shownAccount.id)).toEqual([PAGE, INSTAGRAM]);
  });

  it('hands any member the run’s drafts still waiting, each read again with the server’s schema (ADR-143)', async () => {
    state.role = 'viewer';
    const draft = (id: string, clip: number, overrides: Record<string, unknown> = {}) => ({
      id, org_id: ORG, run_id: RUN, job_id: null, clip, request: request({ clip, accountIds: [PAGE], caption: `words ${clip}` }), written: true, sensitive: [], status: 'ready', sent_at: null, ...overrides,
    });
    state.db.tables.clip_drafts = [
      draft('d2000000-0000-4000-8000-000000000002', 2),
      draft('d3000000-0000-4000-8000-000000000003', 3, { status: 'sent' }),
      draft('d4000000-0000-4000-8000-000000000004', 4, { request: { not: 'a request' } }),
      draft('d5000000-0000-4000-8000-000000000005', 5, { org_id: '99999999-9999-4999-8999-999999999999' }),
    ];
    const res = await readPublishing(RUN);
    if (!res.ok) throw new Error(res.key);
    expect(res.value.drafts.map((shown) => shown.clip)).toEqual([2]);
    expect(res.value.drafts[0]?.request.facebook?.description).toBe('words 2');
  });
});

describe('a clip’s draft, sent or set aside (ADR-143)', () => {
  const DRAFT = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const waiting = () => ({ id: DRAFT, org_id: ORG, run_id: RUN, job_id: null, clip: 1, request: request({ clip: 1, accountIds: [PAGE], caption: 'hello' }), written: true, sensitive: [], status: 'ready', sent_at: null });

  it('is sent once an account took the clip the window sent from it, its words then kept with the publication alone', async () => {
    state.db.tables.clip_drafts = [waiting()];
    const res = await publishClip(request({ clip: 1, accountIds: [PAGE], caption: 'hello' }), undefined, DRAFT);
    expect(res.ok).toBe(true);
    expect(rowsOf('clip_drafts')[0]).toMatchObject({ status: 'sent' });
    expect(rowsOf('clip_drafts')[0]?.request).toEqual({});
    expect(rowsOf('publications')[0]).toMatchObject({ account_id: PAGE, caption: 'hello' });
  });

  it('is set aside by a role that may publish, its words dropped, and never by a viewer', async () => {
    state.db.tables.clip_drafts = [waiting()];
    state.role = 'viewer';
    expect(await setAsideDraft(DRAFT)).toMatchObject({ ok: false, key: 'err.forbidden' });
    expect(rowsOf('clip_drafts')[0]).toMatchObject({ status: 'ready' });
    state.role = 'member';
    expect(await setAsideDraft(DRAFT)).toEqual({ ok: true, value: { setAside: true } });
    expect(rowsOf('clip_drafts')[0]).toMatchObject({ status: 'discarded', request: {} });
    expectEveryQueryScoped();
  });
});

describe('readWindowFacts (ADR-155)', () => {
  const PINNER = 'a0000000-0000-4000-8000-000000000003';
  const BOARDS = [{ id: '549755885175', name: 'New in' }];

  beforeEach(() => {
    rowsOf('publishing_accounts').push(
      account({
        id: PINNER,
        platform: 'pinterest',
        external_id: 'pins',
        name: 'The shop on Pinterest',
        token_ciphertext: 'sealed(pin-access)',
        // a token good for hours: nothing here renews one (`accounts.test.ts` does)
        token_expires_at: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
        refresh_ciphertext: 'sealed(refresh)',
        refresh_expires_at: null,
      }),
    );
    state.pinterest.listPinterestBoards.mockReset();
    state.pinterest.listPinterestBoards.mockResolvedValue({ ok: true, value: BOARDS });
  });

  it('lets no viewer read what a window reads of an account, and asks no platform for one', async () => {
    state.role = 'viewer';
    expect(await readWindowFacts([PINNER])).toMatchObject({ ok: false, key: 'err.forbidden' });
    expect(state.db.queries).toHaveLength(0);
    expect(state.pinterest.listPinterestBoards).not.toHaveBeenCalled();
  });

  it('reads the accounts asked about in one request, each once, and only inside the caller’s organisation', async () => {
    const res = await readWindowFacts([PINNER, PINNER, FOREIGN]);
    expect(res).toEqual({
      ok: true,
      value: { [PINNER]: { ok: true, value: { platform: 'pinterest', boards: BOARDS } }, [FOREIGN]: { ok: false, key: 'err.notFound' } },
    });
    expect(state.pinterest.listPinterestBoards).toHaveBeenCalledTimes(1);
    expect(state.pinterest.listPinterestBoards).toHaveBeenCalledWith('pin-access');
    expectEveryQueryScoped();
  });

  it('refuses what is not a list of account ids, and more accounts than a clip can go to', async () => {
    const eleven = Array.from({ length: 11 }, (_, i) => `a0000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`);
    for (const asked of ['all', [], ['not-an-id'], eleven, null]) {
      expect(await readWindowFacts(asked), JSON.stringify(asked)).toMatchObject({ ok: false, key: 'err.invalid' });
    }
    expect(state.pinterest.listPinterestBoards).not.toHaveBeenCalled();
  });
});

describe('readDestinations', () => {
  it('lets any member read the organisation’s own accounts before a run exists, and hands out no token', async () => {
    state.role = 'viewer';
    const res = await readDestinations();
    expect(res.ok && res.value.accounts.map((shownAccount) => shownAccount.id)).toEqual([PAGE, INSTAGRAM]);
    const shown = JSON.stringify(res);
    expect(shown).not.toContain('page-token');
    expect(shown).not.toContain('sealed(');
    expect(shown).not.toContain('Someone else');
    expectEveryQueryScoped();
  });
});

describe('publishClip on a server the company runs (ADR-199)', () => {
  it('publishes nothing once the server’s handover has begun, says so, and keeps no row of it', async () => {
    runOnOurServer(state.db, ORG, CONN, 'held');
    expect(await publishClip(request({ clip: 1, accountIds: [PAGE, INSTAGRAM], caption: 'hello' }))).toEqual({ ok: false, key: 'err.handover' });
    expect(rowsOf('publications')).toEqual([]);
    expect(state.meta.publishPageReel).not.toHaveBeenCalled();
    expect(state.engine.askForClip).not.toHaveBeenCalled();
  });

  it('holds one lease while the clip is sent to every account, and lets it go once each answer is kept', async () => {
    runOnOurServer(state.db, ORG, CONN);
    const during: unknown[] = [];
    state.meta.publishPageReel.mockImplementation(async () => {
      during.push(...leasesTaken(state.db));
      return { ok: true, value: { videoId: '555' } };
    });
    expect(await publishClip(request({ clip: 1, accountIds: [PAGE, INSTAGRAM], caption: 'hello' }))).toMatchObject({ ok: true });
    expect(during).toEqual([{ kind: 'publication', outcome: null }]);
    expect(leasesTaken(state.db)).toEqual([{ kind: 'publication', outcome: 'settled' }]);
  });

  it.each([
    ['refused the clip', { kind: 'rejected', status: 400, code: 352, detail: 'Unsupported video' }, 'settled'],
    ['refused for a limit', { kind: 'limit', detail: 'Application request limit reached' }, 'settled'],
    ['never answered', { kind: 'unreachable', detail: 'socket hang up' }, 'unknown'],
    ['broke on it', { kind: 'rejected', status: 502, code: null, detail: 'Bad gateway' }, 'unknown'],
    ['said something nobody could read', { kind: 'malformed', detail: 'not JSON' }, 'unknown'],
  ])('tells the journal what is known of a send to a platform that %s', async (_what, error, outcome) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    runOnOurServer(state.db, ORG, CONN);
    state.meta.publishPageReel.mockResolvedValue({ ok: false, error });
    await publishClip(request({ clip: 1, accountIds: [PAGE, INSTAGRAM], caption: 'hello' }));
    expect(leasesTaken(state.db)).toEqual([{ kind: 'publication', outcome }]);
  });

  it('keeps the lease as unknown when the platform took the clip and the row of it could not be written', async () => {
    const logged = serverLog();
    runOnOurServer(state.db, ORG, CONN);
    state.db.failures['publications:update'] = { message: 'canceling statement due to statement timeout', code: '57014' };
    await publishClip(request({ clip: 1, accountIds: [PAGE], caption: 'hello' }));
    expect(rowsOf('publications')).toMatchObject([{ status: 'uploading' }]);
    // the platform's own id is in no row: the log is the one place left to find the Reel by
    expect(logged()).toContain('came to processing as 555');
    expect(leasesTaken(state.db)).toEqual([{ kind: 'publication', outcome: 'unknown' }]);
  });
});

describe('what the organisation’s open pages are told (ADR-122)', () => {
  // the Processing page shows a clip on its way from the same rows as its card: a page that is open hears of every
  // change, and reads them again
  it('tells them once a clip was sent', async () => {
    await publishClip(request({ clip: 1, accountIds: [PAGE], caption: 'hello' }));
    expect(state.live).toHaveBeenCalledWith(ORG, 'runs');
  });

  it('tells them nothing when nothing was sent', async () => {
    state.role = 'viewer';
    await publishClip(request({ clip: 1, accountIds: [PAGE], caption: 'hello' }));
    expect(state.live).not.toHaveBeenCalled();
  });

  it('tells them once a schedule was called off', async () => {
    state.db.tables.publications = [publication({ status: 'scheduled', container_id: null, scheduled_for: '2026-11-20T18:30:00.000Z', options: {} })];
    await cancelPublication(IN_FLIGHT);
    expect(state.live).toHaveBeenCalledWith(ORG, 'runs');
  });

  it('tells them once a publication a platform held was asked about, and nothing when none was held', async () => {
    await advancePublications(RUN);
    expect(state.live).not.toHaveBeenCalled();
    state.db.tables.publications = [publication({ account_id: PAGE, status: 'processing', container_id: null, external_id: '555' })];
    state.meta.pageReelProgress.mockResolvedValue({ ok: true, value: { phase: 'complete' } });
    state.meta.reelPermalink.mockResolvedValue({ ok: true, value: 'https://www.facebook.com/reel/555/' });
    await advancePublications(RUN);
    expect(state.live).toHaveBeenCalledWith(ORG, 'runs');
  });
});
