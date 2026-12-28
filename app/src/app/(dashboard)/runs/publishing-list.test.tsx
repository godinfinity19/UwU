import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PrefsProvider } from '@/lib/prefs';
import type { Publication } from '@/lib/publishing/publications';
import { deriveWorkspace } from '@/lib/workspace/derive';
import { EMPTY_WORKSPACE } from '@/lib/workspace/types';

import { PublishingList } from './publishing-list';
import type { FeedAccount } from './publishing-feed';

/**
 * The tests have no document to hydrate in. React's server renderer gives the server's page as it is; for the moment
 * after the page was taken over, `useSyncExternalStore` is told to answer as it does in the browser (as
 * `steady-id.test.ts` does). That no page is thrown away in a real browser is the UI gate's to show, whose reader
 * keeps another clock than the server (`scripts/ui-check-reader.mjs`).
 */
const page = vi.hoisted(() => ({ takenOver: false }));

vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>();
  const useStore: typeof react.useSyncExternalStore = (subscribe, inBrowser, onServer) =>
    page.takenOver ? inBrowser() : react.useSyncExternalStore(subscribe, inBrowser, onServer);
  return { ...react, useSyncExternalStore: useStore };
});

vi.mock('@/lib/workspace/provider', () => ({
  useWorkspace: () => ({ view: deriveWorkspace(EMPTY_WORKSPACE, new Date('2026-11-18T12:00:00Z')) }),
}));

const PAGE: FeedAccount = { id: 'a1', platform: 'facebook', name: 'Corner Shop' };

const held: Publication = {
  id: 'p1',
  accountId: PAGE.id,
  runId: 'r1',
  clipNumber: 1,
  status: 'scheduled',
  permalink: null,
  error: null,
  scheduledFor: '2026-11-20T16:30:00.000Z',
  updatedAt: '2026-11-18T11:55:00.000Z',
};

const drawn = (): string =>
  renderToStaticMarkup(
    <PrefsProvider initialLocale="en">
      <PublishingList feed={{ accounts: [PAGE], publications: [held] }} />
    </PrefsProvider>,
  );

describe('a publication that waits for its time', () => {
  beforeEach(() => {
    page.takenOver = false;
  });

  it('is named with no hour in the page the server writes, since only the reader’s browser has their clock', () => {
    const markup = drawn();
    expect(markup).toContain('Corner Shop');
    // A server that wrote the hour by its own clock would write another one than the browser, and React
    // throws such a page away (#418, BUG-128).
    expect(markup).not.toMatch(/\d{1,2}:\d{2}/);
  });

  it('says its hour once the page was taken over', () => {
    page.takenOver = true;
    // 16:30 UTC: the minute is 30, or 00, 15 or 45 where a zone stands a part of an hour from UTC
    expect(drawn()).toMatch(/At [^<]*\b\d{2}:(30|00|15|45)\b/);
  });
});
