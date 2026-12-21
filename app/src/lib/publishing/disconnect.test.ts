import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * An account disconnected at `disconnectPublishingAccount`, the one door the Disconnect button and an account's
 * erasure go through: the row removed within its organisation, the grant revoked where the platform is signed in to
 * through its own OAuth and not for Meta's, and an account whose revoke throws stays disconnected and says so.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const CHANNEL = 'a0000000-0000-4000-8000-000000000011';
const PAGE = 'a0000000-0000-4000-8000-000000000012';

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  revoked: [] as Array<{ platform: string; access: string }>,
  revokeThrows: false,
}));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1'),
}));
vi.mock('./sign-in', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./sign-in')>()),
  revokeGrant: async (platform: string, tokens: { access: string }) => {
    if (state.revokeThrows) throw new Error('the platform did not answer');
    state.revoked.push({ platform, access: tokens.access });
  },
}));

const { disconnectPublishingAccount } = await import('./disconnect');

const account = (overrides: Row = {}): Row => ({
  id: CHANNEL,
  org_id: ORG,
  platform: 'youtube',
  external_id: 'UCa1b2c3d4e5f6g7h8i9j0kL',
  name: 'Corner Shop',
  parent_id: null,
  token_ciphertext: 'sealed(access-1)',
  refresh_ciphertext: 'sealed(refresh-1)',
  ...overrides,
});

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.tables.publishing_accounts = [account(), account({ id: PAGE, platform: 'facebook', external_id: '1234', name: 'Corner Shop Page', token_ciphertext: 'sealed(page-access)', refresh_ciphertext: null })];
  state.revoked = [];
  state.revokeThrows = false;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('disconnectPublishingAccount', () => {
  it('removes the account within its organisation and revokes its grant at its platform', async () => {
    expect(await disconnectPublishingAccount(ORG, CHANNEL)).toMatchObject({ name: 'Corner Shop', platform: 'youtube' });

    expect(state.db.tables.publishing_accounts?.map((row) => row.id)).toEqual([PAGE]);
    expect(state.revoked).toEqual([{ platform: 'youtube', access: 'access-1' }]);
    for (const query of state.db.queries) expect(query.filters).toContainEqual(['org_id', 'eq', ORG]);
  });

  it('revokes nothing for a Page, whose grant Meta’s sign-in does not hand back to us', async () => {
    expect(await disconnectPublishingAccount(ORG, PAGE)).toMatchObject({ platform: 'facebook' });

    expect(state.revoked).toEqual([]);
  });

  it('answers the account removed when its revoke throws, and the log names the account', async () => {
    state.revokeThrows = true;

    expect(await disconnectPublishingAccount(ORG, CHANNEL)).toMatchObject({ name: 'Corner Shop', platform: 'youtube' });

    expect(state.db.tables.publishing_accounts?.map((row) => row.id)).toEqual([PAGE]);
    const lines = vi.mocked(console.warn).mock.calls.map((call) => String(call[0]));
    expect(lines.some((line) => line.includes(CHANNEL) && line.includes('youtube'))).toBe(true);
  });

  it('answers not found for an account another organisation holds, and revokes nothing', async () => {
    expect(await disconnectPublishingAccount('99999999-9999-4999-8999-999999999999', CHANNEL)).toMatchObject({ ok: false, key: 'err.notFound' });

    expect(state.db.tables.publishing_accounts).toHaveLength(2);
    expect(state.revoked).toEqual([]);
  });
});
