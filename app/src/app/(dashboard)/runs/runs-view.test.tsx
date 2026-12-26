import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { MESSAGES } from '@/lib/messages';
import { PrefsProvider } from '@/lib/prefs';
import { deriveWorkspace } from '@/lib/workspace/derive';
import { EMPTY_WORKSPACE } from '@/lib/workspace/types';

import { RunsView } from './runs-view';

const read = vi.hoisted(() => ({ runsUnread: false, connectionsUnread: false }));
vi.mock('@/lib/workspace/provider', () => ({
  useWorkspace: () => ({ view: deriveWorkspace(EMPTY_WORKSPACE, new Date('2026-12-25T00:00:00Z')), stateOf: () => 'empty', toast: () => undefined, retry: () => undefined, ...read }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, refresh: () => undefined }), usePathname: () => '/' }));
vi.mock('@/app/(dashboard)/engines/use-workflow-viewer', () => ({ useWorkflowViewer: () => ({ open: () => undefined, viewer: null }) }));
vi.mock('@/components/uploads/upload-provider', () => ({ useUploads: () => ({ uploadOf: () => undefined }) }));
vi.mock('@/app/(dashboard)/workflows/use-followed-runs', () => ({ useFollowedRuns: () => new Map() }));
vi.mock('@/components/ui/DegradedNotice', () => ({ DegradedNotice: () => null }));

const drawn = (): string =>
  renderToStaticMarkup(
    <PrefsProvider initialLocale="en">
      <RunsView />
    </PrefsProvider>,
  );

describe('Processing over runs that could not be read', () => {
  it('does not say there is no run', () => {
    expect(drawn()).toContain(MESSAGES.en['runs.none.title']);
    read.runsUnread = true;
    expect(drawn()).not.toContain(MESSAGES.en['runs.none.title']);
    expect(drawn()).toContain(MESSAGES.en['state.incomplete.title']);
  });
});

describe('Processing over engines that could not be read', () => {
  it('does not say no engine is connected', () => {
    Object.assign(read, { runsUnread: false, connectionsUnread: false });
    expect(drawn()).toContain(MESSAGES.en['runs.none.noEngine']);
    read.connectionsUnread = true;
    expect(drawn()).not.toContain(MESSAGES.en['runs.none.noEngine']);
  });
});
