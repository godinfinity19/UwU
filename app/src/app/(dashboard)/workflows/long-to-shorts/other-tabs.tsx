'use client';

import { useState } from 'react';

import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { CLIPS_STAGES } from '@/lib/templates/content-repost/stages';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection } from '@/lib/workspace/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EngineMark } from '@/components/ui/EngineMark';
import type { IconName } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { Empty } from '@/components/ui/States';

import { useWorkflowViewer } from '../../engines/use-workflow-viewer';
import { clipsInstallOf, isSetUp } from '../clips-model';
import { ClipsSteps } from '../clips-run';
import { ClipsSetUp, ClipsTarget } from '../clips-set-up';
import { WriterCard } from '../writer-card';
import { PanelHead } from '../panel-head';
import { FullClipsControls } from './full-clips';
import type { AutomationHeard } from './automation-shared';
import { AutomationActivity } from './automation-activity';
import { FullStoryXControls } from './full-storyx';

/**
 * ── The workflow's two quieter tabs (ADR-114 #3, redrawn by ADR-148) ─────────
 *
 * Automation: each automation as a panel of its own, its controls (the switch, the channel it watches, its settings)
 * beside what it worked on, each video with the step it is at. The controls read the automation once and hand the list
 * what they read, so turning one on or saving its settings is seen in both at once. Settings: what is true of the
 * workflow today, which is who writes its words (the writer's key), where it runs (each engine that holds it, by its
 * logo, and the control that sets it up) and what a run does, stage by stage, with the way to see the workflow's own
 * steps as the engine holds them.
 */

type AutomationKind = 'clips' | 'stories';

/** Each automation's panel: its icon (the band's), its name, the line that says what it does, and its list's title. */
const PANELS = {
  clips: { icon: 'zap', title: 'lts.auto.mode.clips', sub: 'auto.clips.window.sub', recent: 'auto.clips.recent' },
  stories: { icon: 'film', title: 'auto.fsx.window', sub: 'auto.fsx.window.sub', recent: 'auto.fsx.recent' },
} as const satisfies Record<AutomationKind, { icon: IconName; title: MessageKey; sub: MessageKey; recent: MessageKey }>;

export function AutomationTab({ installId, onChannel }: { installId: string | null; onChannel: () => void }) {
  return (
    <div className="flex flex-col gap-5">
      <AutomationPanel kind="clips" installId={installId} onChannel={onChannel} />
      <AutomationPanel kind="stories" installId={installId} onChannel={onChannel} />
    </div>
  );
}

/**
 * One automation: its head across the top, then its controls and, beside them on a wide screen (under them on a
 * narrow one), the videos it worked on. Where the workflow is not set up, or the automation could not be read, the
 * controls say so and the list is not drawn.
 */
function AutomationPanel({ kind, installId, onChannel }: { kind: AutomationKind; installId: string | null; onChannel: () => void }) {
  const t = useT();
  const recentId = useSteadyId();
  const [heard, setHeard] = useState<AutomationHeard | null>(null);
  const words = PANELS[kind];
  const listed = installId !== null && heard?.kind !== 'failed';

  return (
    <Card flush>
      <div className="border-b border-ink-900/[0.07] px-5 py-4 sm:px-6">
        <PanelHead icon={words.icon} title={t(words.title)} sub={t(words.sub)} />
      </div>
      <div className="grid lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className="px-5 py-5 sm:px-6">
          {kind === 'clips' ? (
            <FullClipsControls installId={installId} onChannel={onChannel} onHeard={setHeard} />
          ) : (
            <FullStoryXControls installId={installId} onChannel={onChannel} onHeard={setHeard} />
          )}
        </div>
        {listed ? (
          <section aria-labelledby={recentId} className="border-t border-ink-900/[0.07] px-5 py-5 sm:px-6 lg:border-s lg:border-t-0">
            <h3 id={recentId} className="mb-3 text-sm font-semibold text-ink-900">
              {t(words.recent)}
            </h3>
            <AutomationActivity heard={heard} kind={kind} />
          </section>
        ) : null}
      </div>
    </Card>
  );
}

export function SettingsTab({ connections }: { connections: readonly EngineConnection[] }) {
  const t = useT();
  const viewer = useWorkflowViewer();
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="lg:col-span-2">
        <WriterCard />
      </div>
      <Card>
        <PanelHead icon="server" title={t('lts.settings.where.title')} sub={t('lts.settings.where.body')} />
        {connections.length === 0 ? (
          <div className="mt-4">
            <Empty icon="server" headline={t('clips.err.notInstalled')} action={{ label: t('nav.engines'), href: '/engines' }} compact />
          </div>
        ) : (
          <ul className="mt-4 flex flex-col gap-2">
            {connections.map((connection) => (
              <WhereRow key={connection.id} connection={connection} onSteps={viewer.open} />
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <PanelHead icon="layers" title={t('lts.settings.steps.title')} sub={t('lts.settings.steps.body')} />
        <div className="mt-4">
          <ClipsSteps steps={CLIPS_STAGES.map((id) => ({ id }))} last={t('clips.how.publish')} label={t('lts.settings.steps.title')} />
        </div>
      </Card>
      {viewer.dialog}
    </div>
  );
}

/**
 * One engine the workflow runs on: its logo and name (and the engine's own name under one the person gave it), how
 * the workflow stands there, the control that sets it up, and its steps as the engine holds them.
 */
export function WhereRow({ connection, onSteps }: { connection: EngineConnection; onSteps: ReturnType<typeof useWorkflowViewer>['open'] }) {
  const t = useT();
  const { view, installsUnread } = useWorkspace();
  const install = clipsInstallOf(view.data.installs, connection.id);
  const engineName = ENGINE_REGISTRY[connection.engine].name;
  const label = connection.label || engineName;
  const ready = isSetUp(install);
  const workflowId = install?.engineWorkflowId ?? null;
  const name = t('tpl.content-repost.name');

  return (
    <li className="glass-tile flex flex-wrap items-center gap-x-3 gap-y-2 rounded-in p-3">
      <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl bg-white ring-1 ring-inset ring-ink-150">
        <EngineMark id={connection.engine} size={24} />
      </span>
      <div className="min-w-[min(100%,10rem)] flex-1">
        <p dir="auto" className="align-page break-words text-body font-semibold text-ink-900">
          {label}
        </p>
        {label !== engineName ? <p className="text-xs text-ink-600">{engineName}</p> : null}
      </div>
      {installsUnread ? null : <StatusPill tone={ready ? 'ok' : 'muted'}>{ready ? t('clips.module.ready') : t('clips.module.notSetUp')}</StatusPill>}
      {ready && workflowId ? (
        <Button size="sm" variant="paper" icon="eye" onClick={() => onSteps(connection, { id: workflowId, name })}>
          {t('wf.view.open')}
          <span className="sr-only">
            {' — '}
            <bdi>{label}</bdi>
          </span>
        </Button>
      ) : null}
      {ready ? null : (
        <div className="w-full">
          <ClipsTarget connectionId={connection.id} label={label}>
            <ClipsSetUp again={install !== null} onSetUp={() => undefined} />
          </ClipsTarget>
        </div>
      )}
    </li>
  );
}
