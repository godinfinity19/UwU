import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * What a publish window reads of its accounts as it opens, in one go (ADR-155): each account by its own platform, an
 * account that cannot be read saying why without hiding the others, nothing of another organisation's, and the
 * platforms asked together instead of one after another. An in-memory Supabase holds the accounts; each platform's
 * own client is a stub at the edge of this code.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const CREATOR = 'a0000000-0000-4000-8000-000000000001';
const PINNER = 'a0000000-0000-4000-8000-000000000002';
const STUDIO = 'a0000000-0000-4000-8000-000000000003';
const CHANNEL = 'a0000000-0000-4000-8000-000000000004';
const PAGE = 'a0000000-0000-4000-8000-000000000005';
const FOREIGN = 'a0000000-0000-4000-8000-000000000009';

const NOW = Date.parse('2026-12-09T18:30:00.000Z');
const IN_TWO_HOURS = new Date(NOW + 2 * 60 * 60_000).toISOString();

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  tiktok: { readTikTokCreator: vi.fn() },
  pinterest: { listPinterestBoards: vi.fn() },
  vimeo: { readVimeoRoom: vi.fn() },
  lists: { readYouTubeLists: vi.fn() },
  told: [] as unknown[][],
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1'),
}));
vi.mock('@/lib/tiktok/posting', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/tiktok/posting')>()), ...state.tiktok }));
vi.mock('@/lib/pinterest/posting', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/pinterest/posting')>()), ...state.pinterest }));
vi.mock('@/lib/vimeo/videos', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/vimeo/videos')>()), ...state.vimeo }));
vi.mock('@/lib/youtube/lists', () => state.lists);

const { readAccountFacts } = await import('./read-account-facts');

const account = (id: string, platform: string, overrides: Row = {}): Row => ({
  id,
  org_id: ORG,
  platform,
  external_id: `external-${platform}`,
  name: `The shop on ${platform}`,
  handle: null,
  parent_id: null,
  token_ciphertext: `sealed(${platform}-access)`,
  token_expires_at: IN_TWO_HOURS,
  refresh_ciphertext: 'sealed(refresh)',
  refresh_expires_at: null,
  status: 'connected',
  last_error: null,
  ...overrides,
});

const CREATOR_SETTINGS = {
  nickname: 'The shop',
  username: 'theshop',
  privacyOptions: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
  commentDisabled: false,
  duetDisabled: true,
  stitchDisabled: false,
  maxSeconds: 600,
};
const BOARDS = [{ id: '549755885175', name: 'New in' }];
const CATEGORIES = [{ id: '22', title: 'People & Blogs' }];
const LANGUAGES = [
  { code: 'ar', name: 'Arabic' },
  { code: 'en', name: 'English' },
];

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.user = null;
  state.db.tables.publishing_accounts = [
    account(CREATOR, 'tiktok'),
    account(PINNER, 'pinterest'),
    // Vimeo's token lasts while it is used: no end and no refresh token
    account(STUDIO, 'vimeo', { token_expires_at: null, refresh_ciphertext: null }),
    account(CHANNEL, 'youtube'),
    account(PAGE, 'facebook', { token_expires_at: null, refresh_ciphertext: null }),
    account(FOREIGN, 'tiktok', { org_id: OTHER_ORG }),
  ];
  for (const fn of [state.tiktok, state.pinterest, state.vimeo, state.lists].flatMap((client) => Object.values(client))) fn.mockReset();
  state.tiktok.readTikTokCreator.mockResolvedValue({ ok: true, value: CREATOR_SETTINGS });
  state.pinterest.listPinterestBoards.mockResolvedValue({ ok: true, value: BOARDS });
  state.vimeo.readVimeoRoom.mockResolvedValue({ ok: true, value: { quota: { free: null, unit: null }, views: ['anybody', 'nobody'] } });
  state.lists.readYouTubeLists.mockResolvedValue({ ok: true, value: { categories: CATEGORIES, languages: LANGUAGES } });
});

describe('readAccountFacts', () => {
  it('reads each account by its own platform, with that account’s own token, in the reader’s language', async () => {
    expect(await readAccountFacts(ORG, [CREATOR, PINNER, STUDIO, CHANNEL], 'ar', NOW)).toEqual({
      [CREATOR]: { ok: true, value: { platform: 'tiktok', creator: CREATOR_SETTINGS } },
      [PINNER]: { ok: true, value: { platform: 'pinterest', boards: BOARDS } },
      [STUDIO]: { ok: true, value: { platform: 'vimeo', views: ['anybody', 'nobody'] } },
      [CHANNEL]: { ok: true, value: { platform: 'youtube', categories: CATEGORIES, languages: LANGUAGES } },
    });
    expect(state.tiktok.readTikTokCreator).toHaveBeenCalledWith('tiktok-access');
    expect(state.pinterest.listPinterestBoards).toHaveBeenCalledWith('pinterest-access');
    expect(state.vimeo.readVimeoRoom).toHaveBeenCalledWith('vimeo-access');
    expect(state.lists.readYouTubeLists).toHaveBeenCalledWith('youtube-access', 'ar');
  });

  it('says why an account could not be read, in our words, and still answers for the others', async () => {
    state.pinterest.listPinterestBoards.mockResolvedValue({ ok: false, error: { kind: 'limit', detail: 'Too many requests' } });
    const facts = await readAccountFacts(ORG, [PINNER, CREATOR], 'en', NOW);
    expect(facts[PINNER]).toEqual({ ok: false, key: 'pub.err.limit' });
    expect(facts[CREATOR]).toMatchObject({ ok: true, value: { platform: 'tiktok' } });
  });

  it('keeps an account whose reading broke to itself: it says so, what broke is told, and the others still answer', async () => {
    state.told = [];
    const broke = new Error('socket hang up');
    state.pinterest.listPinterestBoards.mockRejectedValue(broke);
    const facts = await readAccountFacts(ORG, [PINNER, CREATOR], 'en', NOW);
    expect(facts[PINNER]).toEqual({ ok: false, key: 'err.unexpected' });
    expect(facts[CREATOR]).toMatchObject({ ok: true, value: { platform: 'tiktok' } });
    expect(state.told).toEqual([['account.facts', expect.stringContaining(PINNER), 'error', {}, { cause: broke }]]);
  });

  it('reads nothing of another organisation’s account, and asks its platform nothing', async () => {
    const facts = await readAccountFacts(ORG, [FOREIGN], 'en', NOW);
    expect(facts[FOREIGN]).toEqual({ ok: false, key: 'err.notFound' });
    expect(state.tiktok.readTikTokCreator).not.toHaveBeenCalled();
  });

  it('leaves out an account whose platform has nothing to read, and asks nothing for it', async () => {
    expect(await readAccountFacts(ORG, [PAGE, PINNER], 'en', NOW)).toEqual({ [PINNER]: { ok: true, value: { platform: 'pinterest', boards: BOARDS } } });
  });

  it('says why a YouTube account’s lists could not be read, in our words', async () => {
    state.lists.readYouTubeLists.mockResolvedValue({ ok: false, error: { kind: 'limit', detail: 'quotaExceeded' } });
    expect((await readAccountFacts(ORG, [CHANNEL], 'en', NOW))[CHANNEL]).toEqual({ ok: false, key: 'pub.err.limit' });
  });

  it('tells what a platform said when it would not be read, in its own words, and nothing of a sign-in to renew', async () => {
    state.told = [];
    state.tiktok.readTikTokCreator.mockResolvedValue({ ok: false, error: { kind: 'limit', detail: 'spam_risk_too_many_posts' } });
    state.vimeo.readVimeoRoom.mockResolvedValue({ ok: false, error: { kind: 'malformed', detail: 'no upload_quota' } });
    state.lists.readYouTubeLists.mockResolvedValue({ ok: false, error: { kind: 'rejected', status: 400, code: 400, detail: 'invalidRegionCode' } });
    state.pinterest.listPinterestBoards.mockResolvedValue({ ok: false, error: { kind: 'expired', detail: 'invalid_token' } });
    await readAccountFacts(ORG, [CREATOR, STUDIO, CHANNEL, PINNER], 'en', NOW);
    expect(state.told).toHaveLength(3);
    expect(state.told).toEqual(
      expect.arrayContaining([
        ['account.facts', expect.stringContaining('spam_risk_too_many_posts'), 'warning', { platform: 'tiktok', kind: 'limit' }],
        ['account.facts', expect.stringContaining('no upload_quota'), 'error', { platform: 'vimeo', kind: 'malformed' }],
        ['account.facts', expect.stringContaining('invalidRegionCode'), 'error', { platform: 'youtube', kind: 'rejected' }],
      ]),
    );
  });

  it('marks a YouTube account whose sign-in ended when its lists are read', async () => {
    state.lists.readYouTubeLists.mockResolvedValue({ ok: false, error: { kind: 'expired', detail: 'invalid_grant' } });
    await readAccountFacts(ORG, [CHANNEL], 'en', NOW);
    expect((state.db.tables.publishing_accounts ?? []).find((row) => row.id === CHANNEL)).toMatchObject({ status: 'error', last_error: 'invalid_grant' });
  });

  it('asks the platforms together: the second account is asked while the first has not answered', async () => {
    let answerTikTok: (answer: unknown) => void = () => undefined;
    state.tiktok.readTikTokCreator.mockReturnValue(new Promise((resolve) => (answerTikTok = resolve)));
    const reading = readAccountFacts(ORG, [CREATOR, PINNER], 'en', NOW);
    await vi.waitFor(() => expect(state.pinterest.listPinterestBoards).toHaveBeenCalled());
    // Pinterest has been asked, and TikTok has still said nothing
    answerTikTok({ ok: true, value: CREATOR_SETTINGS });
    expect(Object.keys(await reading)).toEqual([CREATOR, PINNER]);
  });
});
