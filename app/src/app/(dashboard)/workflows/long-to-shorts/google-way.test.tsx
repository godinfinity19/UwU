import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { GoogleView } from '@/lib/google-way/view';
import { MESSAGES } from '@/lib/messages';
import type { MemberRole } from '@/lib/org/types';
import { PrefsProvider } from '@/lib/prefs';
import type { ConfirmDialog as Confirm } from '@/components/ui/Confirm';
import type * as ModalModule from '@/components/ui/Modal';

import type * as Sources from '../clips-source';

import { GoogleBand } from './google-band';
import { GoogleConsent } from './google-consent';

/** What Google hands over, as the page draws it: the consent's window, the videos on their way, and the way to end it. */

const LOCALES = ['en', 'ar'] as const;
type Locale = (typeof LOCALES)[number];
const state = vi.hoisted(() => ({ role: 'owner' as MemberRole, confirm: null as unknown }));
/**
 * The band is drawn from what a read brings back, so in the browser, after the page was taken over. The tests have no
 * document to hydrate in: `useSyncExternalStore` is told to answer as it does there (as `steady-id.test.ts` does).
 */
const page = vi.hoisted(() => ({ takenOver: true }));

vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>();
  const useStore: typeof react.useSyncExternalStore = (subscribe, inBrowser, onServer) =>
    page.takenOver ? inBrowser() : react.useSyncExternalStore(subscribe, inBrowser, onServer);
  return { ...react, useSyncExternalStore: useStore };
});

vi.mock('@/lib/org/role-context', () => ({ useRole: () => state.role }));
vi.mock('../clips-source', async (original) => ({ ...(await original<typeof Sources>()), useClipsSource: () => ({ google: {} }) }));
// a dialog is portalled, which a server render leaves out: its shell is drawn in place
vi.mock('@/components/ui/Modal', async (original) => ({
  ...(await original<typeof ModalModule>()),
  Modal: ({ title, sub, children, footer }: { title: string; sub?: string; children: ReactNode; footer: ReactNode }) => (
    <>
      <h2>{title}</h2>
      {sub}
      {children}
      {footer}
    </>
  ),
}));
vi.mock('@/components/ui/Confirm', () => ({
  ConfirmDialog: (props: Parameters<typeof Confirm>[0]) => {
    state.confirm = props;
    return null;
  },
}));

const read = (html: string): string => html.replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll(/[\u2066-\u2069]/g, '');
const render = (node: ReactNode, locale: Locale): string => read(renderToStaticMarkup(<PrefsProvider initialLocale={locale}>{node}</PrefsProvider>));
const none = (): void => {};

beforeEach(() => {
  state.role = 'owner';
  page.takenOver = true;
});

describe('the window before Google’s own', () => {
  const window = (locale: Locale): string => render(<GoogleConsent video={{ videoRowId: 'row', channel: 'The shop' }} onClose={none} />, locale);

  it.each(LOCALES)('says in %s what is taken, what for, how long it takes and lasts, whose account it is, and only its button goes on', (locale) => {
    const html = window(locale);
    const words = MESSAGES[locale];
    for (const key of ['title', 'lead', 'use', 'wait', 'long', 'account', 'go'] as const) expect(html).toContain(words[`google.consent.${key}`]);
    expect(html).toContain(words['google.consent.what'].replace('{channel}', 'The shop'));
    expect(html).not.toContain('accounts.google.com');
  });

  it('offers no button to someone who may not connect the workspace’s accounts, and says who may', () => {
    state.role = 'member';
    expect(window('en')).toContain(MESSAGES.en['google.consent.ask']);
    expect(window('en')).not.toContain(MESSAGES.en['google.consent.go']);
  });
});

describe('what stands under the field', () => {
  const waits = (standing: GoogleView['waits'][number]['standing']): GoogleView => ({ grants: [], waits: [{ jobId: 'j', title: 'Opening day', picture: '/p', standing }] });
  const band = (view: GoogleView | null, locale: Locale = 'en', said: 'given' | 'denied' | null = null): string =>
    render(<GoogleBand way={{ view, refresh: none, stop: async () => null }} said={said} onAddFile={none} />, locale);

  it('is nothing at all while there is nothing to say', () => {
    expect(band(null)).toBe('');
    expect(band({ grants: [], waits: [] })).toBe('');
  });

  it.each(['soon', 'preparing', 'next-day', 'ready'] as const)('says what a video waits for in both languages: %s, with its hour where it has one', (kind) => {
    const hasHour = kind === 'preparing' || kind === 'next-day';
    for (const locale of LOCALES) {
      const html = band(waits({ kind, until: hasHour ? '2026-12-31T12:00:00.000Z' : null }), locale);
      expect(html).toContain('Opening day');
      for (const part of MESSAGES[locale][`google.wait.${kind}`].split('{when}')) expect(html).toContain(part);
      expect(html).not.toContain('{when}');
      if (hasHour) expect(html).toMatch(/\d{2}:\d{2}/);
      expect(html).toContain(MESSAGES[locale]['google.waits.close']);
      expect(html).not.toContain(MESSAGES[locale]['google.waits.add']);
    }
  });

  it('writes neither an hour nor a sentence with a gap in it where a server draws the band: the hour is the reader’s clock', () => {
    page.takenOver = false;
    for (const locale of LOCALES) {
      const html = band(waits({ kind: 'preparing', until: '2026-12-31T12:00:00.000Z' }), locale);
      expect(html).toContain('Opening day');
      expect(html).not.toMatch(/\d{2}:\d{2}/);
      expect(html).not.toContain(MESSAGES[locale]['google.wait.preparing'].split('{when}')[0]);
      // a wait that names no hour has nothing to wait for
      expect(band(waits({ kind: 'soon', until: null }), locale)).toContain(MESSAGES[locale]['google.wait.soon']);
    }
  });

  it('says why a video will not come, and leads to its file', () => {
    for (const locale of LOCALES) {
      const html = band(waits({ kind: 'stopped', why: 'google.why.account' }), locale);
      expect(html).toContain(MESSAGES[locale]['google.why.account']);
      expect(html).toContain(MESSAGES[locale]['google.waits.add']);
      expect(html).not.toContain(MESSAGES[locale]['google.waits.close']);
    }
  });

  it('names the channel and the day the permission ends, and lets whoever may give it end it', () => {
    const view: GoogleView = { grants: [{ channelId: 'UC', channel: 'The shop', until: '2027-04-22T12:00:00.000Z' }, { channelId: 'UC2', channel: 'Nile', until: null }], waits: [] };
    expect(band(view)).toContain('Google hands over the videos of The shop until');
    expect(band(view)).toContain('2027');
    expect(band(view)).toContain('Google hands over the videos of Nile.');
    expect(band(view)).toContain(`${MESSAGES.en['google.grant.stop']}<`);
    state.role = 'member';
    expect(band(view)).not.toContain(`${MESSAGES.en['google.grant.stop']}<`);
  });

  it('says before the press that Google may end the YouTube connection too', () => {
    for (const locale of LOCALES) {
      band(waits({ kind: 'soon', until: null }), locale);
      expect(state.confirm).toMatchObject({ body: MESSAGES[locale]['google.leave.body'], open: false });
      expect(MESSAGES[locale]['google.leave.body']).toContain('YouTube');
    }
  });

  it('says how the person came back from Google', () => {
    expect(band(null, 'en', 'given')).toContain(MESSAGES.en['google.said.given']);
    expect(band(null, 'ar', 'denied')).toContain(MESSAGES.ar['google.said.denied']);
  });
});
