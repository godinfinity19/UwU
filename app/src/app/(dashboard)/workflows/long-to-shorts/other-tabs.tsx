'use client';



import { ENGINE_REGISTRY } from '@/lib/engines/registry';

import { useT } from '@/lib/prefs';
import { CLIPS_STAGES } from '@/lib/templates/content-repost/stages';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection } from '@/lib/workspace/types';
import { Button } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';

import { Empty } from '@/components/ui/States';

import { useWorkflowViewer } from '../../engines/use-workflow-viewer';
import { clipsInstallOf, isSetUp } from '../clips-model';
import { ClipsSteps } from '../clips-run';
import { ClipsSetUp, ClipsTarget } from '../clips-set-up';
import { EditorKeyCard } from '../editor-key';
import { AutomationActivity } from './full-storyx';

/**
 * ── The workflow's two quieter tabs (ADR-114 #3) ─────────────────────────────
 *
 * Automation: what full automation of clips and Full StoryX worked on, each video with the step it is at (it lived in
 * the band until the owner read it as the channel's list, 2026-11-29; clips run by themselves since ADR-143). Settings: what is true of the workflow today, which is where it runs (each engine that
 * holds it, and the control that sets it up) and what a run does, stage by stage, with the way to see the workflow's
 * own steps as the engine holds them.
 */

export function AutomationTab({ installId }: { installId: string | null }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHead title={t('auto.clips.recent')} />
        <p className="max-w-prose text-body text-ink-700">{t('lts.activity.body')}</p>
        <div className="mt-3">
          <AutomationActivity installId={installId} kind="clips" />
        </div>
      </Card>
      <Card>
        <CardHead title={t('auto.fsx.recent')} />
        <p className="max-w-prose text-body text-ink-700">{t('lts.activity.body')}</p>
        <div className="mt-3">
          <AutomationActivity installId={installId} />
        </div>
      </Card>
    </div>
  );
}

export function SettingsTab({ connections }: { connections: readonly EngineConnection[] }) {
  const t = useT();
  const viewer = useWorkflowViewer();
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="lg:col-span-2">
        <EditorKeyCard />
      </div>
      <Card>
        <CardHead title={t('lts.settings.where.title')} />
        <p className="text-body text-ink-700">{t('lts.settings.where.body')}</p>
        {connections.length === 0 ? (
          <div className="mt-3">
            <Empty icon="server" headline={t('clips.err.notInstalled')} action={{ label: t('nav.engines'), href: '/engines' }} compact />
          </div>
        ) : (
          <ul className="mt-3 flex flex-col">
            {connections.map((connection) => (
              <WhereRow key={connection.id} connection={connection} onSteps={viewer.open} />
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardHead title={t('lts.settings.steps.title')} />
        <ClipsSteps steps={CLIPS_STAGES.map((id) => ({ id }))} last={t('clips.how.publish')} label={t('lts.settings.steps.title')} />
      </Card>
      {viewer.dialog}
    </div>
  );
}

/** One engine the workflow runs on: how it stands there, the control that sets it up, and its steps as the engine holds them. */
function WhereRow({ connection, onSteps }: { connection: EngineConnection; onSteps: ReturnType<typeof useWorkflowViewer>['open'] }) {
  const t = useT();
  const { view } = useWorkspace();
  const install = clipsInstallOf(view.data.installs, connection.id);
  const label = connection.label || ENGINE_REGISTRY[connection.engine].name;
  const ready = isSetUp(install);
  const workflowId = install?.engineWorkflowId ?? null;
  const name = t('tpl.content-repost.name');

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-ink-900/[0.06] py-3 first:border-t-0">
      <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-in border border-ink-150 bg-white/70 text-ink-700">
        <Icon name="server" size={16} />
      </span>
      <p dir="auto" className="align-page min-w-[min(100%,10rem)] flex-1 break-words text-body font-semibold text-ink-900">
        {label}
      </p>
      <StatusPill tone={ready ? 'ok' : 'muted'}>{ready ? t('clips.module.ready') : t('clips.module.notSetUp')}</StatusPill>
      {ready && workflowId ? (
        <Button size="sm" variant="ghost" icon="eye" onClick={() => onSteps(connection, { id: workflowId, name })}>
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
