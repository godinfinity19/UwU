import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { MESSAGES } from '@/lib/messages';
import { RoleProvider } from '@/lib/org/role-context';
import { PrefsProvider } from '@/lib/prefs';
import { deriveWorkspace } from '@/lib/workspace/derive';
import { EMPTY_WORKSPACE } from '@/lib/workspace/types';

import { EnginesView } from './engines-view';

const read = vi.hoisted(() => ({ connectionsUnread: false }));
vi.mock('@/lib/workspace/provider', () => ({
  useWorkspace: () => ({ view: deriveWorkspace(EMPTY_WORKSPACE, new Date('2026-12-25T00:00:00Z')), ...read }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, refresh: () => undefined }) }));
vi.mock('@/components/ui/DegradedNotice', () => ({ DegradedNotice: () => null }));
vi.mock('@/components/motion/Reveal', () => ({ RevealGroup: ({ children }: { children: React.ReactNode }) => children, RevealItem: ({ children }: { children: React.ReactNode }) => children }));

const drawn = (): string =>
  renderToStaticMarkup(
    <PrefsProvider initialLocale="en">
      <RoleProvider role="owner">
        <EnginesView />
      </RoleProvider>
    </PrefsProvider>,
  );

describe('Engines over connections that could not be read', () => {
  it('does not say an engine is not connected', () => {
    expect(drawn()).toContain(MESSAGES.en['eng.noConnections']);
    read.connectionsUnread = true;
    expect(drawn()).not.toContain(MESSAGES.en['eng.noConnections']);
    expect(drawn()).toContain(MESSAGES.en['state.incomplete.title']);
  });

  it('offers to connect only over connections that were read', () => {
    read.connectionsUnread = false;
    expect(drawn()).toContain('<button');
    read.connectionsUnread = true;
    expect(drawn()).not.toContain('<button');
  });
});
