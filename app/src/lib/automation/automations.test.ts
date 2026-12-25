import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Doors from '@/lib/templates/content-repost/doors';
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

/** `open`: whether the automatic way is built, as a test wants it (`doors.ts` says it is not, today) */
const state = vi.hoisted(() => ({ choose: vi.fn(), open: true }));
const db: { current: FakeDatabase } = { current: fakeDatabase() };

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(db.current, 'admin') }));
vi.mock('./sources', () => ({ chooseSource: state.choose }));
vi.mock('@/lib/templates/content-repost/doors', async (original) => {
  const real = await original<typeof Doors>();
  return { ...real, doorState: (id: Doors.DoorId) => (id === 'automatic' && state.open ? 'built' : real.doorState(id)) };
});

const { readClipsAutomation, readStoryAutomation, saveClipsAutomation, saveStoryAutomation, AUTOMATION_RIGHTS_VERSION } = await import('./automations');
const { defaultClipsSettings, defaultStoriesSettings } = await import('./defaults');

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
  state.open = true;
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

/**
 * While the automatic way is not built (ADR-173) nothing is turned on, and one that is already on can always be turned
 * off: without YouTube, whose sign-in may have ended, and without another person's save putting it back on.
 */
type Ask = { readonly enabled: boolean; readonly rights?: boolean; readonly destinations?: readonly string[]; readonly org?: string };

describe.each([
  {
    name: 'saveStoryAutomation',
    save: ({ enabled, rights = true, destinations = [PAGE], org = ORG }: Ask) =>
      saveStoryAutomation(org, USER, { installId: INSTALL, accountId: YOUTUBE, settings: { ...defaultStoriesSettings(), destinations: [...destinations] }, enabled, rights }),
  },
  {
    name: 'saveClipsAutomation',
    save: ({ enabled, rights = true, destinations = [PAGE], org = ORG }: Ask) =>
      saveClipsAutomation(org, USER, { installId: INSTALL, accountId: YOUTUBE, settings: { ...defaultClipsSettings(), destinations: [...destinations] }, enabled, rights }),
  },
])('$name while the automatic way is not built', ({ save }) => {
  const saved = (): Row => ({ ...db.current.tables.automations?.[0] });

  /** An automation turned on while the way was open, the way shut since; what follows is all a test sees asked. */
  const turnedOnThenShut = async (): Promise<Row> => {
    expect(await save({ enabled: true })).toBe(true);
    shut();
    return saved();
  };
  const shut = (): void => {
    state.open = false;
    state.choose.mockClear();
    db.current.queries = [];
  };

  it('refuses to turn on one that was never saved, before YouTube is asked', async () => {
    shut();
    expect(await save({ enabled: true })).toEqual({ ok: false, key: 'auto.err.notOpen' });
    expect(db.current.tables.automations).toEqual([]);
    expect(state.choose).not.toHaveBeenCalled();
  });

  it('refuses to turn on one that was saved off, and leaves it as it was', async () => {
    shut();
    expect(await save({ enabled: false, rights: false })).toBe(true);
    const before = saved();
    expect(before.enabled).toBe(false);
    state.choose.mockClear();
    expect(await save({ enabled: true, destinations: [INSTAGRAM] })).toEqual({ ok: false, key: 'auto.err.notOpen' });
    expect(saved()).toEqual(before);
    expect(state.choose).not.toHaveBeenCalled();
  });

  it('turns off one that is on though YouTube refuses its sign-in, and changes nothing else of it', async () => {
    const before = await turnedOnThenShut();
    state.choose.mockResolvedValue({ ok: false, key: 'pub.err.expired' });
    expect(await save({ enabled: false, rights: false, destinations: [INSTAGRAM] })).toBe(true);
    expect(before).toMatchObject({ enabled: true, source_id: SOURCE, enabled_at: expect.any(String) });
    expect(saved()).toEqual({ ...before, enabled: false });
    expect(state.choose).not.toHaveBeenCalled();
    const [update, ...more] = db.current.queries.filter((query) => query.op === 'update');
    expect(more).toEqual([]);
    expect(update?.filters).toContainEqual(['org_id', 'eq', ORG]);
    expect(update?.filters).toContainEqual(['id', 'eq', before.id]);
    // pressed again, a page that never heard the first answer hears the same one
    expect(await save({ enabled: false, rights: false })).toBe(true);
    expect(saved()).toEqual({ ...before, enabled: false });
  });

  it('turns off its own automation only: not another organisation’s, and not the other kind on the same install', async () => {
    const before = await turnedOnThenShut();
    const otherKind: Row = { ...before, id: 'other-kind', format: before.format === 'clips' ? 'stories' : 'clips' };
    db.current.tables.automations?.push(otherKind);
    expect(await save({ enabled: false, org: OTHER_ORG })).toEqual({ ok: false, key: 'clips.err.notSetUp' });
    expect(saved().enabled).toBe(true);
    expect(await save({ enabled: false })).toBe(true);
    expect(db.current.tables.automations?.map((row) => [row.id, row.enabled])).toEqual([
      [before.id, false],
      ['other-kind', true],
    ]);
  });

  it('says so when turning off could not be read or kept, and never that it worked', async () => {
    const before = await turnedOnThenShut();
    db.current.failures = { 'automations:update': { code: '57014', message: 'canceling statement' } };
    expect(await save({ enabled: false })).toMatchObject({ ok: false, key: 'err.saveFailed' });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.current.failures = { 'automations:select': { code: '57014', message: 'canceling statement' } };
    expect(await save({ enabled: false })).toEqual({ ok: false, key: 'err.unexpected' });
    log.mockRestore();
    expect(saved()).toEqual(before);
  });

  it('keeps one that is already on, on, with what was changed in it', async () => {
    const before = await turnedOnThenShut();
    expect(await save({ enabled: true, rights: false, destinations: [INSTAGRAM] })).toBe(true);
    expect(saved()).toMatchObject({ enabled: true, enabled_at: before.enabled_at, rights_at: before.rights_at });
    expect((saved().settings as { destinations: string[] }).destinations).toEqual([INSTAGRAM]);
  });

  it('does not turn back on one turned off while the save was asking YouTube', async () => {
    await turnedOnThenShut();
    state.choose.mockImplementation(async () => {
      const [row] = db.current.tables.automations ?? [];
      if (row) row.enabled = false;
      return { sourceId: SOURCE };
    });
    expect(await save({ enabled: true, rights: false })).toBe(true);
    expect(state.choose).toHaveBeenCalledOnce();
    expect(saved().enabled).toBe(false);
  });
});
