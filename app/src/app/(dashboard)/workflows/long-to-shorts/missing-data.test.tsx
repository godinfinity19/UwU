import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MESSAGES } from '@/lib/messages';
import { PrefsProvider } from '@/lib/prefs';
import { RoleProvider } from '@/lib/org/role-context';
import { deriveWorkspace } from '@/lib/workspace/derive';
import { EMPTY_WORKSPACE } from '@/lib/workspace/types';

import { ClipsSetUp, ClipsTarget } from '../clips-set-up';
import { FullClipsControls } from './full-clips';
import { FullStoryXControls } from './full-storyx';
import { History } from './history';
import { Insights } from './insights';
import { LongToShortsView } from './long-to-shorts-view';
import { SettingsTab, WhereRow } from './other-tabs';

const workspace = vi.hoisted(() => ({ installsUnread: false, runsUnread: false, connectionsUnread: false }));
vi.mock('@/lib/workspace/provider', () => ({
  useWorkspace: () => ({ view: deriveWorkspace(EMPTY_WORKSPACE, new Date('2026-12-25T00:00:00Z')), installsUnread: workspace.installsUnread, runsUnread: workspace.runsUnread, connectionsUnread: workspace.connectionsUnread, toast: () => undefined, retry: () => undefined }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, refresh: () => undefined }), usePathname: () => '/' }));
// the view's own parts are not under test: only what it puts above them
vi.mock('@/components/ui/DegradedNotice', () => ({ DegradedNotice: () => 'THE-NOTICE' }));
vi.mock('@/components/shell/WorkflowHeader', () => ({ WorkflowHeader: () => null }));
vi.mock('@/components/platforms/PlatformTheme', () => ({ PlatformTheme: ({ children }: { children: ReactNode }) => children, PlatformTile: () => null, PlatformMark: () => null, usePlatformCycle: () => 'youtube' }));
vi.mock('@/components/motion/Reveal', () => ({ RevealGroup: ({ children }: { children: ReactNode }) => children, RevealItem: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/components/tour/Tour', () => ({ Tour: () => null }));
vi.mock('./add-content', () => ({ AddContent: () => null, TOUR_PARTS: {} }));
vi.mock('./already-running', () => ({ AlreadyRunning: () => null }));
vi.mock('./art', () => ({ HeroArt: () => null, ScreenArt: () => null, StackArt: () => null }));
vi.mock('./google-band', () => ({ GoogleBand: () => null }));
vi.mock('./use-google-way', () => ({ useGoogleWay: () => ({ refresh: () => undefined }) }));
vi.mock('./use-one-video', () => ({ useOneVideo: () => ({ draft: { count: 1 }, fieldTurn: 0, alreadyRunning: null, consent: null }) }));
vi.mock('../use-clips-connections', () => ({ useClipsConnections: () => [] }));
vi.mock('@/components/uploads/upload-provider', () => ({ useUploads: () => ({ shown: null, show: () => undefined }) }));
vi.mock('@/lib/templates/content-repost/open-doors', () => ({ useDoorOpen: () => () => false }));

beforeEach(() => {
  workspace.installsUnread = false;
  workspace.runsUnread = false;
  workspace.connectionsUnread = false;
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

  it('does not call the workflow not installed while the engines could not be read', async () => {
    const { AddContent } = await vi.importActual<typeof import('./add-content')>('./add-content');
    const field = {} as never;
    const pages = (): string[] => [
      drawn(<SettingsTab connections={[]} />),
      drawn(<AddContent connections={[]} chosen="" onChosen={() => undefined} mode="clips" onMode={() => undefined} field={field} fieldTurn={0} onTour={() => undefined} onChannel={() => undefined} />),
    ];
    for (const page of pages()) expect(page).toContain(MESSAGES.en['clips.err.notInstalled']);
    workspace.connectionsUnread = true;
    for (const page of pages()) {
      expect(page).not.toContain(MESSAGES.en['clips.err.notInstalled']);
      expect(page).toContain(MESSAGES.en['state.incomplete.title']);
    }
  });

  it('does not say no video was ever made while the videos could not be read', () => {
    const history = (): string => drawn(<History library={[]} published={null} tab="processed" onTab={() => undefined} onOpen={() => undefined} />);
    const insights = (): string => drawn(<Insights library={[]} published={null} />);
    const nothing = [MESSAGES.en['clips.lib.none.processed'], MESSAGES.en['lts.insights.none'], MESSAGES.en['lts.insights.where.none'], MESSAGES.en['lts.insights.where.unread']];
    expect(history()).toContain(nothing[0]);
    expect(insights()).toContain(nothing[1]);
    // the videos are found through their installs: either read missing leaves the list empty
    for (const unread of ['runsUnread', 'installsUnread'] as const) {
      workspace.runsUnread = false;
      workspace.installsUnread = false;
      workspace[unread] = true;
      for (const page of [history(), insights()]) {
        expect(page, unread).toContain(MESSAGES.en['state.incomplete.title']);
        for (const words of nothing) expect(page, unread).not.toContain(words);
      }
    }
  });

  it.each([FullClipsControls, FullStoryXControls])('does not ask to set the workflow up while the installs could not be read: %o', (Controls) => {
    const controls = (): string => drawn(<Controls installId={null} />);
    expect(controls()).toContain(MESSAGES.en['auto.fsx.notSetUp']);
    workspace.installsUnread = true;
    expect(controls()).not.toContain(MESSAGES.en['auto.fsx.notSetUp']);
    expect(controls()).toContain(MESSAGES.en['state.incomplete.title']);
  });
});
