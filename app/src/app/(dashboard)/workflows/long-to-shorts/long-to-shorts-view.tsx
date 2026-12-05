'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { useT } from '@/lib/prefs';
import type { PublishedByRun } from '@/lib/publishing/published';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection, WorkflowRun } from '@/lib/workspace/types';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PlatformTheme, PlatformTile } from '@/components/platforms/PlatformTheme';
import { WorkflowHeader } from '@/components/shell/WorkflowHeader';
import { Segmented } from '@/components/ui/Segmented';
import { Tour, type TourStep } from '@/components/tour/Tour';

import { ClipsDetails } from '../clips-details';
import { clipsInstallIds, clipsInstallOf, clipsLibrary, isSetUp, libraryTabOf, type LibraryTab } from '../clips-model';
import { useClipsConnections } from '../use-clips-connections';
import { AddContent, TOUR_PARTS, type ProcessRequest } from './add-content';
import { HeroArt } from './art';
import { ChannelVideos, type ProcessTarget } from './channel-videos';
import { History } from './history';
import { Insights } from './insights';
import { AutomationTab, SettingsTab } from './other-tabs';
import { SetupWindow } from './setup-window';

/**
 * ── Long to Shorts: the workflow's own page (ADR-114, ADR-116; the owner's Miro board, frame 14) ──
 *
 * Reached from Workflows. The page wears the platforms its clips go to: every few seconds the next one's logo
 * takes the header's tile and the pictures' plates, and the page's colours glide to its own (`PlatformTheme`;
 * the tile pauses it). A band says what the workflow is, with its picture rendered in Blender; five tabs hold
 * the rest: Add content (full automation in its place, one video by its link, how a video goes), Channel videos
 * (every video of the channel full automation watches, fifty at a time, each made into clips or stories from its
 * row), Automation (each automation's controls beside what it worked on), History (every video, the processed ones and the queue,
 * each opening onto its clips), Insights (the last thirty days as a chart, and where the clips went, ADR-148), and
 * Settings (where it runs, what a run does).
 *
 * "Process video" opens the setup window over the page; a run that starts
 * there is waiting in History's queue when the window closes. The first time
 * the page is opened it is walked once by the tour, and "Take the tour" plays
 * it again. `openRun` opens one video's details at once: the Processing page
 * links here.
 */

type Tab = 'add' | 'channel' | 'automation' | 'history' | 'insights' | 'settings';

/** Where the browser remembers that this page's tour was shown. */
const TOUR_SEEN_KEY = 'uwu.long-to-shorts.tour.v1';

/**
 * Whether this browser has been shown the tour. A browser may refuse its storage: the tour then never opens by
 * itself, since that could not be remembered and it would open on every visit; "Take the tour" still plays it.
 */
function tourSeen(): boolean {
  try {
    return window.localStorage.getItem(TOUR_SEEN_KEY) !== null;
  } catch {
    return true;
  }
}

function rememberTour(): void {
  try {
    window.localStorage.setItem(TOUR_SEEN_KEY, '1');
  } catch {
    // shown once for this visit, which is all that can be kept
  }
}

const tourPart = (name: string) => (): HTMLElement | null => document.querySelector<HTMLElement>(`[data-tour="${name}"]`);

export function LongToShortsView({
  openRun,
  published = null,
  autoTour = true,
  startTab = 'add',
}: {
  openRun: string | null;
  /** where each run's clips went, read with the page (ADR-148); null when it could not be read */
  published?: PublishedByRun | null;
  /** whether the tour opens by itself on a first visit; the design preview shows the page at rest */
  autoTour?: boolean;
  /** the tab the page opens on when no run is asked for; the design preview shows each tab as a page of its own */
  startTab?: Tab;
}) {
  const t = useT();
  const { view } = useWorkspace();
  const connections = useClipsConnections();
  const installIds = useMemo(() => clipsInstallIds(view.data.installs), [view.data.installs]);
  const library = useMemo(() => clipsLibrary(view.data.runs, installIds), [view.data.runs, installIds]);
  const opened = openRun ? (library.find((run) => run.id === openRun) ?? null) : null;

  const [tab, setTab] = useState<Tab>(openRun ? 'history' : startTab);
  const [libraryTab, setLibraryTab] = useState<LibraryTab>(() =>
    opened ? libraryTabOf(opened.status) : library.some((run) => libraryTabOf(run.status) === 'processed') ? 'processed' : 'queue',
  );
  const [details, setDetails] = useState<string | null>(openRun);
  const [setup, setSetup] = useState<ProcessRequest | null>(null);
  const [tourAsked, setTourAsked] = useState(false);
  const [touring, setTouring] = useState(false);
  /** Which mounting of the add-content form this is: a started run mounts it afresh, with an empty link field. */
  const [formTurn, setFormTurn] = useState(0);
  const linkField = useRef<HTMLInputElement | null>(null);
  const started = useRef(false);
  const panelId = useId();
  const tabsId = useId();

  const setUp = connections.some((c) => isSetUp(clipsInstallOf(view.data.installs, c.id)));
  // where a video from the channel's list is processed, and full automation runs: the first connection set up
  const target = useMemo<ProcessTarget | null>(() => {
    for (const connection of connections) {
      const install = clipsInstallOf(view.data.installs, connection.id);
      if (install && isSetUp(install)) {
        return { installId: install.id, connectionId: connection.id, label: connection.label || ENGINE_REGISTRY[connection.engine].name };
      }
    }
    return null;
  }, [connections, view.data.installs]);
  const shownRun = details ? (library.find((run) => run.id === details) ?? null) : null;
  const connectionOf = (run: WorkflowRun | null): EngineConnection | null =>
    run ? (view.data.connections.find((c) => c.id === run.connectionId) ?? null) : (connections[0] ?? null);

  // the first visit: walked once, where the page holds the tour's first part (a workflow not set up has none yet)
  useEffect(() => {
    if (!autoTour || openRun || !setUp || tourSeen()) return;
    if (!tourPart(TOUR_PARTS.link)()) return;
    rememberTour();
    setTouring(true);
  }, [autoTour, openRun, setUp]);

  // asked for by hand: the tour opens once the tab it walks is on the page
  useEffect(() => {
    if (!tourAsked || tab !== 'add') return;
    setTourAsked(false);
    setTouring(true);
  }, [tourAsked, tab]);

  const takeTour = () => {
    rememberTour();
    setTab('add');
    setTourAsked(true);
  };

  const tourSteps: TourStep[] = [
    { id: 'link', find: tourPart(TOUR_PARTS.link), title: t('lts.tour.1.title'), body: t('lts.tour.1.body') },
    { id: 'go', find: tourPart(TOUR_PARTS.go), title: t('lts.tour.2.title'), body: t('lts.tour.2.body') },
    { id: 'history', find: () => document.getElementById(`${tabsId}-history`), title: t('lts.tour.3.title'), body: t('lts.tour.3.body') },
    { id: 'publish', find: tourPart(TOUR_PARTS.publish), title: t('lts.tour.4.title'), body: t('lts.tour.4.body') },
  ];

  const closeSetup = () => {
    setSetup(null);
    if (!started.current) return;
    // the run that just started is waiting where the videos are
    started.current = false;
    setLibraryTab('queue');
    setTab('history');
    // the button that opened the window left with its tab: the focus goes to the tab the page is on now
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(`${tabsId}-history`)?.focus()));
  };

  const addAnother = () => {
    started.current = false;
    setSetup(null);
    setFormTurn((turn) => turn + 1);
    setTab('add');
    // after the window has handed the focus back to what opened it
    requestAnimationFrame(() => requestAnimationFrame(() => linkField.current?.focus()));
  };

  return (
    <PlatformTheme>
      <RevealGroup className="flex flex-col gap-6 lg:gap-8">
        <RevealItem>
          <WorkflowHeader
            crumbs={{ label: t('lts.crumbs'), parent: { href: '/workflows', label: t('nav.workflows') } }}
            title={t('tpl.content-repost.name')}
            lede={t('lts.lede')}
            tile={<PlatformTile size={80} pauseLabel={t('lts.platforms.pause')} playLabel={t('lts.platforms.play')} />}
            art={<HeroArt className="w-full" />}
          >
            <Segmented
              look="page"
              value={tab}
              onChange={setTab}
              items={[
                { key: 'add', label: t('lts.tab.add'), icon: 'layers' },
                { key: 'channel', label: t('lts.tab.channel'), icon: 'play' },
                { key: 'automation', label: t('lts.tab.automation'), icon: 'zap' },
                { key: 'history', label: t('lts.tab.history'), icon: 'clock' },
                { key: 'insights', label: t('lts.tab.insights'), icon: 'trending-up' },
                { key: 'settings', label: t('lts.tab.settings'), icon: 'settings' },
              ]}
              label={t('lts.tabs')}
              grow={false}
              panel={{ id: panelId, tabId: (key) => `${tabsId}-${key}` }}
            />
          </WorkflowHeader>
        </RevealItem>

        <RevealItem>
          <div role="tabpanel" id={panelId} aria-labelledby={`${tabsId}-${tab}`}>
            {tab === 'add' ? (
              <AddContent key={formTurn} connections={connections} linkField={linkField} onProcess={setSetup} onTour={takeTour} onChannel={() => setTab('channel')} />
            ) : null}
            {tab === 'channel' ? <ChannelVideos target={target} onProcess={setSetup} onOpen={setDetails} /> : null}
            {tab === 'automation' ? <AutomationTab installId={target?.installId ?? null} onChannel={() => setTab('channel')} /> : null}
            {tab === 'history' ? <History library={library} published={published} tab={libraryTab} onTab={setLibraryTab} onOpen={setDetails} /> : null}
            {tab === 'insights' ? <Insights library={library} published={published} /> : null}
            {tab === 'settings' ? <SettingsTab connections={connections} /> : null}
          </div>
        </RevealItem>

        {details ? <ClipsDetails runId={details} run={shownRun} connection={connectionOf(shownRun)} onClose={() => setDetails(null)} /> : null}
        {setup ? (
          <SetupWindow
            installId={setup.installId}
            connectionId={setup.connectionId}
            label={setup.label}
            link={setup.link}
            format={setup.format}
            onStarted={() => {
              started.current = true;
            }}
            onClose={closeSetup}
            onAnother={addAnother}
          />
        ) : null}
        <Tour open={touring} steps={tourSteps} onClose={() => setTouring(false)} />
      </RevealGroup>
    </PlatformTheme>
  );
}
