import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

vi.mock('server-only', () => ({}));

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const INSTALL = '66666666-6666-4666-8666-666666666666';
const YOUTUBE = '33333333-3333-4333-8333-333333333333';
const PAGE = '88888888-8888-4888-8888-888888888888';
const INSTAGRAM = '99999999-9999-4999-8999-999999999999';
const TIKTOK = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FOREIGN_PAGE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const USER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SOURCE = '44444444-4444-4444-8444-444444444444';

const state = vi.hoisted(() => ({ choose: vi.fn() }));
const db: { current: FakeDatabase } = { current: fakeDatabase() };

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(db.current, 'admin') }));
vi.mock('./sources', () => ({ chooseSource: state.choose }));

const { readClipsAutomation, readStoryAutomation, saveClipsAutomation, saveStoryAutomation, AUTOMATION_RIGHTS_VERSION } = await import('./automations');
const { defaultClipsSettings, defaultStoriesSettings } = await import('./settings');

/**
 * Full StoryX's settings at their seam (ADR-139, ADR-141): what the window reads, and the one way it is saved. Turning
 * it on takes the person's statement once, kept with who, when and which words; the destinations are this
 * organisation's story accounts alone; an automation with nowhere to send its stories cannot be turned on.
 */

const account = (id: string, platform: string, overrides: Row = {}): Row => ({
  id,
  org_id: ORG,
  platform,
  name: platform,
  handle: null,
  parent_id: null,
  status: 'connected',
  connected_at: '2026-11-20T10:00:00.000Z',
  ...overrides,
});

const input = (overrides: Partial<Parameters<typeof saveStoryAutomation>[2]> = {}) => ({
  installId: INSTALL,
  accountId: YOUTUBE,
  settings: { ...defaultStoriesSettings(), destinations: [PAGE, INSTAGRAM, TIKTOK, FOREIGN_PAGE] },
  enabled: true,
  rights: true,
  ...overrides,
});

beforeEach(() => {
  db.current = fakeDatabase();
  db.current.tables.workflow_installs = [{ id: INSTALL, org_id: ORG, template_id: 'content-repost', status: 'active' }];
  db.current.tables.publishing_accounts = [
    account(YOUTUBE, 'youtube', { name: 'Fardous', handle: '@fardous' }),
    account(PAGE, 'facebook', { name: 'Shop' }),
    account(INSTAGRAM, 'instagram', { name: 'shop.ig', parent_id: PAGE }),
    account(TIKTOK, 'tiktok'),
    account(FOREIGN_PAGE, 'facebook', { org_id: OTHER_ORG }),
  ];
  db.current.tables.automations = [];
  state.choose.mockReset().mockResolvedValue({ sourceId: SOURCE });
});

describe('saveStoryAutomation', () => {
  it('turns it on with the statement kept, its source, and only this organisation’s story accounts', async () => {
    expect(await saveStoryAutomation(ORG, USER, input())).toBe(true);
    const [row] = db.current.tables.automations ?? [];
    expect(row).toMatchObject({
      org_id: ORG,
      install_id: INSTALL,
      format: 'stories',
      source_id: SOURCE,
      enabled: true,
      rights_by: USER,
      rights_version: AUTOMATION_RIGHTS_VERSION,
      created_by: USER,
    });
    expect(row?.rights_at).toEqual(row?.enabled_at);
    expect((row?.settings as { destinations: string[] }).destinations).toEqual([PAGE, INSTAGRAM]);
    expect(state.choose).toHaveBeenCalledWith(ORG, YOUTUBE);
  });

  it('refuses to turn it on without the statement, and with nowhere for the stories to go', async () => {
    expect(await saveStoryAutomation(ORG, USER, input({ rights: false }))).toMatchObject({ ok: false, key: 'auto.err.rights' });
    expect(await saveStoryAutomation(ORG, USER, input({ settings: { ...defaultStoriesSettings(), destinations: [TIKTOK] } }))).toMatchObject({ ok: false, key: 'auto.err.noDestinations' });
    expect(db.current.tables.automations).toEqual([]);
  });

  it('saves it off without the statement, and asks for it again only when it is turned on from off', async () => {
    expect(await saveStoryAutomation(ORG, USER, input({ enabled: false, rights: false }))).toBe(true);
    expect(db.current.tables.automations?.[0]).toMatchObject({ enabled: false });
    expect(db.current.tables.automations?.[0]?.rights_at).toBeUndefined();
    expect(await saveStoryAutomation(ORG, USER, input())).toBe(true);
    const turnedOn = { ...db.current.tables.automations?.[0] };
    // saved again while on: the statement and the time it was turned on stay
    expect(await saveStoryAutomation(ORG, 'someone-else', input({ rights: false }))).toBe(true);
    expect(db.current.tables.automations?.[0]).toMatchObject({ rights_by: USER, enabled_at: turnedOn.enabled_at });
    expect(db.current.tables.automations).toHaveLength(1);
  });

  it('refuses an install that is not an active one of this organisation, and a source it cannot choose', async () => {
    db.current.tables.workflow_installs = [{ id: INSTALL, org_id: OTHER_ORG, template_id: 'content-repost', status: 'active' }];
    expect(await saveStoryAutomation(ORG, USER, input())).toMatchObject({ ok: false, key: 'clips.err.notSetUp' });
    db.current.tables.workflow_installs = [{ id: INSTALL, org_id: ORG, template_id: 'content-repost', status: 'active' }];
    state.choose.mockResolvedValue({ ok: false, key: 'auto.err.otherChannel' });
    expect(await saveStoryAutomation(ORG, USER, input())).toMatchObject({ ok: false, key: 'auto.err.otherChannel' });
  });
});

describe('readStoryAutomation', () => {
  it('offers the connected YouTube channels as sources and the Pages and Instagram accounts as destinations', async () => {
    const view = await readStoryAutomation(ORG, INSTALL);
    expect(view).toMatchObject({
      sources: [{ id: YOUTUBE, name: 'Fardous', handle: '@fardous' }],
      accounts: [
        { id: PAGE, platform: 'facebook' },
        { id: INSTAGRAM, platform: 'instagram' },
      ],
      automation: null,
      recent: [],
    });
  });

  it('reads the automation as it stands and its last videos with the step each is at, newest first', async () => {
    await saveStoryAutomation(ORG, USER, input());
    const automationId = String(db.current.tables.automations?.[0]?.id);
    db.current.tables.source_channels = [{ id: SOURCE, org_id: ORG, account_id: YOUTUBE }];
    db.current.tables.channel_videos = [
      { id: 'v1', org_id: ORG, title: 'First talk' },
      { id: 'v2', org_id: ORG, title: 'Second talk' },
    ];
    db.current.tables.automation_jobs = [
      { id: 'j1', org_id: ORG, automation_id: automationId, video_row_id: 'v1', step: 'done', last_error: null, updated_at: '2026-11-28T10:00:00.000Z' },
      { id: 'j2', org_id: ORG, automation_id: automationId, video_row_id: 'v2', step: 'failed', last_error: 'auto.why.runFailed', updated_at: '2026-11-28T11:00:00.000Z' },
    ];
    const view = await readStoryAutomation(ORG, INSTALL);
    expect(view).toMatchObject({
      automation: { enabled: true, sourceAccountId: YOUTUBE },
      recent: [
        { title: 'Second talk', step: 'failed', why: 'auto.why.runFailed' },
        { title: 'First talk', step: 'done', why: null },
      ],
    });
  });
});

describe('full automation of clips (ADR-143)', () => {
  const PIN = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const clipsInput = (overrides: Partial<Parameters<typeof saveClipsAutomation>[2]> = {}) => ({
    installId: INSTALL,
    accountId: YOUTUBE,
    settings: { ...defaultClipsSettings(), destinations: [PAGE, TIKTOK, PIN, FOREIGN_PAGE], pinterestBoards: { [PIN]: '549755885175', [PAGE]: '1', [FOREIGN_PAGE]: '2' } },
    enabled: true,
    rights: true,
    ...overrides,
  });

  beforeEach(() => {
    db.current.tables.publishing_accounts = [...(db.current.tables.publishing_accounts ?? []), account(PIN, 'pinterest')];
  });

  it('turns it on as an automation of clips, its destinations this organisation’s own, each board a Pin’s', async () => {
    expect(await saveClipsAutomation(ORG, USER, clipsInput())).toBe(true);
    const [row] = db.current.tables.automations ?? [];
    expect(row).toMatchObject({ org_id: ORG, install_id: INSTALL, format: 'clips', enabled: true, rights_by: USER, rights_version: AUTOMATION_RIGHTS_VERSION });
    expect((row?.settings as { destinations: string[] }).destinations).toEqual([PAGE, TIKTOK, PIN]);
    expect((row?.settings as { pinterestBoards: Record<string, string> }).pinterestBoards).toEqual({ [PIN]: '549755885175' });
  });

  it('refuses to turn on with nowhere to send its clips, or without the statement', async () => {
    expect(await saveClipsAutomation(ORG, USER, clipsInput({ settings: { ...defaultClipsSettings(), destinations: [FOREIGN_PAGE] } }))).toEqual({ ok: false, key: 'auto.err.noClipDestinations' });
    expect(await saveClipsAutomation(ORG, USER, clipsInput({ rights: false }))).toEqual({ ok: false, key: 'auto.err.rights' });
    expect(db.current.tables.automations).toEqual([]);
  });

  it('reads every connected account of the organisation as a destination, and the clips automation apart from the stories one', async () => {
    await saveStoryAutomation(ORG, USER, input());
    await saveClipsAutomation(ORG, USER, clipsInput({ enabled: false }));
    const view = await readClipsAutomation(ORG, INSTALL);
    if ('key' in view) throw new Error(view.key);
    // in the order the Publishing page lists them; what matters is that each connected one is there
    expect(view.accounts.map((shown) => shown.id).sort()).toEqual([YOUTUBE, PAGE, INSTAGRAM, TIKTOK, PIN].sort());
    expect(view.automation).toMatchObject({ enabled: false, sourceAccountId: null });
    expect(view.automation?.settings?.destinations).toEqual([PAGE, TIKTOK, PIN]);
  });
});
