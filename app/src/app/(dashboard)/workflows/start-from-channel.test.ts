import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { standInGoogle } from '@/lib/google-portability/stand-in';
import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import type { MemberRole } from '@/lib/org/types';
import { platformOk } from '@/lib/publishing/platform-error';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * The automatic way as its page asks for it: a video picked from the channel becomes one waiting job, what the page is
 * told of it, and the consent opened and ended. The person, the database, the engine and YouTube's answer are stood in
 * for. What the job does next is `lib/automation/from-google.test.ts`'s.
 */

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const CONN = '22222222-2222-4222-8222-222222222222';
const INSTALL = '66666666-6666-4666-8666-666666666666';
const ACCOUNT = '88888888-8888-4888-8888-888888888888';
const SOURCE = '77777777-7777-4777-8777-777777777777';
const ROW = '55555555-5555-4555-8555-555555555555';
const FOREIGN_ROW = '55555555-5555-4555-8555-000000000001';
const GRANT = '44444444-4444-4444-8444-444444444444';
const CHANNEL = `UC${'a'.repeat(22)}`;
const VIDEO = 'dQw4w9WgXcQ';
const NOW = Date.parse('2026-12-24T12:00:00.000Z');
const HOUR = 3_600_000;
const CHOICES = { quality: 'fhd', count: 2, destinations: [] } as const;

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, role: 'owner' as MemberRole, video: vi.fn(), about: vi.fn(), start: vi.fn(), jar: [] as { name: string; value: string; options: Record<string, unknown> }[] }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ set: (name: string, value: string, options: Record<string, unknown>) => state.jar.push({ name, value, options }) }) }));
vi.mock('@/lib/live/publish', () => ({ publishLive: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }));
vi.mock('@/lib/net/safe-url', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/net/safe-url')>()), assertPublicHttpUrl: async () => ({ ok: true }) }));
vi.mock('@/lib/crypto/encryption', () => ({ encryptSecret: (plain: string) => `sealed(${plain})`, decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/s, '$1') }));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  hasRunWorkflow: async () => ({ ok: true, value: true }),
  askToStart: state.start,
  askAboutRun: state.about,
}));
vi.mock('@/lib/editor/router', () => ({ editorReady: () => true }));
vi.mock('@/lib/youtube/owned-video', () => ({ readOwnedVideo: state.video }));
vi.mock('@/lib/locale-server', () => ({ readLocale: async () => 'en' }));
vi.mock('@/lib/urls', () => ({ dashboardUrl: () => 'https://dashboard.example.com' }));

const { startFromChannel } = await import('./clips-actions');
const { agreeWithGoogle, readGoogleWay, stopGoogle } = await import('./google-actions');

const iso = (ms: number): string => new Date(ms).toISOString();
const owned = (overrides: Row = {}) => ({
  videoId: VIDEO, channelId: CHANNEL, channelTitle: 'The shop', title: 'Opening day', live: 'none', privacy: 'public', publishedAt: iso(NOW - 24 * HOUR),
  file: { name: 'a.mp4', sizeBytes: 5000, durationMs: 1_800_000 }, contentDurationMs: 1_800_000, ...overrides,
});
/**
 * YouTube answers neither press before both have asked it, so each has already found nothing waiting. Without it the
 * run key's own arithmetic, done on other threads, decides which of them is first, and a busy machine lets one end
 * before the other looks (`ME-355`).
 */
function answerOnceBothAsk(): void {
  let asked = 0;
  let bothAsked = (): void => undefined;
  const both = new Promise<void>((resolve) => {
    bothAsked = resolve;
  });
  state.video.mockImplementation(async () => {
    asked += 1;
    if (asked === 2) bothAsked();
    await both;
    return platformOk(owned());
  });
}
const jobs = (): Row[] => state.db.tables.automation_jobs ?? [];
const waiting = (overrides: Row = {}): Row => ({ id: `job-${jobs().length}`, org_id: ORG, trigger: 'manual', step: 'start', video_row_id: ROW, last_error: null, created_at: iso(NOW), updated_at: iso(NOW), ...overrides });
const exportOf = (overrides: Row = {}): Row => ({
  id: 'e', org_id: ORG, grant_id: GRANT, state: 'in-progress', job_id: 'job-1', job_at: iso(NOW - HOUR), asked_at: iso(NOW - HOUR), next_start_at: iso(NOW + 23 * HOUR), created_at: iso(NOW - HOUR), held_until: null, ...overrides,
});

beforeEach(() => {
  _clearRateLimits();
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  vi.stubEnv('DOOR_TRIALS', `automatic:${ORG}`);
  vi.stubEnv('YOUTUBE_OAUTH_CLIENT_ID', 'client');
  vi.stubEnv('YOUTUBE_OAUTH_CLIENT_SECRET', 'made-up');
  state.db = fakeDatabase();
  state.db.user = { id: 'u-1' };
  state.role = 'owner';
  state.jar.length = 0;
  Object.assign(state.db.tables, {
    engine_connections: [{ id: CONN, org_id: ORG, engine: 'n8n', base_url: 'https://n8n.shop.example.com', api_key_ciphertext: 'sealed(k)', webhook_secret_ciphertext: 'sealed(w)', status: 'connected' }],
    workflow_installs: [{ id: INSTALL, org_id: ORG, connection_id: CONN, template_id: 'content-repost', status: 'active', config: {} }],
    workflow_runs: [],
    automation_jobs: [],
    portability_exports: [],
    publishing_accounts: [{ id: ACCOUNT, org_id: ORG, platform: 'youtube', external_id: CHANNEL, name: 'The shop', status: 'connected', connected_at: iso(NOW), picture_url: null, token_ciphertext: 'sealed(youtube)', token_expires_at: iso(NOW + 9 * HOUR), refresh_ciphertext: 'sealed(r)' }],
    source_channels: [{ id: SOURCE, org_id: ORG, account_id: ACCOUNT, channel_id: CHANNEL }],
    channel_videos: [
      { id: ROW, org_id: ORG, source_id: SOURCE, video_id: VIDEO, title: 'Opening day', published_at: iso(NOW - 24 * HOUR), seconds: 1800, eligibility: 'eligible', run_id: null },
      { id: FOREIGN_ROW, org_id: OTHER_ORG, source_id: SOURCE, video_id: VIDEO, title: 'Theirs', published_at: iso(NOW), seconds: 1, run_id: null },
    ],
    portability_grants: [{ id: GRANT, org_id: ORG, channel_id: CHANNEL, token_ciphertext: 'sealed(access-0)', refresh_ciphertext: 'sealed(refresh-0)', grant_ends_at: iso(NOW + 30 * 24 * HOUR) }],
  });
  state.video.mockReset().mockResolvedValue(platformOk(owned()));
  state.about.mockReset();
  state.start.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('a video picked from the channel', () => {
  // the minute keeps the pick's run and then moves its job on: whichever is read first, the other must see it
  it('is seen waiting when the minute starts it between the two questions', async () => {
    state.db.tables.automation_jobs = [waiting()];
    state.about.mockResolvedValue({ ok: true, value: { status: 'queued' } });
    state.db.afterRead = (query) => {
      if (query.table !== 'workflow_runs' && query.table !== 'automation_jobs') return;
      state.db.afterRead = undefined;
      state.db.tables.workflow_runs!.push({ id: 'run-9', org_id: ORG, connection_id: CONN, engine_run_id: '99', status: 'queued', request: { v: 1, source: 'youtube', videoId: VIDEO, title: null, channel: null, quality: 'fhd', count: 3, destinations: [] } });
      Object.assign(jobs()[0]!, { step: 'make' });
    };
    expect(await startFromChannel(INSTALL, ROW, CHOICES)).toEqual({ ok: false, key: 'clips.err.alreadyRunning' });
    expect(jobs()).toHaveLength(1);
  });

  it('becomes one job that waits, with the choices it was picked with, and no engine is asked for anything', async () => {
    const answer = await startFromChannel(INSTALL, ROW, { ...CHOICES, seconds: 120 });
    expect(answer).toMatchObject({ ok: true });
    expect(jobs()).toEqual([
      expect.objectContaining({ org_id: ORG, trigger: 'manual', step: 'start', install_id: INSTALL, video_row_id: ROW, next_at: iso(NOW), settings: expect.objectContaining({ format: 'clips', clips: expect.objectContaining({ count: 2, quality: 'fhd', seconds: 120 }) }) }),
    ]);
    expect(jobs()[0]?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(state.start).not.toHaveBeenCalled();
    // nothing YouTube said is kept with the job
    expect(JSON.stringify(jobs())).not.toContain('Opening day');
  });

  it('is one job when the same press arrives twice at once', async () => {
    state.db.unique = { automation_jobs: ['id'] };
    answerOnceBothAsk();
    const [one, other] = await Promise.all([startFromChannel(INSTALL, ROW, CHOICES), startFromChannel(INSTALL, ROW, CHOICES)]);
    expect(one).toMatchObject({ ok: true });
    expect(other).toEqual(one);
    expect(jobs()).toHaveLength(1);
  });

  it('is a second job when the person asks for another within the same minute', async () => {
    state.db.unique = { automation_jobs: ['id'] };
    await startFromChannel(INSTALL, ROW, CHOICES);
    Object.assign(jobs()[0] ?? {}, { video_row_id: ROW, step: 'start' });
    expect(await startFromChannel(INSTALL, ROW, { ...CHOICES, evenIfRunning: true })).toMatchObject({ ok: true });
    expect(jobs()).toHaveLength(2);
  });

  it('is asked about when it waits already or a run of it works, and started again only with the person’s word', async () => {
    jobs().push(waiting());
    expect(await startFromChannel(INSTALL, ROW, CHOICES)).toEqual({ ok: false, key: 'clips.err.alreadyRunning' });
    state.db.tables.automation_jobs = [];
    state.db.tables.workflow_runs = [{ id: 'r', org_id: ORG, connection_id: CONN, engine_run_id: '7', status: 'running', request: { v: 1, source: 'youtube', videoId: VIDEO, title: null, channel: null, quality: 'fhd', count: 3, destinations: [] } }];
    state.about.mockResolvedValue({ ok: true, value: { status: 'running' } });
    expect(await startFromChannel(INSTALL, ROW, CHOICES)).toEqual({ ok: false, key: 'clips.err.alreadyRunning' });
    expect(await startFromChannel(INSTALL, ROW, { ...CHOICES, evenIfRunning: true })).toMatchObject({ ok: true });
    expect(jobs()).toHaveLength(1);
  });

  it.each([
    ['the way is shut for the workspace', 'google.why.closed', () => vi.stubEnv('DOOR_TRIALS', `automatic:${OTHER_ORG} takeout:${ORG}`), ROW],
    ['they may only look', 'err.forbidden', () => (state.role = 'viewer'), ROW],
    ['it is no id', 'err.invalid', () => undefined, 'x'],
    ['it is another workspace’s video', 'clips.err.notOnChannel', () => undefined, FOREIGN_ROW],
    ['nobody agreed at Google', 'google.why.grant-ended', () => (state.db.tables.portability_grants = []), ROW],
    ['the permission has ended', 'google.why.grant-ended', () => Object.assign(state.db.tables.portability_grants?.[0] ?? {}, { grant_ends_at: iso(NOW) }), ROW],
    ['YouTube says another channel owns it', 'clips.err.notOnChannel', () => state.video.mockResolvedValue(platformOk(owned({ channelId: `UC${'b'.repeat(22)}` }))), ROW],
    ['it is not public', 'google.why.not-public', () => state.video.mockResolvedValue(platformOk(owned({ privacy: 'unlisted' }))), ROW],
  ])('is refused when %s', async (_why, key, arrange, row) => {
    arrange();
    expect(await startFromChannel(INSTALL, row, CHOICES)).toMatchObject({ ok: false, key });
    expect(jobs()).toEqual([]);
  });
});

describe('what the page is told', () => {
  const read = async () => {
    const answer = await readGoogleWay();
    if (!answer.ok) throw new Error(answer.key);
    return answer.value;
  };

  it('names the channel Google hands over and until when', async () => {
    expect((await read()).grants).toEqual([{ channelId: CHANNEL, channel: 'The shop', until: iso(NOW + 30 * 24 * HOUR) }]);
  });

  it.each([
    ['nothing was asked yet', [], { kind: 'soon', until: null }],
    ['Google prepares it, seven days at most', [exportOf()], { kind: 'preparing', until: iso(NOW - HOUR + 7 * 24 * HOUR) }],
    ['Google has handed it over', [exportOf({ state: 'complete' })], { kind: 'ready', until: null }],
    ['it came out after the last copy', [exportOf({ state: 'complete', asked_at: iso(NOW - 48 * HOUR) })], { kind: 'next-day', until: iso(NOW + 23 * HOUR) }],
    ['Google said it is too soon', [exportOf({ state: 'asked', job_id: null, job_at: null })], { kind: 'next-day', until: iso(NOW + 23 * HOUR) }],
    ['a failed one is tried again', [exportOf({ state: 'failed' })], { kind: 'soon', until: null }],
  ])('says what a video waits for: %s', async (_what, exports, standing) => {
    jobs().push(waiting());
    state.db.tables.portability_exports = exports;
    expect((await read()).waits).toEqual([{ jobId: 'job-0', title: 'Opening day', picture: `/api/channel-videos/${ROW}/picture`, standing }]);
  });

  it('says why one stopped, for three days, once a video, and not once it was made', async () => {
    jobs().push(waiting({ step: 'failed', last_error: 'google.why.damaged', created_at: iso(NOW - 2 * HOUR) }), waiting({ step: 'failed', last_error: 'google.why.account', created_at: iso(NOW - HOUR) }));
    expect((await read()).waits.map((wait) => wait.standing)).toEqual([{ kind: 'stopped', why: 'google.why.account' }]);
    for (const job of jobs()) job.updated_at = iso(NOW - 72 * HOUR);
    expect((await read()).waits).toEqual([]);
    for (const job of jobs()) job.updated_at = iso(NOW);
    Object.assign(state.db.tables.channel_videos?.[0] ?? {}, { run_id: 'r' });
    expect((await read()).waits).toEqual([]);
  });

  it('is of this workspace alone, holds no token and no address, and is nothing while the way is shut', async () => {
    // nor is a video an automation found a video a person picked
    jobs().push(waiting({ org_id: OTHER_ORG }), waiting({ trigger: 'loop' }));
    // and a job of ours that names another workspace's listed video shows none of it
    jobs().push(waiting({ video_row_id: FOREIGN_ROW }));
    state.db.tables.portability_exports = [exportOf({ state: 'complete', addresses_ciphertext: 'sealed(["https://storage.googleapis.com/x?Signature"])' })];
    const view = await read();
    expect(view.waits).toEqual([]);
    expect(JSON.stringify(view)).not.toMatch(/sealed|Signature|access|refresh/);
    for (const query of state.db.queries.filter((q) => q.client === 'admin')) expect(query.filters, query.table).toContainEqual(['org_id', 'eq', ORG]);
    vi.stubEnv('DOOR_TRIALS', '');
    expect(await readGoogleWay()).toEqual({ ok: false, key: 'google.why.closed' });
  });
});

describe('the consent, from the page', () => {
  it('opens Google’s dialog for the one scope, with a state only its callback is sent', async () => {
    const answer = await agreeWithGoogle(ROW);
    if (!answer.ok) throw new Error(answer.key);
    const dialog = new URL(answer.value.url);
    expect(dialog.origin).toBe('https://accounts.google.com');
    expect(dialog.searchParams.get('scope')?.split(' ')).toHaveLength(1);
    expect(dialog.searchParams.has('include_granted_scopes')).toBe(false);
    expect(state.jar).toEqual([{ name: 'uwu_youtube_state', value: expect.stringContaining(CHANNEL), options: { httpOnly: true, secure: expect.any(Boolean), sameSite: 'lax', path: '/auth/youtube', maxAge: 600 } }]);
  });

  it.each([
    ['a member, who may start runs and connect nothing', 'err.forbidden', () => (state.role = 'member'), ROW],
    ['a workspace the way is shut for', 'google.why.closed', () => vi.stubEnv('DOOR_TRIALS', ''), ROW],
    ['another workspace’s video', 'clips.err.notOnChannel', () => undefined, FOREIGN_ROW],
  ])('is not opened for %s', async (_who, key, arrange, row) => {
    arrange();
    expect(await agreeWithGoogle(row)).toMatchObject({ ok: false, key });
    expect(state.jar).toEqual([]);
  });

  it('is not said to have ended when ours could not be removed', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.db.failures = { 'portability_grants:delete': { code: '57014', message: 'canceling statement' } };
    const google = vi.fn();
    vi.stubGlobal('fetch', google);
    expect(await stopGoogle(CHANNEL)).toMatchObject({ ok: false });
    expect(state.db.tables.portability_grants).toHaveLength(1);
    expect(google).not.toHaveBeenCalled();
    said.mockRestore();
  });

  it('is ended here even when Google does not take the ending', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const google = standInGoogle();
    google.answerNext(400, { error: 'invalid_token' });
    vi.stubGlobal('fetch', google.fetch);
    expect(await stopGoogle(CHANNEL)).toEqual({ ok: true, value: { grants: [], waits: [] } });
    expect(state.db.tables.portability_grants).toEqual([]);
    said.mockRestore();
  });

  it('is ended for one channel by whoever may give it, and the page is told what is left', async () => {
    const google = standInGoogle();
    vi.stubGlobal('fetch', google.fetch);
    state.role = 'member';
    expect(await stopGoogle(CHANNEL)).toMatchObject({ ok: false, key: 'err.forbidden' });
    state.role = 'admin';
    expect(await stopGoogle('UC')).toMatchObject({ ok: false, key: 'err.invalid' });
    expect(await stopGoogle(CHANNEL)).toEqual({ ok: true, value: { grants: [], waits: [] } });
    expect(google.calls.map(({ url }) => url)).toEqual(['https://oauth2.googleapis.com/revoke']);
    vi.stubEnv('DOOR_TRIALS', '');
    expect(await stopGoogle(CHANNEL)).toMatchObject({ ok: false, key: 'google.why.closed' });
  });
});
