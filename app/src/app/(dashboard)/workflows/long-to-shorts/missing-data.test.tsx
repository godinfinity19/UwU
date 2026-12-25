import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MESSAGES } from '@/lib/messages';
import { PrefsProvider } from '@/lib/prefs';
import { RoleProvider } from '@/lib/org/role-context';
import { deriveWorkspace } from '@/lib/workspace/derive';
import { EMPTY_WORKSPACE } from '@/lib/workspace/types';

import { ClipsSetUp, ClipsTarget } from '../clips-set-up';
import { LongToShortsView } from './long-to-shorts-view';
import { WhereRow } from './other-tabs';

const workspace = vi.hoisted(() => ({ installsUnread: false }));
vi.mock('@/lib/workspace/provider', () => ({
  useWorkspace: () => ({ view: deriveWorkspace(EMPTY_WORKSPACE, new Date('2026-12-25T00:00:00Z')), installsUnread: workspace.installsUnread, toast: () => undefined, retry: () => undefined }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, refresh: () => undefined }), usePathname: () => '/' }));
// the view's own parts are not under test: only what it puts above them
vi.mock('@/components/ui/DegradedNotice', () => ({ DegradedNotice: () => 'THE-NOTICE' }));
vi.mock('@/components/shell/WorkflowHeader', () => ({ WorkflowHeader: () => null }));
vi.mock('@/components/platforms/PlatformTheme', () => ({ PlatformTheme: ({ children }: { children: ReactNode }) => children, PlatformTile: () => null }));
vi.mock('@/components/motion/Reveal', () => ({ RevealGroup: ({ children }: { children: ReactNode }) => children, RevealItem: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/components/tour/Tour', () => ({ Tour: () => null }));
vi.mock('./add-content', () => ({ AddContent: () => null, TOUR_PARTS: {} }));
vi.mock('./already-running', () => ({ AlreadyRunning: () => null }));
vi.mock('./art', () => ({ HeroArt: () => null }));
vi.mock('./google-band', () => ({ GoogleBand: () => null }));
vi.mock('./use-google-way', () => ({ useGoogleWay: () => ({ refresh: () => undefined }) }));
vi.mock('./use-one-video', () => ({ useOneVideo: () => ({ draft: { count: 1 }, fieldTurn: 0, alreadyRunning: null, consent: null }) }));
vi.mock('../use-clips-connections', () => ({ useClipsConnections: () => [] }));
vi.mock('../upload/upload-provider', () => ({ useUploads: () => ({ shown: null, show: () => undefined }) }));
vi.mock('@/lib/templates/content-repost/open-doors', () => ({ useDoorOpen: () => () => false }));

beforeEach(() => {
  workspace.installsUnread = false;
});

const drawn = (node: ReactNode): string =>
  renderToStaticMarkup(
    <PrefsProvider initialLocale="en">
      <RoleProvider role="owner">{node}</RoleProvider>
    </PrefsProvider>,
  );
const setUp = (): string =>
  drawn(
    <ClipsTarget connectionId="c1" label="My n8n">
      <ClipsSetUp again={false} onSetUp={() => undefined} />
    </ClipsTarget>,
  );

describe('Long to Shorts over data that could not be read', () => {
  it('carries the notice the other pages carry', () => {
    expect(drawn(<LongToShortsView openRun={null} />)).toContain('THE-NOTICE');
  });

  it('offers to set up only where the installs were read', () => {
    expect(setUp()).toContain('<button');
    workspace.installsUnread = true;
    expect(setUp()).not.toContain('<button');
    expect(setUp()).toContain(MESSAGES.en['state.incomplete.title']);
    expect(setUp()).not.toContain(MESSAGES.en['clips.setUp.needed']);
  });

  it('does not call an engine "not set up" while the installs could not be read', () => {
    const row = (): string => drawn(<WhereRow connection={{ id: 'c1', engine: 'n8n', label: 'My n8n' } as never} onSteps={() => undefined} />);
    expect(row()).toContain(MESSAGES.en['clips.module.notSetUp']);
    workspace.installsUnread = true;
    expect(row()).not.toContain(MESSAGES.en['clips.module.notSetUp']);
  });
});
