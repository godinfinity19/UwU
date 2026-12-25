import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MESSAGES } from '@/lib/messages';
import { PrefsProvider } from '@/lib/prefs';
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

const ME = '11111111-1111-4111-8111-111111111111';
const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, locale: 'en' as 'en' | 'ar' }));

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }));
vi.mock('@/lib/locale-server', () => ({ readLocale: async () => state.locale }));
vi.mock('@/app/(dashboard)/account/account-form', () => ({ AccountForm: ({ handle }: { handle: string }) => <form data-handle={handle} /> }));
vi.mock('@/components/shell/PageHeader', () => ({ PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> }));

const { default: AccountPage } = await import('./page');
const drawn = async (): Promise<string> =>
  renderToStaticMarkup(<PrefsProvider initialLocale={state.locale}>{await AccountPage()}</PrefsProvider>);

beforeEach(() => {
  state.db = fakeDatabase();
  state.db.user = { id: ME };
  state.db.tables.profiles = [{ user_id: ME, display_name: 'Nour', handle: 'nour', email: 'nour@example.com' }];
  state.locale = 'en';
});

describe('the account page', () => {
  it('draws the form over the profile it read', async () => {
    expect(await drawn()).toContain('data-handle="nour"');
  });

  it.each(['en', 'ar'] as const)('says that the profile could not be read, and draws no form over it (%s)', async (locale) => {
    state.locale = locale;
    state.db.failures.profiles = { code: '08006', message: 'connection failure' };
    const html = await drawn();

    expect(html).not.toContain('<form');
    expect(html).toContain(MESSAGES[locale]['acct.unread']);
    expect(html).not.toContain('connection failure');
  });

  it.each(['en', 'ar'] as const)('keeps signing out and changing the password at hand when the profile is unread (%s)', async (locale) => {
    state.locale = locale;
    state.db.failures.profiles = { code: '08006', message: 'connection failure' };
    const html = await drawn();

    expect(html).toContain('href="/account/password"');
    expect(html).toContain(MESSAGES[locale]['acct.password.change']);
    expect(html).toContain(MESSAGES[locale]['acct.signOut']);
  });
});
