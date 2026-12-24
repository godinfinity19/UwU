import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { MemberRole } from '@/lib/org/types';
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

/**
 * Removing a workflow from what an organization holds (W-222 (h)), at the action's boundary: the role is checked before
 * anything is asked of the database, the organization is the session's own and never the browser's, and the page is
 * drawn again only when something changed.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const INSTALL = '33333333-3333-4333-8333-000000000001';

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, role: 'owner' as MemberRole, redrawn: [] as string[] }));

vi.mock('next/cache', () => ({ revalidatePath: (path: string) => void state.redrawn.push(path) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: () => undefined }));
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }));

const { removeHeldWorkflow } = await import('./actions');

const doorSays = (data: unknown, error: { code: string; message: string } | null = null): void => {
  state.db.functions.product_uninstall = () => ({ data, error });
};
const doorCalls = () => state.db.calls.filter((call) => call.fn === 'product_uninstall');

beforeEach(() => {
  state.db = fakeDatabase();
  state.role = 'owner';
  state.redrawn = [];
  doorSays('removed');
});

describe('removing a workflow from a package', () => {
  it('removes the session’s own organization’s install, and draws the page again', async () => {
    expect(await removeHeldWorkflow(INSTALL)).toEqual({ ok: true, key: 'bill.rights.removed' });
    expect(doorCalls().map((call) => call.args)).toEqual([{ p_org: ORG, p_install: INSTALL }]);
    expect(state.redrawn).toEqual(['/billing']);
  });

  it.each(['admin', 'member', 'viewer'] as const)('refuses %s, who does not manage billing, before the database is asked', async (role) => {
    state.role = role;
    expect(await removeHeldWorkflow(INSTALL)).toEqual({ ok: false, key: 'err.forbidden' });
    expect(doorCalls()).toEqual([]);
  });

  it.each([null, '', 'grant-7', { id: INSTALL }])('refuses %j, which names no install', async (id) => {
    expect(await removeHeldWorkflow(id)).toEqual({ ok: false, key: 'err.invalid' });
    expect(doorCalls()).toEqual([]);
  });

  it('says an install that is not the organization’s is not there', async () => {
    doorSays('missing');
    expect(await removeHeldWorkflow(INSTALL)).toEqual({ ok: false, key: 'err.notFound' });
  });

  it('says nothing was changed when the database did not answer, and draws nothing again', async () => {
    doorSays(null, { code: '08006', message: 'connection failure' });
    expect(await removeHeldWorkflow(INSTALL)).toEqual({ ok: false, key: 'err.unexpected' });
    expect(state.redrawn).toEqual([]);
  });
});
