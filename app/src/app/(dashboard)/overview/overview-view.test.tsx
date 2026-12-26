import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { MESSAGES } from '@/lib/messages';
import { PrefsProvider } from '@/lib/prefs';
import { deriveWorkspace } from '@/lib/workspace/derive';
import { EMPTY_WORKSPACE } from '@/lib/workspace/types';

import { OverviewView } from './overview-view';

const read = vi.hoisted(() => ({ incomplete: false, dropped: 0, runsUnread: false, installsUnread: false, connectionsUnread: false, serversUnread: false }));
vi.mock('@/lib/workspace/provider', () => ({
  useWorkspace: () => ({ view: deriveWorkspace(EMPTY_WORKSPACE, new Date('2026-12-25T00:00:00Z')), stateOf: () => 'empty', ...read }),
}));
vi.mock('@/components/uploads/upload-provider', () => ({ useUploads: () => ({ uploadOf: () => undefined }) }));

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

describe('the overview over runs or installs that could not be read', () => {
  const none = (key: 'runs.none.title' | 'ov.runs.none' | 'ov.workflows.none'): boolean => drawn().includes(MESSAGES.en[key]);

  it('says neither "no runs yet" nor "none installed"', () => {
    Object.assign(read, { incomplete: false, dropped: 0, runsUnread: false, installsUnread: false });
    expect([none('runs.none.title'), none('ov.runs.none'), none('ov.workflows.none')]).toEqual([true, true, true]);
    Object.assign(read, { runsUnread: true, installsUnread: true });
    expect([none('runs.none.title'), none('ov.runs.none'), none('ov.workflows.none')]).toEqual([false, false, false]);
    expect(drawn()).toContain(MESSAGES.en['state.incomplete.title']);
  });
});

describe('the overview over engines or servers that could not be read', () => {
  const reset = { incomplete: false, dropped: 0, runsUnread: false, installsUnread: false, connectionsUnread: false, serversUnread: false };
  const says = (key: 'ov.engines.none' | 'ov.servers.none' | 'runs.none.noEngine' | 'ov.setup.title'): boolean => drawn().includes(MESSAGES.en[key]);

  it('says of neither that there is none', () => {
    Object.assign(read, reset);
    expect([says('ov.engines.none'), says('ov.servers.none')]).toEqual([true, true]);
    Object.assign(read, { connectionsUnread: true, serversUnread: true });
    expect([says('ov.engines.none'), says('ov.servers.none'), says('runs.none.noEngine')]).toEqual([false, false, false]);
  });

  it.each(['connectionsUnread', 'installsUnread', 'runsUnread'] as const)('does not count the setup steps left over %s', (unread) => {
    Object.assign(read, reset);
    expect(says('ov.setup.title')).toBe(true);
    Object.assign(read, { [unread]: true });
    expect(says('ov.setup.title')).toBe(false);
  });

  it('writes no nought for what was not read', () => {
    Object.assign(read, reset, { connectionsUnread: true, serversUnread: true, installsUnread: true });
    expect(drawn()).not.toMatch(/>0<\/p>/);
  });
});
