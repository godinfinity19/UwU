import type { JSX } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MESSAGES, type MessageKey } from '@/lib/messages';
import { RoleProvider } from '@/lib/org/role-context';
import type { MemberRole } from '@/lib/org/types';
import { PrefsProvider } from '@/lib/prefs';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * The billing page (W-222 (h)): the page it always was, and beside it what the organization holds, only when it was
 * granted something. The first test's record was taken from the page before it could show rights, so an organization
 * that was granted nothing sees that page to the letter; a copy change to the rest of the page updates it on purpose.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const NOW = Date.parse('2026-12-24T10:00:00Z');
const DAY = 86_400_000;
const installId = (n: number): string => `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`;

/** `presses` holds each remove button's work, by the workflow it names: the undo button waits five seconds first */
const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase, warned: [] as string[], presses: new Map<string, () => Promise<boolean | undefined>>() }));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: () => undefined }));
vi.mock('@/lib/org/active', () => ({ getPageOrg: async () => ({ orgId: ORG, role: 'owner' }), getActiveOrg: async () => ({ orgId: ORG, role: 'owner' }) }));

vi.mock('@/components/ui/UndoButton', () => ({
  UndoButton: ({ label, context = '', onCommit }: { label: string; context?: string; onCommit: () => Promise<boolean | undefined> }) => {
    state.presses.set(context, onCommit);
    return <button type="button">{label}</button>;
  },
}));

const { default: BillingPage } = await import('./page');

type Locale = 'en' | 'ar';
const drawn = async (locale: Locale, role: MemberRole = 'owner'): Promise<string> => {
  const page: JSX.Element = await BillingPage();
  return renderToStaticMarkup(
    <PrefsProvider initialLocale={locale}>
      <RoleProvider role={role}>{page}</RoleProvider>
    </PrefsProvider>,
  );
};
const words = (locale: Locale, key: MessageKey): string => MESSAGES[locale][key];
/** the words of the page alone, one space between them, without the marks that keep a value's direction */
const textOf = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/[\u2066-\u2069]/g, '').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

const grant = (id: string, body: Row): Row => ({ id: 1, key: `evt-${id}`, org_id: ORG, grant_id: id, kind: 'granted', body: { source: 'test', endsAt: null, ...body } });
const PACKAGE = grant('grant-7', { products: [], allowance: { ceiling: 'medium', units: 6 }, endsAt: NOW + 30 * DAY });
const smaller: Row = {
  id: 2,
  key: 'evt-smaller',
  org_id: ORG,
  grant_id: 'grant-7',
  kind: 'changed',
  body: { from: NOW + 5 * DAY, products: [], allowance: { ceiling: 'medium', units: 3 } },
};
const install = (n: number, product: string): Row => ({
  id: installId(n),
  org_id: ORG,
  product,
  grant_id: 'grant-7',
  tier: 'medium',
  units: 3,
  revision: n,
  installed_at: `2026-12-0${n}T10:00:00+00:00`,
  removed_at: null,
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  state.db = fakeDatabase();
  state.warned = [];
  state.presses.clear();
  vi.spyOn(console, 'warn').mockImplementation((line: string) => void state.warned.push(line));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the billing page of an organization that was granted nothing', () => {
  it.each(['en', 'ar'] as const)('is the page it was before there were rights to show, in %s', async (locale) => {
    expect(await drawn(locale)).toMatchSnapshot();
  });

  it('asks for its own grants, and for nothing else', async () => {
    await drawn('en');
    expect(state.db.queries.map(({ table, filters }) => [table, filters])).toEqual([['grant_events', [['org_id', 'eq', ORG]]]]);
    expect(state.warned).toEqual([]);
  });

  it('is the same page while its database has no record of grants or of installs yet, with one line in the server’s log', async () => {
    const today = await drawn('en');
    state.db.failures.grant_events = { code: 'PGRST205', message: 'not in the schema cache' };
    expect(await drawn('en')).toBe(today);
    expect(state.warned).toHaveLength(1);
    state.db.failures = { product_installs: { code: 'PGRST205', message: 'not in the schema cache' } };
    state.db.tables.grant_events = [PACKAGE];
    expect(await drawn('en')).toBe(today);
    expect(state.warned).toHaveLength(2);
  });
});

describe('the billing page of an organization that was granted something', () => {
  it.each(['en', 'ar'] as const)('says the package, its reference, until when, its units in use and its workflows, and no price, in %s', async (locale) => {
    state.db.tables.grant_events = [PACKAGE];
    state.db.tables.product_installs = [install(1, 'daily-report')];
    const text = textOf(await drawn(locale));
    expect(text).toContain(words(locale, 'bill.rights.title'));
    expect(text).toContain('grant-7');
    expect(text).toContain({ en: 'Until 23 Jan 2027', ar: 'حتى 23 يناير 2027' }[locale]);
    expect(text).toContain({ en: 'Units used: 3 of 6', ar: 'الوحدات المستخدمة: 3 من 6' }[locale]);
    expect(text).toContain(words(locale, 'tpl.daily-report.name'));
    expect(text).toContain(words(locale, 'bill.rights.active'));
    expect(text).not.toMatch(/[$€£]|USD|EGP|ج\.م|جنيه|دولار/);
    // what the page says to everyone is still there
    expect(text).toContain(words(locale, 'bill.notice'));
  });

  it('names the products a grant gives, with no units and no end when it has none', async () => {
    state.db.tables.grant_events = [grant('grant-8', { products: ['content-repost'], allowance: null })];
    const text = textOf(await drawn('en'));
    expect(text).toContain('Long to Shorts');
    expect(text).toContain(words('en', 'bill.rights.noEnd'));
    expect(text).not.toContain('Units used');
  });

  it('tells the customer a smaller package is coming, and to choose which workflows stay', async () => {
    state.db.tables.grant_events = [PACKAGE, smaller];
    state.db.tables.product_installs = [install(1, 'content-repost'), install(2, 'daily-report')];
    const text = textOf(await drawn('en'));
    expect(text).toContain('This changes on 29 Dec 2026');
    expect(text).toContain('Units from that day: 3');
    expect(text).toContain(words('en', 'bill.rights.choose'));
    expect(text).toMatch(/Long to Shorts Units: 3 Active .*Daily report Units: 3 Pauses on 29 Dec 2026/);
  });

  it('says the change, and asks for no choice, when every workflow stays', async () => {
    state.db.tables.grant_events = [PACKAGE, smaller];
    state.db.tables.product_installs = [install(1, 'content-repost')];
    const text = textOf(await drawn('en'));
    expect(text).toContain('This changes on 29 Dec 2026');
    expect(text).not.toContain(words('en', 'bill.rights.choose'));
    expect(text).not.toContain('Pauses on');
  });

  it('says a workflow is paused, and what that means, once the smaller package is in force', async () => {
    state.db.tables.grant_events = [PACKAGE, { ...smaller, body: { ...(smaller.body as Row), from: NOW } }];
    state.db.tables.product_installs = [install(1, 'content-repost'), install(2, 'daily-report')];
    const text = textOf(await drawn('en'));
    expect(text).toContain('Units used: 6 of 3');
    expect(text).toMatch(/Daily report Units: 3 Paused/);
    expect(text).toContain(words('en', 'bill.rights.pausedMeans'));
  });

  it('offers to remove a workflow only to who manages billing, and tells the others who chooses', async () => {
    state.db.tables.grant_events = [PACKAGE, smaller];
    state.db.tables.product_installs = [install(1, 'content-repost'), install(2, 'daily-report')];
    const removes = (html: string): number => html.match(/<button/g)?.length ?? 0;
    const owner = await drawn('en', 'owner');
    expect(removes(owner)).toBe(2);
    expect(owner).not.toContain(words('en', 'bill.rights.choose.other'));
    for (const role of ['admin', 'member', 'viewer'] as const) {
      const html = await drawn('en', role);
      expect(removes(html), role).toBe(0);
      expect(textOf(html), role).toContain(words('en', 'bill.rights.choose.other'));
      expect(textOf(html), role).toContain('Units used: 6 of 6');
    }
  });

  it('removes the workflow whose button was pressed, and no other', async () => {
    state.db.tables.grant_events = [PACKAGE];
    state.db.tables.product_installs = [install(1, 'content-repost'), install(2, 'daily-report')];
    state.db.functions.product_uninstall = () => ({ data: 'removed', error: null });
    await drawn('en');
    state.presses.get('Daily report')?.();
    await vi.waitFor(() => expect(state.db.calls.map(({ fn, args }) => [fn, args])).toEqual([['product_uninstall', { p_org: ORG, p_install: installId(2) }]]));
  });

  it.each<[string, boolean]>([['removed', true], ['not_found', false]])('answers its button whether it was done: %s', async (database, done) => {
    state.db.tables.grant_events = [PACKAGE];
    state.db.tables.product_installs = [install(2, 'daily-report')];
    state.db.functions.product_uninstall = () => (done ? { data: database, error: null } : { data: null, error: { code: '08006', message: 'connection failure' } });
    await drawn('en');
    await expect(state.presses.get('Daily report')?.()).resolves.toBe(done);
  });

  it.each(['grant_events', 'product_installs'])('says that part could not be read when %s does not answer, and names no table', async (table) => {
    state.db.tables.grant_events = [PACKAGE];
    state.db.failures[table] = { code: '08006', message: 'connection failure' };
    for (const locale of ['en', 'ar'] as const) {
      const html = await drawn(locale);
      expect(textOf(html)).toContain(words(locale, 'bill.rights.unread'));
      expect(textOf(html)).toContain(words(locale, 'bill.notice'));
      expect(html).not.toMatch(/grant_events|product_installs|08006/);
    }
  });
});
