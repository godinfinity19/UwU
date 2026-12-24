import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MemberRole } from '@/lib/org/types';
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

/**
 * Where Meta returns (ADR-108), at its boundary: the cookie jar, the session, Meta's two calls and the store are
 * stubbed. Each test is a promise the route makes: the code is taken only with the state sealed for this person in
 * this organisation, once and in time; a person who cannot connect accounts connects nothing; one Page is kept at
 * once, several wait sealed and nothing is kept; whatever happens, the person lands on the Publishing page.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = 'u-1';
const STATE = 'S'.repeat(43);

type Cookie = { name: string; value?: string; options?: Record<string, unknown> };

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  role: 'owner' as MemberRole,
  orgId: '11111111-1111-4111-8111-111111111111',
  jar: new Map<string, string>(),
  set: [] as Cookie[],
  deleted: [] as Cookie[],
  exchangeCode: vi.fn(),
  listPages: vi.fn(),
  keepMetaPage: vi.fn(),
  /** what the error tracker was told, each as where, line, level and tags */
  told: [] as unknown[][],
}));

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (state.jar.has(name) ? { name, value: state.jar.get(name) } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      state.set.push({ name, value, options });
    },
    delete: (options: { name: string; path?: string }) => {
      state.deleted.push({ name: options.name, options });
    },
  }),
}));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }));
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: state.orgId, role: state.role }) }));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => {
    const opened = /^sealed\((.*)\)$/s.exec(sealed);
    if (!opened?.[1]) throw new Error('not sealed');
    return opened[1];
  },
}));
vi.mock('@/lib/env', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/env')>()),
  metaSettings: () => ({ ok: true, appId: '123456789', appSecret: 'app-secret', loginConfigId: null }),
  isProduction: () => true,
}));
vi.mock('@/lib/urls', () => ({ dashboardUrl: () => 'https://dashboard.example.com', appUrl: () => 'https://example.com' }));
vi.mock('@/lib/meta/login', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/meta/login')>()),
  exchangeCode: state.exchangeCode,
  listPages: state.listPages,
}));
vi.mock('@/lib/publishing/accounts', () => ({ keepMetaPage: state.keepMetaPage }));

const { GET } = await import('./route');

/** The state cookie as `startMetaConnect` seals it, lasting until `until`. */
const sealedState = (value: Record<string, unknown>, until = Date.now() + 60_000) => `sealed(${JSON.stringify({ value, until })})`;

const call = (query: string) => GET(new Request(`https://dashboard.example.com/auth/facebook/callback?${query}`));

const landedOn = (res: Response) => res.headers.get('location');

const page = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: `Page ${id}`, access_token: `token-${id}`, tasks: ['CREATE_CONTENT'], ...extra });

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.user = { id: USER };
  state.role = 'owner';
  state.orgId = ORG;
  state.jar = new Map([['uwu_meta_state', sealedState({ state: STATE, orgId: ORG, userId: USER })]]);
  state.set = [];
  state.deleted = [];
  for (const fn of [state.exchangeCode, state.listPages, state.keepMetaPage]) fn.mockReset();
  state.exchangeCode.mockResolvedValue({ ok: true, value: { token: 'user-token', expiresAt: '2027-01-12T00:00:00.000Z' } });
  state.keepMetaPage.mockResolvedValue({ page: 'Page 1', instagram: null });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('GET /auth/facebook/callback', () => {
  it('takes the code with the state it sealed, keeps the one Page, and spends the state', async () => {
    state.listPages.mockResolvedValue({ ok: true, value: [page('1'), page('2', { tasks: ['ANALYZE'] })] });
    const res = await call(`code=the-code&state=${STATE}`);
    expect(res.status).toBe(303);
    expect(landedOn(res)).toBe('https://dashboard.example.com/publishing?meta=connected');
    expect(state.exchangeCode.mock.calls[0]?.[0]).toMatchObject({ code: 'the-code', redirectUri: 'https://dashboard.example.com/auth/facebook/callback' });
    expect(state.keepMetaPage).toHaveBeenCalledWith(ORG, USER, expect.objectContaining({ id: '1' }));
    expect(state.deleted).toContainEqual(expect.objectContaining({ name: 'uwu_meta_state' }));
  });

  it('takes nothing without the sealed state, with another state, or after its time', async () => {
    for (const [jar, query] of [
      [new Map<string, string>(), `code=c&state=${STATE}`],
      [state.jar, `code=c&state=${'X'.repeat(43)}`],
      [new Map([['uwu_meta_state', sealedState({ state: STATE, orgId: ORG, userId: USER }, Date.now() - 1)]]), `code=c&state=${STATE}`],
      [new Map([['uwu_meta_state', 'not a sealed value']]), `code=c&state=${STATE}`],
    ] as const) {
      state.jar = new Map(jar);
      expect(landedOn(await call(query))).toBe('https://dashboard.example.com/publishing?meta=failed');
    }
    expect(state.exchangeCode).not.toHaveBeenCalled();
  });

  it('takes nothing for another person, another organisation, or a role that may not connect', async () => {
    state.db.user = { id: 'u-2' };
    expect(landedOn(await call(`code=c&state=${STATE}`))).toBe('https://dashboard.example.com/publishing?meta=failed');
    state.db.user = { id: USER };
    state.orgId = '99999999-9999-4999-8999-999999999999';
    expect(landedOn(await call(`code=c&state=${STATE}`))).toBe('https://dashboard.example.com/publishing?meta=failed');
    state.orgId = ORG;
    state.role = 'member';
    expect(landedOn(await call(`code=c&state=${STATE}`))).toBe('https://dashboard.example.com/publishing?meta=failed');
    expect(state.exchangeCode).not.toHaveBeenCalled();
  });

  it('says the sign-in was cancelled when Meta says so, and exchanges nothing', async () => {
    const res = await call(`error=access_denied&error_reason=user_denied&state=${STATE}`);
    expect(landedOn(res)).toBe('https://dashboard.example.com/publishing?meta=denied');
    expect(state.exchangeCode).not.toHaveBeenCalled();
  });

  it('keeps no Page when there are several: the user token waits sealed for the person and the organisation', async () => {
    state.listPages.mockResolvedValue({ ok: true, value: [page('1'), page('2')] });
    const res = await call(`code=c&state=${STATE}`);
    expect(landedOn(res)).toBe('https://dashboard.example.com/publishing?meta=choose');
    expect(state.keepMetaPage).not.toHaveBeenCalled();
    const pick = state.set.find((cookie) => cookie.name === 'uwu_meta_pick');
    expect(pick?.options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', maxAge: 600 });
    const opened = JSON.parse(String(pick?.value).replace(/^sealed\((.*)\)$/s, '$1')) as { value: Record<string, unknown> };
    expect(opened.value).toEqual({ token: 'user-token', orgId: ORG, userId: USER });
  });

  it('says there was no Page to publish on, and when Meta refuses the code it says it failed', async () => {
    state.listPages.mockResolvedValue({ ok: true, value: [page('1', { tasks: ['ANALYZE'] })] });
    expect(landedOn(await call(`code=c&state=${STATE}`))).toBe('https://dashboard.example.com/publishing?meta=none');
    state.exchangeCode.mockResolvedValue({ ok: false, error: { kind: 'rejected', status: 400, code: 100, detail: 'used' } });
    expect(landedOn(await call(`code=c&state=${STATE}`))).toBe('https://dashboard.example.com/publishing?meta=failed');
  });

  it('tells Meta’s words for a code or a list of Pages it refused, and a call that did not arrive without its address’s query', async () => {
    state.told = [];
    const used = 'This authorization code has been used';
    state.exchangeCode.mockResolvedValueOnce({ ok: false, error: { kind: 'rejected', status: 400, code: 100, detail: used } });
    await call(`code=c&state=${STATE}`);
    state.listPages.mockResolvedValueOnce({ ok: false, error: { kind: 'rejected', status: 400, code: 100, detail: 'Unsupported get request' } });
    await call(`code=c&state=${STATE}`);
    const address = 'https://graph.facebook.com/v25.0/me/accounts?access_token=kept-out-of-the-log';
    state.listPages.mockResolvedValueOnce({ ok: false, error: { kind: 'unreachable', detail: `connection lost: ${address}` } });
    await call(`code=c&state=${STATE}`);
    expect(state.told).toEqual([
      ['account.sign-in', '[publishing] meta sign-in, exchanging the code: rejected (HTTP 400, code 100): This authorization code has been used', 'error', { platform: 'meta', kind: 'rejected' }],
      ['account.sign-in', '[publishing] meta sign-in, listing the Pages: rejected (HTTP 400, code 100): Unsupported get request', 'error', { platform: 'meta', kind: 'rejected' }],
      ['account.sign-in', '[publishing] meta sign-in, listing the Pages: unreachable: connection lost: https://graph.facebook.com/v25.0/me/accounts', 'warning', { platform: 'meta', kind: 'unreachable' }],
    ]);
  });
});
