import type { RunProgress, Stage } from '@/lib/progress/model';
import type { RunRequest } from '@/lib/templates/content-repost/request';
import type { WorkspaceData } from '@/lib/workspace/types';

/**
 * Fixture workspaces for the design preview route and for tests. Realistic
 * shapes, invented content — never seeded into a database.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const CONN_SHOP = '22222222-2222-4222-8222-222222222222';
const CONN_CLOUD = '22222222-2222-4222-8222-222222222223';
const INSTALL = '33333333-3333-4333-8333-333333333333';
const INSTALL_CLIPS = '33333333-3333-4333-8333-333333333334';

/** The fixture organisation's Facebook Page and the Instagram account linked to it, as its publishing accounts name them. */
export const FIXTURE_PAGE_ACCOUNT = 'a0000000-0000-4000-8000-000000000001';
export const FIXTURE_INSTAGRAM_ACCOUNT = 'a0000000-0000-4000-8000-000000000002';
/** Its YouTube channel and its TikTok account (ADR-118). */
export const FIXTURE_YOUTUBE_ACCOUNT = 'a0000000-0000-4000-8000-000000000003';
export const FIXTURE_TIKTOK_ACCOUNT = 'a0000000-0000-4000-8000-000000000004';
/** Its Snapchat public profile (ADR-119), its X account (ADR-120) and its Pinterest account (ADR-121). */
export const FIXTURE_SNAPCHAT_ACCOUNT = 'a0000000-0000-4000-8000-000000000005';
export const FIXTURE_X_ACCOUNT = 'a0000000-0000-4000-8000-000000000006';
export const FIXTURE_PINTEREST_ACCOUNT = 'a0000000-0000-4000-8000-000000000007';
/** Its Vimeo account (ADR-136). */
export const FIXTURE_VIMEO_ACCOUNT = 'a0000000-0000-4000-8000-000000000008';

const at = (iso: string) => iso;

/** A server check (ADR-098) as the media service plans it: each stage's expected seconds, 48 in all. */
const CHECK_PLAN = { tools: 2, space: 1, encode: 36, decode: 8, save: 1 } as const;

/** One stage of the server check, in a state. The progress preview draws its samples from these too. */
export function checkStage(id: keyof typeof CHECK_PLAN, state: Stage['state'], rest: Partial<Stage> = {}): Stage {
  return { id, expected: CHECK_PLAN[id], state, ...rest };
}

/** The check's first two stages, done, and its last two, not begun. */
export const CHECK_HEAD: readonly Stage[] = [checkStage('tools', 'done', { elapsed: 1.2 }), checkStage('space', 'done', { elapsed: 0.3 })];
export const CHECK_TAIL: readonly Stage[] = [checkStage('decode', 'pending'), checkStage('save', 'pending')];

/** Half way through measuring the encoder; its last report arrived two seconds before the preview's clock (`loadedAt`). */
export const CHECK_RUNNING: RunProgress = {
  seq: 9,
  receivedAt: at('2026-10-23T08:14:58.000Z'),
  floor: 0.4075,
  stages: [...CHECK_HEAD, checkStage('encode', 'running', { fraction: 0.46, elapsed: 17.1 }), ...CHECK_TAIL],
};

/** The same check, stopped while measuring the encoder. */
export const CHECK_FAILED: RunProgress = {
  seq: 6,
  receivedAt: at('2026-10-23T07:40:12.000Z'),
  floor: 0.2875,
  stages: [...CHECK_HEAD, checkStage('encode', 'failed', { fraction: 0.3, elapsed: 11 }), ...CHECK_TAIL],
};

/** A clips run (`addons/media/uwu_media/kinds/clips.py`) as the media service plans three clips: each stage's expected seconds. */
const CLIPS_PLAN = { 'fetch-info': 20, pick: 2, fetch: 180, words: 45, frame: 450, render: 990, inspect: 75, store: 3 } as const;
type ClipsStageId = keyof typeof CLIPS_PLAN;
const CLIPS_ORDER: readonly ClipsStageId[] = ['fetch-info', 'pick', 'fetch', 'words', 'frame', 'render', 'inspect', 'store'];

/** A clips run's stages: the ones before `current` done in their expected time, `current` in `state`, the rest not begun; every one done when `current` is null. */
export function clipsStages(current: ClipsStageId | null, state: Stage['state'] = 'running', rest: Partial<Stage> = {}): Stage[] {
  const at = current === null ? CLIPS_ORDER.length : CLIPS_ORDER.indexOf(current);
  return CLIPS_ORDER.map((id, i): Stage => {
    if (i < at) return { id, expected: CLIPS_PLAN[id], state: 'done', elapsed: CLIPS_PLAN[id] };
    if (i === at) return { id, expected: CLIPS_PLAN[id], state, ...rest };
    return { id, expected: CLIPS_PLAN[id], state: 'pending' };
  });
}

/** Making three clips, rendering the second; its last report arrived two seconds before the preview's clock. */
export const CLIPS_RUNNING: RunProgress = {
  seq: 212,
  receivedAt: at('2026-10-23T08:14:58.000Z'),
  floor: 0.6192,
  stages: clipsStages('render', 'running', { fraction: 0.4, elapsed: 412 }),
};

/** A clips run that stopped while reading its video. */
export const CLIPS_FAILED: RunProgress = {
  seq: 5,
  receivedAt: at('2026-10-23T07:20:24.000Z'),
  floor: 0,
  stages: clipsStages('fetch-info', 'failed', { elapsed: 3.9 }),
};

export const EMPTY_FIXTURE: WorkspaceData = {
  connections: [],
  installs: [],
  runs: [],
  servers: [],
  memberCount: 1,
};

export const ACTIVE_FIXTURE: WorkspaceData = {
  connections: [
    {
      id: CONN_SHOP,
      orgId: ORG,
      engine: 'n8n',
      label: 'Shop server',
      baseUrl: 'https://n8n.shop.example.com',
      status: 'connected',
      lastTestedAt: at('2026-10-23T08:08:00.000Z'),
      lastError: null,
      hasWebhookSecret: true,
      workflowCount: 7,
      createdAt: at('2026-10-20T10:00:00.000Z'),
      updatedAt: at('2026-10-23T08:08:00.000Z'),
    },
    {
      id: CONN_CLOUD,
      orgId: ORG,
      engine: 'n8n',
      label: 'Cloud account',
      baseUrl: 'https://acme.app.n8n.cloud',
      status: 'error',
      lastTestedAt: at('2026-10-23T06:05:00.000Z'),
      lastError: { kind: 'unauthorized' },
      hasWebhookSecret: true,
      workflowCount: 2,
      createdAt: at('2026-10-21T15:20:00.000Z'),
      updatedAt: at('2026-10-23T06:05:00.000Z'),
    },
  ],
  installs: [
    {
      id: INSTALL,
      orgId: ORG,
      connectionId: CONN_SHOP,
      templateId: 'order-confirmation',
      templateVersion: 1,
      engineWorkflowId: '41',
      status: 'active',
      lastError: null,
      installedAt: at('2026-10-21T09:00:00.000Z'),
      updatedAt: at('2026-10-21T09:00:00.000Z'),
    },
    {
      id: INSTALL_CLIPS,
      orgId: ORG,
      connectionId: CONN_SHOP,
      templateId: 'content-repost',
      templateVersion: 1,
      engineWorkflowId: '57',
      status: 'active',
      lastError: null,
      installedAt: at('2026-10-22T15:30:00.000Z'),
      updatedAt: at('2026-10-22T15:30:00.000Z'),
    },
  ],
  runs: [
    // server checks go through the same engine workflow as clips, so they are linked to the clips install too
    run(9, '57', 'Content repost', 'running', '2026-10-23T08:14:38.000Z', null, INSTALL_CLIPS, null, CHECK_RUNNING),
    run(1, '41', 'Order confirmation', 'succeeded', '2026-10-23T08:10:00.000Z', '2026-10-23T08:10:04.000Z', INSTALL),
    run(2, '41', 'Order confirmation', 'succeeded', '2026-10-23T07:52:00.000Z', '2026-10-23T07:52:03.000Z', INSTALL),
    run(3, '12', 'Daily stock report', 'failed', '2026-10-23T06:00:00.000Z', '2026-10-23T06:00:41.000Z', null, 'Google Sheets: 403 insufficient permissions'),
    run(4, '41', 'Order confirmation', 'running', '2026-10-23T08:14:00.000Z', null, INSTALL),
    run(5, '9', 'Lead capture (Typeform)', 'succeeded', '2026-10-22T19:30:00.000Z', '2026-10-22T19:30:02.000Z', null),
    run(6, '9', 'Lead capture (Typeform)', 'cancelled', '2026-10-22T18:02:00.000Z', '2026-10-22T18:02:30.000Z', null),
    run(7, '12', 'Daily stock report', 'succeeded', '2026-10-22T06:00:00.000Z', '2026-10-22T06:00:39.000Z', null),
    run(8, '41', 'Order confirmation', 'succeeded', '2026-10-22T15:45:00.000Z', '2026-10-22T15:45:05.000Z', INSTALL),
    run(10, '57', 'Content repost', 'failed', '2026-10-23T07:40:00.000Z', '2026-10-23T07:40:12.000Z', INSTALL_CLIPS, 'encode: the encoder stopped with code 1', CHECK_FAILED),
    // clips from a YouTube video, made through the content-repost install: one waits while one renders
    run(
      11,
      '57',
      'Content repost',
      'running',
      '2026-10-23T08:01:40.000Z',
      null,
      INSTALL_CLIPS,
      null,
      CLIPS_RUNNING,
      asked('aBcDeFgHiJ1', 'How we doubled a corner shop’s weekend sales', 'Corner Shop', [FIXTURE_PAGE_ACCOUNT]),
    ),
    run(
      12,
      '57',
      'Content repost',
      'queued',
      '2026-10-23T08:14:55.000Z',
      null,
      INSTALL_CLIPS,
      null,
      null,
      asked('aBcDeFgHiJ2', 'كيف تبدأ متجرًا صغيرًا برأس مال محدود', 'دكان الحي', [FIXTURE_PAGE_ACCOUNT], { quality: 'fast', count: 2 }),
    ),
    run(
      13,
      '57',
      'Content repost',
      'succeeded',
      '2026-10-23T07:24:00.000Z',
      '2026-10-23T07:52:10.000Z',
      INSTALL_CLIPS,
      null,
      null,
      asked('aBcDeFgHiJ3', 'Three pricing mistakes small shops make', 'Corner Shop', [FIXTURE_PAGE_ACCOUNT, FIXTURE_INSTAGRAM_ACCOUNT]),
    ),
    // stories from a podcast's episode (StoryX, ADR-141): eight parts of one passage, meant for the Page and Instagram
    run(
      16,
      '57',
      'Content repost',
      'succeeded',
      '2026-10-23T07:02:00.000Z',
      '2026-10-23T07:18:30.000Z',
      INSTALL_CLIPS,
      null,
      null,
      asked('aBcDeFgHiJ4', 'A year of podcasting, honestly', 'Corner Shop', [FIXTURE_PAGE_ACCOUNT, FIXTURE_INSTAGRAM_ACCOUNT], {
        format: 'stories',
        style: 'passage',
        count: 8,
      }),
    ),
    // the two below are older runs: they kept no request, and are named by when they were sent
    run(14, '57', 'Content repost', 'failed', '2026-10-23T07:20:00.000Z', '2026-10-23T07:20:24.000Z', INSTALL_CLIPS, 'fetch-info: video-unavailable', CLIPS_FAILED),
    run(15, '57', 'Content repost', 'succeeded', '2026-10-22T16:00:00.000Z', '2026-10-22T16:29:40.000Z', INSTALL_CLIPS),
  ],
  servers: [
    {
      id: '66666666-6666-4666-8666-666666666666',
      orgId: ORG,
      provider: 'hetzner',
      region: 'fsn1',
      plan: 'cx22',
      status: 'provisioning',
      hostname: null,
      connectionId: null,
      requestedAt: at('2026-10-22T12:00:00.000Z'),
      readyAt: null,
      lastError: null,
    },
  ],
  memberCount: 3,
};

/** The id of the fixture's run number `n`: what the clips preview answers a run by. */
export function fixtureRunId(n: number): string {
  return `44444444-4444-4444-8444-${String(n).padStart(12, '0')}`;
}

function run(
  n: number,
  workflowId: string,
  name: string,
  status: WorkspaceData['runs'][number]['status'],
  startedAt: string,
  finishedAt: string | null,
  installId: string | null,
  error: string | null = null,
  progress: RunProgress | null = null,
  request: RunRequest | null = null,
): WorkspaceData['runs'][number] {
  return {
    id: fixtureRunId(n),
    orgId: ORG,
    connectionId: CONN_SHOP,
    installId,
    engineRunId: String(1000 + n),
    engineWorkflowId: workflowId,
    workflowName: name,
    status,
    startedAt,
    finishedAt,
    error,
    syncedAt: at('2026-10-23T08:15:00.000Z'),
    progress,
    request,
  };
}

/** What a clips run kept of its video and its choices (`workflow_runs.request`): invented videos, one of them titled in Arabic. */
function asked(videoId: string, title: string, channel: string, destinations: string[], rest: Partial<RunRequest> = {}): RunRequest {
  return { v: 1, source: 'youtube', videoId, title, channel, quality: 'max', count: 3, destinations, ...rest };
}
