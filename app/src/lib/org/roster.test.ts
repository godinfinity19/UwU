import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';
import { serverLog } from '@/test/server-log';

import { loadRoster } from './roster';

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));

const ORG = '11111111-1111-4111-8111-111111111111';
const refused = { code: '57014', message: 'canceling statement due to statement timeout' };

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.tables.memberships = [{ org_id: ORG, user_id: 'u-1', role: 'owner', created_at: '2026-12-01T00:00:00Z' }];
  state.db.tables.profiles = [{ user_id: 'u-1', full_name: 'Nour', email: 'nour@example.com' }];
  state.db.tables.invitations = [{ id: 'i-1', org_id: ORG, email: 'new@example.com', role: 'member', token: 't', invited_by: 'u-1', expires_at: '2099-01-01T00:00:00Z', created_at: '2026-12-01T00:00:00Z', accepted_at: null, revoked_at: null }];
});

describe('the roster', () => {
  it('reads both lists whole', async () => {
    const roster = await loadRoster(ORG, 'owner');
    expect(roster).toMatchObject({ members: [{ name: 'Nour' }], invites: [{ id: 'i-1' }], pendingCount: 1, unread: { names: false, invites: false } });
  });

  it('says the names were not read, and never hands on nameless people as the truth', async () => {
    const logged = serverLog();
    state.db.failures['profiles:select'] = refused;
    expect((await loadRoster(ORG, 'owner')).unread).toEqual({ names: true, invites: false });
    expect(logged()).toContain('57014');
  });

  it('says the invitations were not read, never that there are none', async () => {
    const logged = serverLog();
    state.db.failures['invitations:select'] = refused;
    expect(await loadRoster(ORG, 'owner')).toMatchObject({ invites: [], pendingCount: null, unread: { names: false, invites: true } });
    expect(logged()).toContain('57014');
  });

  it('offers no link the door would refuse: a sender who left, erased their account or may not send it, or time run out', async () => {
    const [sent] = state.db.tables.invitations ?? [];
    state.db.tables.memberships?.push({ org_id: ORG, user_id: 'u-2', role: 'admin', created_at: '2026-12-02T00:00:00Z' });
    state.db.tables.invitations = [
      { ...sent, id: 'erased', invited_by: null },
      { ...sent, id: 'left', invited_by: 'u-gone' },
      { ...sent, id: 'above', invited_by: 'u-2', role: 'owner' },
      { ...sent, id: 'old', expires_at: '2020-01-01T00:00:00Z' },
      { ...sent, id: 'good', invited_by: 'u-2' },
    ];
    const roster = await loadRoster(ORG, 'owner');
    expect(roster.invites.map((invite) => invite.id)).toEqual(['good']);
    expect(roster.pendingCount).toBe(1);
  });
});
