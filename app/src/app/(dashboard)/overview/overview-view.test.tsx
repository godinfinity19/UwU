import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { MESSAGES } from '@/lib/messages';
import { PrefsProvider } from '@/lib/prefs';
import { deriveWorkspace } from '@/lib/workspace/derive';
import { EMPTY_WORKSPACE } from '@/lib/workspace/types';

import { OverviewView } from './overview-view';

const read = vi.hoisted(() => ({ incomplete: false, dropped: 0 }));
vi.mock('@/lib/workspace/provider', () => ({
  useWorkspace: () => ({ view: deriveWorkspace(EMPTY_WORKSPACE, new Date('2026-12-25T00:00:00Z')), stateOf: () => 'empty', ...read }),
}));
vi.mock('@/app/(dashboard)/workflows/upload/upload-provider', () => ({ useUploads: () => ({ uploadOf: () => undefined }) }));

const drawn = (): string =>
  renderToStaticMarkup(
    <PrefsProvider initialLocale="en">
      <OverviewView />
    </PrefsProvider>,
  );

describe('the overview’s "needs attention"', () => {
  it.each<[boolean, number, boolean]>([
    [false, 0, true],
    [true, 0, false],
    [false, 1, false],
  ])('says all clear only over a whole read (incomplete %s, dropped %s)', (incomplete, dropped, allClear) => {
    Object.assign(read, { incomplete, dropped });
    expect(drawn().includes(MESSAGES.en['ov.alerts.none'])).toBe(allClear);
  });
});
