'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { useRouter } from 'next/navigation';

import type { ConsentOutcome } from '@/lib/google-way/view';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import type { PublishedByRun } from '@/lib/publishing/published';
import { useSteadyId, useTakenOver } from '@/lib/steady-id';
import type { PickedVideo } from '@/lib/templates/content-repost/find';
import { useDoorOpen } from '@/lib/templates/content-repost/open-doors';
import type { RunFormat } from '@/lib/templates/content-repost/stories';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection, WorkflowRun } from '@/lib/workspace/types';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PlatformTheme, PlatformTile } from '@/components/platforms/PlatformTheme';
import { WorkflowHeader } from '@/components/shell/WorkflowHeader';
import { DegradedNotice } from '@/components/ui/DegradedNotice';
import { Segmented } from '@/components/ui/Segmented';
import { Tour, type TourStep } from '@/components/tour/Tour';

import { ClipsDetails } from '../clips-details';
import { clipsInstallIds, clipsInstallOf, clipsLibrary, curedBySetUp, isSetUp, libraryTabOf, type LibraryTab } from '../clips-model';
import { SetUpControl } from '../clips-set-up';
import { useUploads } from '@/components/uploads/upload-provider';
import { useClipsConnections } from '../use-clips-connections';
import { AddContent, TOUR_PARTS } from './add-content';
import { AlreadyRunning } from './already-running';
import { HeroArt } from './art';
import { ChannelVideos } from './channel-videos';
import { CustomiseWindow } from './customise-window';
import { GoogleBand } from './google-band';
import { GoogleConsent } from './google-consent';
import { History } from './history';
import { Insights } from './insights';
import { LastScreen } from './last-screen';
import { AutomationTab, SettingsTab } from './other-tabs';
import type { AccountsState } from './setup-parts';
import { Slogan } from './slogan';
import { focusField, type SourceFieldProps } from './source-field';
import type { FieldState } from './source-field-model';
import { TakeoutWindow } from './takeout/takeout-window';
import { useGoogleWay } from './use-google-way';
import { useOneVideo } from './use-one-video';

/**
 * ── Long to Shorts: the workflow's own page (ADR-114, ADR-116; the owner's Miro board, frame 14) ──
 *
 * Reached from Workflows. The page wears the platforms its clips go to: every few seconds the next one's logo
 * takes the header's tile and the pictures' plates, and the page's colours glide to its own (`PlatformTheme`;
 * the tile pauses it). A band says what the workflow is, with its picture rendered in Blender; five tabs hold
 * the rest: Add content (full automation in its place, one video by its file, how a video goes), Channel videos
 * (every video of the channel full automation watches, fifty at a time, each made one opening onto its clips from
 * its row), Automation (each automation's controls beside what it worked on), History (every video, the processed ones and the queue,
 * each opening onto its clips), Insights (the last thirty days as a chart, and where the clips went, ADR-148), and
 * Settings (where it runs, what a run does).
 *
 * "Process video" starts the run on the file in the field, and its upload with
 * it; the last screen opens on the run, and closing it shows the run in
 * History's queue. A video whose run still waits or works is asked about first
 * (`AlreadyRunning`). "Customise" sets how it is made and where it goes. The first
 * time the page is opened it is walked once by the tour, and "Take the tour"
 * plays it again. `openRun` opens one video's details at once: the Processing
 * page links here.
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

/** The connected channel's name as the page has read it; YouTube's own while it has not. */
const channelName = (accounts: AccountsState, accountId: string): string =>
  (accounts.state === 'read' ? accounts.accounts.find((account) => account.id === accountId)?.name : undefined) ?? 'YouTube';

const tourPart = (name: string) => (): HTMLElement | null => document.querySelector<HTMLElement>(`[data-tour="${name}"]`);

export type BackFromGoogle = { readonly outcome: ConsentOutcome; readonly picked: PickedVideo | null };

export function LongToShortsView({
  openRun,
  published = null,
  autoTour = true,
  startTab = 'add',
  inside = false,
  back = null,
  fieldInitial,
}: {
  openRun: string | null;
  /** where each run's clips went, read with the page (ADR-148); null when it could not be read */
  published?: PublishedByRun | null;
  /** whether the person is in one of the automatic way's countries, read with the page (ADR-173) */
  inside?: boolean;
  /** how the person came back from Google's consent, and the video it was asked for (ADR-215) */
  back?: BackFromGoogle | null;
  /** whether the tour opens by itself on a first visit; the design preview shows the page at rest */
  autoTour?: boolean;
  /** the tab the page opens on when no run is asked for; the design preview shows each tab as a page of its own */
  startTab?: Tab;
  /** the design preview only: what the field holds when the page opens */
  fieldInitial?: FieldState;
}) {
  const t = useT();
  const router = useRouter();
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
  // the run whose last screen is open: the one just started, or one asked for by the top bar, History or a run's details
  const { shown: uploadRun, show: showUpload } = useUploads();
  const [tourAsked, setTourAsked] = useState(false);
  const [touring, setTouring] = useState(false);
  const [customising, setCustomising] = useState(false);
  // the zip files of a Takeout export, while their window is open
  const [archive, setArchive] = useState<readonly File[] | null>(null);
  // the one video being added: which connection it is made on, and what it becomes
  const [chosen, setChosen] = useState<string>(connections[0]?.id ?? '');
  const [mode, setMode] = useState<RunFormat>('clips');
  // a video picked on the channel's tab, until the field lets it go: the field is mounted with its tab
  const [picked, setPicked] = useState<PickedVideo | null>(back?.picked ?? null);
  const [said, setSaid] = useState<ConsentOutcome | null>(back?.outcome ?? null);
  const isOpen = useDoorOpen();
  const mayPick = can(useRole(), 'workflows.manage') && isOpen('automatic');
  const googleWay = useGoogleWay(library.length);
  const video = useOneVideo({
    connections,
    chosen,
    mode,
    onWaiting: () => {
      setPicked(null);
      setSaid(null);
      googleWay.refresh();
    },
  });
  const panelId = useSteadyId();
  const tabsId = useSteadyId();
  const takenOver = useTakenOver();

  const setUp = connections.some((c) => isSetUp(clipsInstallOf(view.data.installs, c.id)));
  // the install full automation runs on: the first connection set up
  const firstSetUp = useMemo(
    () => connections.map((c) => clipsInstallOf(view.data.installs, c.id)).find((install) => isSetUp(install))?.id ?? null,
    [connections, view.data.installs],
  );
  const shownRun = details ? (library.find((run) => run.id === details) ?? null) : null;
  const connectionOf = (run: WorkflowRun | null): EngineConnection | null =>
    run ? (view.data.connections.find((c) => c.id === run.connectionId) ?? null) : (connections[0] ?? null);

  // the first visit: walked once, where the page holds the tour's first part (a workflow not set up has none yet), and
  // only once the page holds its second ids: a step whose tab is looked for before that is left out of the tour
  useEffect(() => {
    if (!takenOver || !autoTour || openRun || !setUp || tourSeen()) return;
    // the field of the chosen connection is the tour's first part: none where that one is not set up
    if (!tourPart(TOUR_PARTS.link)()) return;
    rememberTour();
    setTouring(true);
  }, [takenOver, autoTour, openRun, setUp]);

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

  const closeLastScreen = () => {
    showUpload(null);
    // a run's details left open under it keep the person where they are
    if (details !== null) return;
    // the run is waiting where the videos are
    setLibraryTab('queue');
    setTab('history');
    // what opened the window may have left with its tab: the focus goes to the tab the page is on now
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(`${tabsId}-history`)?.focus()));
  };

  const addAnother = () => {
    showUpload(null);
    setDetails(null);
    setTab('add');
    // after the window has handed the focus back to what opened it
    requestAnimationFrame(() => requestAnimationFrame(focusField));
  };

  const field: SourceFieldProps = {
    inside,
    noChannel: video.noChannel,
    sample: video.sample,
    find: video.find,
    made: { format: mode, count: video.draft.count },
    failure: video.failure,
    cure: curedBySetUp(video.failure) ? (
      <SetUpControl
        again
        onSetUp={() => {
          video.clearFailure();
          requestAnimationFrame(focusField);
        }}
      />
    ) : undefined,
    busy: video.busy,
    onReady: (ready) => {
      if (ready?.kind !== 'picked') setPicked(null);
      video.onReady(ready);
    },
    onProcess: () => void video.process(),
    onCustomise: () => setCustomising(true),
    onChannel: () => setTab('channel'),
    onConnect: () => router.push('/publishing'),
    onSampleRemoved: video.dropSample,
    onArchive: setArchive,
    // a field mounted afresh after a start is empty
    initial: picked ? { kind: 'picked', video: picked } : video.fieldTurn === 0 ? fieldInitial : undefined,
  };

  return (
    <PlatformTheme>
      <RevealGroup className="flex flex-col gap-6 lg:gap-8">
        <RevealItem>
          <WorkflowHeader
            crumbs={{ label: t('lts.crumbs'), parent: { href: '/workflows', label: t('nav.workflows') } }}
            title={t('tpl.content-repost.name')}
            lede={<Slogan held={touring || details !== null || customising || archive !== null || uploadRun !== null || video.alreadyRunning !== null || video.consent !== null} />}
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

        <DegradedNotice />

        <RevealItem>
          <div role="tabpanel" id={panelId} aria-labelledby={`${tabsId}-${tab}`}>
            {tab === 'add' ? (
              <AddContent
                connections={connections}
                chosen={chosen}
                onChosen={(connectionId) => {
                  setChosen(connectionId);
                  // a refusal was about the connection before this one, and so would its cure be
                  video.clearFailure();
                }}
                mode={mode}
                onMode={setMode}
                field={field}
                below={<GoogleBand way={googleWay} said={said} onAddFile={focusField} />}
                fieldTurn={video.fieldTurn}
                onTour={takeTour}
                onChannel={() => setTab('channel')}
              />
            ) : null}
            {tab === 'channel' ? (
              <ChannelVideos
                onOpen={setDetails}
                onPick={
                  mayPick
                    ? (chosenVideo) => {
                        setPicked(chosenVideo);
                        setTab('add');
                        requestAnimationFrame(() => requestAnimationFrame(focusField));
                      }
                    : null
                }
              />
            ) : null}
            {tab === 'automation' ? <AutomationTab installId={firstSetUp} onChannel={() => setTab('channel')} /> : null}
            {tab === 'history' ? <History library={library} published={published} tab={libraryTab} onTab={setLibraryTab} onOpen={setDetails} /> : null}
            {tab === 'insights' ? <Insights library={library} published={published} /> : null}
            {tab === 'settings' ? <SettingsTab connections={connections} /> : null}
          </div>
        </RevealItem>

        {details ? <ClipsDetails runId={details} run={shownRun} connection={connectionOf(shownRun)} onClose={() => setDetails(null)} /> : null}
        {uploadRun ? (
          <LastScreen
            runId={uploadRun}
            count={library.find((run) => run.id === uploadRun)?.request?.count ?? video.countOf(uploadRun) ?? 1}
            onClose={closeLastScreen}
            onAnother={addAnother}
          />
        ) : null}
        <AlreadyRunning video={video.alreadyRunning} onStart={video.startAnyway} onClose={video.dismissAlreadyRunning} />
        {video.consent ? <GoogleConsent video={{ videoRowId: video.consent.rowId, channel: channelName(video.accounts, video.consent.accountId) }} onClose={video.dismissConsent} /> : null}
        {customising ? (
          <CustomiseWindow format={mode} draft={video.draft} onChange={video.change} accounts={video.accounts} onClose={() => setCustomising(false)} />
        ) : null}
        {archive ? <TakeoutWindow {...video.pull} files={archive} onClose={() => setArchive(null)} /> : null}
        <Tour open={touring} steps={tourSteps} onClose={() => setTouring(false)} />
      </RevealGroup>
    </PlatformTheme>
  );
}
