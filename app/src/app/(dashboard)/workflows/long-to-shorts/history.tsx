'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/cn';
import { joinNames } from '@/lib/engines/names';
import { duration } from '@/lib/format';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useLocale, useT } from '@/lib/prefs';
import type { PublishedByRun, RunPublished } from '@/lib/publishing/published';
import { elapsedSeconds } from '@/lib/runs/processing';
import { useSteadyId } from '@/lib/steady-id';
import { useWorkspace } from '@/lib/workspace/provider';
import type { RunStatus, WorkflowRun } from '@/lib/workspace/types';
import { useReduce } from '@/components/motion/reduce';
import { RunTrack, useRunMoment } from '@/components/runs/RunTrack';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { PlatformLogo, platformNameOf } from '@/components/ui/PlatformLogo';
import { PlatformStack } from '@/components/ui/PlatformStack';
import { Segmented } from '@/components/ui/Segmented';

import { sentWhen, videoName } from '../clips-details';
import { libraryTabOf, newerProgress, shownStatus, type ClipsRead, type LibraryTab } from '../clips-model';
import { mayNeedFile, statusKey, waitsForFile } from '@/lib/runs/status';
import { useClipsSource } from '../clips-source';
import { RunOrigin } from '../run-origin';
import { useUploads } from '@/components/uploads/upload-provider';
import { useFollowedRuns } from '../use-followed-runs';
import { cardStateOf, type CardTone } from './history-model';

/**
 * ── History: every video of the workflow (ADR-113's library, moved here by ADR-114 #3, redrawn by ADR-148) ──
 *
 * The videos as two tabs over one list: the processed ones, and the queue, where a video shows its stage and track
 * while it waits or works (`useFollowedRuns`). Each video is a card that says where it stands on its edge (green where
 * its clips went out, yellow where they wait for the person, red where the run failed) and in a word beside a dot;
 * where its clips went as a route from YouTube to its platforms' logos; what made it as the engine's logo and the
 * workflow's name; when it was sent on its own, away from the rest. Under a pointer its first clip plays in place,
 * without sound, as a video site's cards do. The figures that stood above the list are the Insights tab's chart now.
 */
export function History({
  library,
  published,
  tab,
  onTab,
  onOpen,
}: {
  library: readonly WorkflowRun[];
  /** where each run's clips went; null when the page could not read it */
  published: PublishedByRun | null;
  tab: LibraryTab;
  onTab: (next: LibraryTab) => void;
  onOpen: (runId: string) => void;
}) {
  const t = useT();
  // the videos are found through their installs: either read missing may leave this empty though videos were made
  const { installsUnread, runsUnread } = useWorkspace();
  const panelId = useSteadyId();
  const tabsId = useSteadyId();
  const rows = library.filter((run) => libraryTabOf(run.status) === tab);
  const queue = useMemo(() => library.filter((run) => libraryTabOf(run.status) === 'queue').map((run) => run.id), [library]);
  const heard = useFollowedRuns(queue);

  return (
    <Card flush>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-900/[0.07] px-5 py-3">
        <h2 className="text-card font-semibold">{t('clips.lib.title')}</h2>
        <Segmented
          value={tab}
          onChange={onTab}
          items={[
            { key: 'processed', label: t('clips.lib.tab.processed') },
            { key: 'queue', label: t('clips.lib.tab.queue') },
          ]}
          label={t('clips.lib.title')}
          size="sm"
          grow={false}
          panel={{ id: panelId, tabId: (key) => `${tabsId}-${key}` }}
        />
      </div>
      <div role="tabpanel" id={panelId} aria-labelledby={`${tabsId}-${tab}`} tabIndex={rows.length === 0 ? 0 : undefined}>
        {rows.length === 0 ? (
          <p className="px-5 py-10 text-center text-body text-ink-600">
            {t(installsUnread || runsUnread ? 'state.incomplete.title' : tab === 'queue' ? 'clips.lib.none.queue' : 'clips.lib.none.processed')}
          </p>
        ) : (
          <ul className="flex flex-col gap-3 p-3 sm:p-4">
            {rows.map((run) => (
              <VideoCard
                key={run.id}
                run={run}
                heard={heard.get(run.id)}
                published={published === null ? null : published[run.id]}
                onOpen={() => onOpen(run.id)}
              />
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

/** How long a pointer rests on a card before its first clip starts playing in place: a pass over the list plays none. */
const PEEK_AFTER_MS = 450;

/** The state's colour as the dot beside its word; the card's edge wears the same one (`.state-edge`). */
const DOT: Record<CardTone, string> = {
  ok: 'bg-success-lift',
  review: 'bg-warning-lift',
  bad: 'bg-critical-lift',
  working: 'bg-info-lift motion-safe:animate-pulse',
  quiet: 'bg-ink-300',
};

/** A pointer that hovers: a phone has none, and a card there opens on its button alone. */
const hovers = (): boolean => typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/**
 * One video, as a card: its picture (its first clip playing in place while a pointer rests on it), its title, its
 * channel, the route its clips took, what made it, how it stands and the button that opens it, beside the content
 * it opens. When it was sent stands on its own at the card's top corner.
 */
function VideoCard({ run, heard, published, onOpen }: { run: WorkflowRun; heard: ClipsRead | undefined; published: RunPublished | undefined | null; onOpen: () => void }) {
  const t = useT();
  const locale = useLocale();
  const reduce = useReduce();
  const { view } = useWorkspace();
  const status = shownStatus(heard?.view?.status, run.status) ?? run.status;
  const progress = newerProgress(heard?.progress ?? null, run.progress);
  const moment = useRunMoment(status, progress);
  const name = videoName(t, run, locale);
  const live = status === 'queued' || status === 'running';
  const took = live ? null : elapsedSeconds({ ...run, status }, moment.now);
  const engine = view.data.connections.find((connection) => connection.id === run.connectionId)?.engine ?? null;
  const channel = run.request?.channel ?? null;
  const format = run.request?.format ?? 'clips';
  const { uploadOf, show } = useUploads();
  const role = useRole();
  const upload = uploadOf(run.id)?.state;
  const current = { ...run, status, progress, isStopping: heard?.view?.stopping };
  const word = statusKey(current, upload);
  const state = cardStateOf(status, published, word);
  // told from the run's own data: no row asks its server
  const offersFile = upload === undefined && mayNeedFile(current) && can(role, 'workflows.manage');
  const [peek, setPeek] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canPeek = status === 'succeeded' && run.request !== null && !reduce;

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const rest = (): void => {
    if (!canPeek || !hovers()) return;
    timer.current = setTimeout(() => setPeek(true), PEEK_AFTER_MS);
  };
  const leave = (): void => {
    if (timer.current) clearTimeout(timer.current);
    setPeek(false);
  };

  return (
    <li
      data-tone={state.tone}
      onPointerEnter={rest}
      onPointerLeave={leave}
      className="state-edge glass-tile glass-tile-hover flex flex-col gap-3 rounded-in p-3 sm:flex-row sm:gap-4 sm:p-3.5"
    >
      {/* the picture opens the video too, for a pointer; the keyboard's way in is the button */}
      <div className="w-full shrink-0 cursor-pointer sm:w-48" onClick={onOpen}>
        <VideoPicture run={run} peek={peek && canPeek} />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p dir="auto" className="align-page line-clamp-2 text-body font-semibold leading-snug text-ink-900">
              {name}
            </p>
            {channel ? (
              <p dir="auto" className="align-page mt-0.5 truncate text-xs text-ink-600">
                {channel}
              </p>
            ) : null}
          </div>
          {/* when it was sent, on its own: a titled video still says it, one without a title is named by it already */}
          {run.request?.title || run.request?.file?.name ? (
            <div className="flex shrink-0 flex-col items-end gap-0.5 text-end">
              <span className="text-xs text-ink-600">{sentWhen(t, run, locale)}</span>
              {took !== null ? (
                <span className="inline-flex items-center gap-1 text-ink-500">
                  <Icon name="clock" size={11} />
                  <span className="sr-only">{t('runs.row.took')}</span>
                  <span className="ltr-num tnum font-mono text-mono-sm">{duration(took)}</span>
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {status === 'failed' || status === 'cancelled' || live ? (
            <PlatformLogo id="youtube" box="size-6 rounded-full outline outline-1 -outline-offset-1 outline-black/10" />
          ) : (
            <Route published={published} />
          )}
          <span aria-hidden className="h-4 w-px bg-ink-150" />
          <RunOrigin engine={engine} format={format} className="text-xs" />
        </div>

        {live ? (
          <div className="max-w-xl">
            <RunTrack
              status={status}
              picture={moment.picture}
              name={name}
              elapsed={elapsedSeconds({ ...run, status }, moment.now)}
              waitingFile={waitsForFile(current, upload)}
            />
          </div>
        ) : null}

        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-800">
            <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[state.tone])} />
            {t(state.word)}
          </span>
          <span className="flex flex-wrap items-center justify-end gap-2">
            {offersFile ? (
              <Button size="sm" variant="paper" icon="upload" onClick={() => show(run.id)}>
                {t('source.add')}
                <span className="sr-only">
                  {' — '}
                  <bdi>{name}</bdi>
                </span>
              </Button>
            ) : null}
            <OpenButton status={status} stories={format === 'stories'} name={name} onOpen={onOpen} />
          </span>
        </div>
      </div>
    </li>
  );
}

/** The card's way in: its clips (or stories) once the run made them, its details while it works or after it stopped. */
function OpenButton({ status, stories, name, onOpen }: { status: RunStatus; stories: boolean; name: string; onOpen: () => void }) {
  const t = useT();
  const made = status === 'succeeded';
  return (
    <Button size="sm" variant={made ? 'tonal' : 'paper'} icon={made ? 'play' : 'info'} onClick={onOpen}>
      {made ? t(stories ? 'clips.lib.viewStories' : 'clips.lib.view') : t('clips.lib.details')}
      <span className="sr-only">
        {' — '}
        <bdi>{name}</bdi>
      </span>
    </Button>
  );
}

/**
 * Where a video's clips went: YouTube's logo, a line whose dots flow toward the platforms, and their logos with the
 * one mark that says how they stand (a check where they are up, a clock where they wait). Said in words for a screen
 * reader, which hears no logo.
 */
function Route({ published }: { published: RunPublished | undefined | null }) {
  const t = useT();
  const locale = useLocale();
  const went = published?.went ?? [];
  const waiting = published?.waiting ?? [];
  const named = (platforms: readonly (typeof went)[number][]): string => joinNames(platforms.map(platformNameOf), locale);
  const moving = went.length + waiting.length > 0;
  const said =
    went.length > 0 ? t('lts.card.route.went', { platforms: named(went) }) : waiting.length > 0 ? t('lts.card.route.waiting', { platforms: named(waiting) }) : t('lts.card.route.none');
  return (
    <span className="inline-flex items-center gap-1.5">
      <PlatformLogo id="youtube" box="size-6 rounded-full outline outline-1 -outline-offset-1 outline-black/10" />
      <span aria-hidden className={cn('inline-flex items-center', moving ? 'text-brand-500' : 'text-ink-300')}>
        <span className={cn('h-1 w-7', moving ? 'route-flow' : 'border-t border-dashed border-current')} />
        <Icon name="chevron-right" size={12} strokeWidth={2.5} className="-ms-0.5 rtl:-scale-x-100" />
      </span>
      {went.length > 0 ? (
        <PlatformStack platforms={went} mark="up" />
      ) : waiting.length > 0 ? (
        <PlatformStack platforms={waiting} mark="waits" />
      ) : (
        <span aria-hidden className="text-xs font-medium text-ink-600">
          {t('lts.card.notYet')}
        </span>
      )}
      <span className="sr-only">{said}</span>
    </span>
  );
}

const PICTURE = 'aspect-video w-full rounded-md border border-ink-150';

/**
 * A video's picture, read through the control plane by the run (`ClipsSource.picture`). A run that kept no request
 * has none to ask for, and one whose picture cannot be read falls back to the same quiet frame. While `peek` holds,
 * the run's first clip plays over it, muted and looped, from its small copy; a run whose first clip has none simply
 * keeps its picture.
 */
function VideoPicture({ run, peek }: { run: WorkflowRun; peek: boolean }) {
  const { picture, files } = useClipsSource();
  const [missing, setMissing] = useState(false);
  const [noClip, setNoClip] = useState(false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!peek) setPlaying(false);
  }, [peek]);

  if (!run.request || missing) {
    return (
      <span aria-hidden className={`${PICTURE} grid place-items-center bg-white/70 text-ink-500`}>
        <Icon name="film" size={22} />
      </span>
    );
  }
  return (
    <span className="relative block overflow-clip rounded-md">
      {/* eslint-disable-next-line @next/next/no-img-element -- reason: a picture served as it is by the clips route; `/_next/image` returns the original file on Workers */}
      <img
        src={picture(run.id)}
        alt=""
        width={320}
        height={180}
        loading="lazy"
        decoding="async"
        onError={() => setMissing(true)}
        className={`${PICTURE} h-auto bg-ink-50 object-cover`}
      />
      {peek && !noClip ? (
        <video
          src={files(run.id, 1).preview}
          muted
          autoPlay
          loop
          playsInline
          aria-hidden
          tabIndex={-1}
          onPlaying={() => setPlaying(true)}
          onError={() => setNoClip(true)}
          className={cn('absolute inset-0 size-full rounded-md bg-ink-900 object-cover transition-opacity duration-200 ease-brand', playing ? 'opacity-100' : 'opacity-0')}
        />
      ) : null}
    </span>
  );
}
