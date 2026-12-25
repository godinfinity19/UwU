import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MESSAGES } from '@/lib/messages';
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';
import { serverLog } from '@/test/server-log';

import InvitePage from './page';

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }));
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/locale-server', () => ({ readLocale: async () => 'en' }));
vi.mock('@/lib/urls', () => ({ dashboardUrl: () => 'https://dashboard.example.com' }));
vi.mock('@/lib/org/actions', () => ({ acceptInvite: vi.fn() }));
vi.mock('@/lib/org/invitations', () => ({ INVITATION_PROBLEMS: ['invite.err.invalid'], checkInvitation: async () => ({ ok: true, invite: { org_id: 'o-1', email: 'new@example.com', role: 'member' } }) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));

const page = async (): Promise<string> => renderToStaticMarkup(await InvitePage({ params: Promise.resolve({ token: 't' }), searchParams: Promise.resolve({}) }));
const text = (key: keyof (typeof MESSAGES)['en']): string => MESSAGES.en[key].replaceAll("'", '&#x27;');

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.user = { id: 'u-1' };
  state.db.tables.organizations = [{ id: 'o-1', name: 'Acme', slug: 'acme' }];
});

describe('the invitation page', () => {
  it('names the workspace it is for, with the button to accept', async () => {
    const html = await page();
    expect(html).toContain('Acme');
    expect(html).toContain(text('invite.accept'));
  });

  it('says it could not read which workspace, and asks nobody to join a stand-in', async () => {
    const logged = serverLog();
    state.db.failures['organizations:select'] = { code: '57014', message: 'canceling statement due to statement timeout' };
    const html = await page();
    expect(html).toContain(text('invite.err.unread'));
    expect(html).not.toContain(text('invite.accept'));
    expect(logged()).toContain('57014');
  });
});
