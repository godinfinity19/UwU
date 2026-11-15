'use client';

import { useId, useMemo, useState } from 'react';

import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { duration, pct } from '@/lib/format';
import { useLocale, useT } from '@/lib/prefs';
import { elapsedSeconds } from '@/lib/runs/processing';
import { CLIPS_STAGES } from '@/lib/templates/content-repost/stages';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection, WorkflowRun } from '@/lib/workspace/types';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { RUN_TONE } from '@/components/runs/run-tone';
import { RunTrack, useRunMoment } from '@/components/runs/RunTrack';
import { PageHeader } from '@/components/shell/PageHeader';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon, type IconName } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';
import { StatusPill, Tag } from '@/components/ui/Pill';
import { Segmented } from '@/components/ui/Segmented';
import { TemplateSoonBadge } from '@/components/ui/SoonBadge';
import { Empty } from '@/components/ui/States';
import { cn } from '@/lib/cn';

import { ClipsDetails, sentWhen } from './clips-details';
import { ClipsMaker, ClipsSetUp } from './clips-maker';
import {
  clipsInstallIds,
  clipsInstallOf,
  clipsLibrary,
  isSetUp,
  libraryCounts,
  libraryTabOf,
  newerProgress,
  type ClipsRead,
  type LibraryTab,
} from './clips-model';
import { ClipsSteps } from './clips-run';
import { ClipsTarget } from './clips-set-up';
import { useClipsConnections } from './use-clips-connections';
import { useFollowedRuns } from './use-followed-runs';

/**
 * ── Clips from a YouTube video: the module (ADR-113, the owner's Miro board, frame 03) ──
 *
 * A page of its own, reached from Workflows: what the module is and how it
 * stands, then "Add a video" (one video by its link, beside every new video of
 * a channel, which is not built and says so), then how a run goes, then the
 * videos: the processed ones and the queue, each opening onto its details,
 * where its clips are watched, downloaded and published.
 *
 * The connections are the ones `useClipsConnections` answers, as on the
 * Workflows page; the videos are the runs of every install of the template,
 * whatever connection it is on. A run's source video is kept nowhere (its link
 * goes from the person to the engine), so a video is named by when it was sent.
 * `openRun` opens one video's details at once: the Processing page links here.
 */
export function ClipsModule({ openRun }: { openRun: string | null }) {
  const t = useT();
  const { view } = useWorkspace();
  const connections = useClipsConnections();
  const installIds = useMemo(() => clipsInstallIds(view.data.installs), [view.data.installs]);
  const library = useMemo(() => clipsLibrary(view.data.runs, installIds), [view.data.runs, installIds]);
  const counts = libraryCounts(library);
  const [tab, setTab] = useState<LibraryTab>(() => (library.some((run) => libraryTabOf(run.status) === 'processed') ? 'processed' : 'queue'));
  const [details, setDetails] = useState<string | null>(openRun);
  const setUp = connections.some((c) => isSetUp(clipsInstallOf(view.data.installs, c.id)));

  const shownRun = details ? (library.find((run) => run.id === details) ?? null) : null;
  const connectionOf = (run: WorkflowRun | null): EngineConnection | null =>
    run ? (view.data.connections.find((c) => c.id === run.connectionId) ?? null) : (connections[0] ?? null);

  return (
    <RevealGroup className="flex flex-col gap-5">
      <RevealItem>
        <PageHeader
          back={{ href: '/workflows', label: t('nav.workflows') }}
          title={t('clips.title')}
          lede={t('clips.module.lede')}
          actions={setUp ? <StatusPill tone="ok">{t('clips.module.ready')}</StatusPill> : <StatusPill tone="muted">{t('clips.module.notSetUp')}</StatusPill>}
        />
      </RevealItem>

      <RevealItem>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Figure icon="film" label={t('clips.stat.made')} value={String(counts.made)} />
          <Figure icon="activity" label={t('clips.stat.working')} value={String(counts.working)} />
          <Figure icon="check" label={t('clips.stat.rate')} value={counts.successRate === null ? '—' : pct(Math.round(counts.successRate * 100))} />
        </ul>
      </RevealItem>

      <RevealItem>
        <Card>
          <CardHead title={t('clips.add.title')} />
          {connections.length === 0 ? (
            <Empty icon="server" headline={t('clips.err.notInstalled')} action={{ label: t('nav.engines'), href: '/engines' }} compact />
          ) : (
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <OneVideo connections={connections} onStarted={() => setTab('queue')} />
              <section aria-labelledby="clips-auto" className="glass-tile flex flex-col gap-2 rounded-in p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 id="clips-auto" className="text-card font-semibold text-ink-900">
                    {t('clips.add.auto.title')}
                  </h3>
                  <TemplateSoonBadge id="content-repost" />
                </div>
                <p className="text-body text-ink-700">{t('clips.add.auto.body')}</p>
              </section>
            </div>
          )}
        </Card>
      </RevealItem>

      <RevealItem>
        <Card>
          <CardHead title={t('clips.how.title')} />
          <ClipsSteps steps={CLIPS_STAGES.map((id) => ({ id }))} last={t('clips.how.publish')} label={t('clips.how.title')} />
        </Card>
      </RevealItem>

      <RevealItem>
        <Library library={library} tab={tab} onTab={setTab} onOpen={setDetails} />
      </RevealItem>

      {details ? <ClipsDetails runId={details} run={shownRun} connection={connectionOf(shownRun)} onClose={() => setDetails(null)} /> : null}
    </RevealGroup>
  );
}

/** One of the module's figures. */
function Figure({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <li className="surface-card flex min-h-[88px] items-center gap-3 rounded-card p-4 shadow-hair">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-in border border-ink-150 bg-white/70 text-ink-700">
        <Icon name={icon} size={18} />
      </span>
      <span className="min-w-0">
        <span className="block text-xs font-medium text-ink-600">{label}</span>
        <span className="tnum mt-0.5 block text-tile font-semibold text-ink-900">{value}</span>
      </span>
    </li>
  );
}

/**
 * One video, by its link, on one of the connections clips can be made on: the engine is chosen first when there
 * are several. Set up, it is the form; otherwise what the server would say and the control that sets it up.
 */
function OneVideo({ connections, onStarted }: { connections: readonly EngineConnection[]; onStarted: (runId: string) => void }) {
  const t = useT();
  const { view } = useWorkspace();
  const engineId = useId();
  const [chosen, setChosen] = useState<string>(connections[0]?.id ?? '');
  const [justSetUp, setJustSetUp] = useState(false);
  const connection = connections.find((c) => c.id === chosen) ?? connections[0];
  if (!connection) return null;
  const install = clipsInstallOf(view.data.installs, connection.id);
  const label = connection.label || ENGINE_REGISTRY[connection.engine].name;

  return (
    <section aria-labelledby="clips-one" className="glass-tile flex flex-col gap-3 rounded-in p-4">
      <div>
        <h3 id="clips-one" className="text-card font-semibold text-ink-900">
          {t('clips.add.one.title')}
        </h3>
        <p className="mt-1 text-body text-ink-700">{t('clips.add.one.body')}</p>
      </div>
      {connections.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={engineId} className="text-xs font-medium text-ink-600">
            {t('clips.add.engine')}
          </label>
          <select id={engineId} value={connection.id} onChange={(event) => setChosen(event.target.value)} className={cn(inputClass, 'h-[32px] w-auto py-0 pe-8 text-sm')}>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label || ENGINE_REGISTRY[c.engine].name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <ClipsTarget connectionId={connection.id} label={label}>
        {isSetUp(install) ? (
          <ClipsMaker installId={install.id} focusLink={justSetUp} onStarted={onStarted} />
        ) : (
          <ClipsSetUp again={install !== null} onSetUp={() => setJustSetUp(true)} />
        )}
      </ClipsTarget>
    </section>
  );
}

/**
 * The videos: the processed ones and the queue, as two tabs over one list of open rows. A video in the queue
 * shows its stage and track, followed from here while it waits or works (`useFollowedRuns`).
 */
function Library({
  library,
  tab,
  onTab,
  onOpen,
}: {
  library: readonly WorkflowRun[];
  tab: LibraryTab;
  onTab: (next: LibraryTab) => void;
  onOpen: (runId: string) => void;
}) {
  const t = useT();
  const panelId = useId();
  const tabsId = useId();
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
          <p className="px-5 py-10 text-center text-body text-ink-600">{t(tab === 'queue' ? 'clips.lib.none.queue' : 'clips.lib.none.processed')}</p>
        ) : (
          <ul>
            {rows.map((run) => (
              <VideoRow key={run.id} run={run} heard={heard.get(run.id)} onOpen={() => onOpen(run.id)} />
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

/**
 * One video: a frame standing for it (its own picture is on the customer's server, and its link is kept
 * nowhere), when it was sent and on which engine, its stage and track while it waits or works, how long it
 * took once it ended, its status, and the button that opens its details.
 */
function VideoRow({ run, heard, onOpen }: { run: WorkflowRun; heard: ClipsRead | undefined; onOpen: () => void }) {
  const t = useT();
  const locale = useLocale();
  const { view } = useWorkspace();
  const status = heard?.view?.status ?? run.status;
  const progress = newerProgress(heard?.progress ?? null, run.progress);
  const moment = useRunMoment(status, progress);
  const when = sentWhen(t, run, locale);
  const name = t('clips.lib.row', { when });
  const live = status === 'queued' || status === 'running';
  const took = live ? null : elapsedSeconds({ ...run, status }, moment.now);
  const connection = view.data.connections.find((c) => c.id === run.connectionId);

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-ink-900/[0.06] px-5 py-3.5 first:border-t-0">
      <span aria-hidden className="grid aspect-video w-16 shrink-0 place-items-center rounded-lg border border-ink-150 bg-white/70 text-ink-500 sm:w-36">
        <Icon name="film" size={22} />
      </span>
      <div className="min-w-[min(100%,14rem)] flex-1">
        <p className="text-body font-semibold text-ink-900">{name}</p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-600">
          <Tag caps={false}>{t('runs.source.youtube')}</Tag>
          {connection ? <Tag caps={false}>{connection.label || ENGINE_REGISTRY[connection.engine].name}</Tag> : null}
          {took !== null ? (
            <span>
              {t('runs.row.took')} <span className="ltr-num tnum font-mono text-mono-sm text-ink-700">{duration(took)}</span>
            </span>
          ) : null}
        </div>
        {live ? (
          <div className="mt-2 max-w-xl">
            <RunTrack status={status} picture={moment.picture} name={name} elapsed={elapsedSeconds({ ...run, status }, moment.now)} />
          </div>
        ) : null}
      </div>
      <div className="ms-auto flex shrink-0 items-center gap-3">
        <StatusPill tone={RUN_TONE[status]}>{t(`runs.status.${status}`)}</StatusPill>
        <Button size="sm" icon={status === 'succeeded' ? 'play' : 'info'} onClick={onOpen}>
          {status === 'succeeded' ? t('clips.lib.view') : t('clips.lib.details')}
          <span className="sr-only"> — {name}</span>
        </Button>
      </div>
    </li>
  );
}

/** The entry to the module from the Workflows page: what it does, and the way in. */
export function ClipsEntry() {
  const t = useT();
  return (
    <Card>
      <CardHead title={t('clips.title')} />
      <div className="flex flex-wrap items-center gap-4">
        <p className="min-w-[min(100%,16rem)] flex-1 text-body text-ink-700">{t('clips.entry.body')}</p>
        <ButtonLink href="/workflows/clips" variant="solid" icon="scissors" iconAfter="arrow-right">
          {t('clips.entry.open')}
        </ButtonLink>
      </div>
    </Card>
  );
}
