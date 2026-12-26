import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { MESSAGES } from '@/lib/messages';
import { PrefsProvider } from '@/lib/prefs';
import { deriveWorkspace } from '@/lib/workspace/derive';
import { EMPTY_WORKSPACE } from '@/lib/workspace/types';

import { Sidebar } from './Sidebar';

const read = vi.hoisted(() => ({ connectionsUnread: false }));
vi.mock('@/lib/workspace/provider', () => {
  const view = () => deriveWorkspace(EMPTY_WORKSPACE, new Date('2026-12-25T00:00:00Z'));
  return { useView: view, useWorkspace: () => ({ view: view(), ...read }) };
});
vi.mock('next/navigation', () => ({ usePathname: () => '/overview', useRouter: () => ({ push: () => undefined, refresh: () => undefined }) }));
vi.mock('./AccountMenu', () => ({ AccountMenu: () => null }));
vi.mock('@/components/uwu/useMascot', () => ({ useMascot: () => ({ flash: () => undefined }) }));

const drawn = (): string =>
  renderToStaticMarkup(
    <PrefsProvider initialLocale="en">
      <Sidebar userName="A" email="a@example.test" handle={null} avatarUrl={null} role="owner" platformAdmin={false} />
    </PrefsProvider>,
  );

describe('the rail over connections that could not be read', () => {
  it('does not say no engine is online', () => {
    expect(drawn()).toContain(MESSAGES.en['rail.engines.off']);
    read.connectionsUnread = true;
    expect(drawn()).not.toContain(MESSAGES.en['rail.engines.off']);
    expect(drawn()).toContain(MESSAGES.en['state.incomplete.title']);
  });
});
