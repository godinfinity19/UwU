'use client';

import { useId } from 'react';

import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import { CLIPS_STAGES } from '@/lib/templates/content-repost/stages';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection } from '@/lib/workspace/types';
import { Button } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon, type IconName } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { TemplateSoonBadge } from '@/components/ui/SoonBadge';
import { Empty } from '@/components/ui/States';

import { useWorkflowViewer } from '../../engines/use-workflow-viewer';
import { clipsInstallOf, isSetUp } from '../clips-model';
import { ClipsSteps } from '../clips-run';
import { ClipsSetUp, ClipsTarget } from '../clips-set-up';
import { EditorKeyCard } from '../editor-key';

/**
 * ── The workflow's two quieter tabs (ADR-114 #3) ─────────────────────────────
 *
 * Automation: the rules that will run the workflow by themselves, drawn and
 * locked with full automation. Settings: what is true of the workflow today,
 * which is where it runs (each engine that holds it, and the control that sets
 * it up) and what a run does, stage by stage, with the way to see the
 * workflow's own steps as the engine holds them.
 */

const RULES = [
  { icon: 'platforms', words: 'lts.auto.f.import' },
  { icon: 'sliders', words: 'lts.auto.f.process' },
  { icon: 'calendar', words: 'lts.auto.f.publish' },
  { icon: 'gauge', words: 'lts.auto.f.insights' },
] as const satisfies readonly { icon: IconName; words: MessageKey }[];

export function AutomationTab() {
  const t = useT();
  const titleId = useId();
  return (
    <Card>
      <div role="group" aria-labelledby={titleId} aria-disabled="true">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 id={titleId} className="text-card font-semibold text-ink-900">
            {t('lts.automation.title')}
          </h2>
          <TemplateSoonBadge id="content-repost" />
        </div>
        <p className="mt-1 max-w-prose text-body text-ink-700">{t('lts.automation.body')}</p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {RULES.map((rule) => (
            <li key={rule.words} className="glass-tile flex items-center gap-3 rounded-in p-3.5 text-body text-ink-700">
              <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-in border border-ink-150 bg-white/70 text-ink-600">
                <Icon name={rule.icon} size={16} />
              </span>
              {t(rule.words)}
            </li>
          ))}
        </ul>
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
