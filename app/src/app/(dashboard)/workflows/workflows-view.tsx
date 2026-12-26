'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { cn } from '@/lib/cn';
import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { since } from '@/lib/format';
import { useLocale, useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { TEMPLATE_REGISTRY, type TemplateId } from '@/lib/templates/catalog';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection, WorkflowInstall } from '@/lib/workspace/types';
import { Glint } from '@/components/motion/Glint';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { DegradedNotice } from '@/components/ui/DegradedNotice';
import { EngineMark } from '@/components/ui/EngineMark';
import { Figure } from '@/components/ui/Figure';
import { Icon, type IconName } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';
import { StatusPill, Tag, type Tone } from '@/components/ui/Pill';
import { Segmented } from '@/components/ui/Segmented';
import { TemplateSoonBadge } from '@/components/ui/SoonBadge';

import { EngineWorkflows } from '../engines';
import { useWorkflowViewer } from '../engines/use-workflow-viewer';

import { CLIPS_TEMPLATE } from './clips-model';
import { useUploads } from '@/components/uploads/upload-provider';
import { useClipsConnections } from './use-clips-connections';
import { enabledCount, shownRows, workflowRows, workingCount, type WorkflowFilter, type WorkflowRow, type WorkflowRowState } from './workflow-list';

/**
 * ── My workflows: the list (ADR-114, the owner's Miro board, frame 01) ──────
 *
 * Three figures, then one pane of rows: every workflow of the catalogue, open
 * where it works for this organization and locked where it is not built
 * (ADR-058), and any install of a workflow the catalogue does not know. An open
 * row says how the workflow stands and leads to its own page; where the engine
 * gave the install an id, its steps open read-only (ADR-075). Under the list,
 * the workflows each connected engine already holds, read live and never stored
 * (ADR-069), and the way to ask for one made to order.
 *
 * Which workflows work is the engine's own word, asked while the page is open
 * (`useClipsConnections`): the catalogue calls Long to Shorts "soon" at large,
 * and it is open only where an engine holds it.
 */

const TEMPLATE_ICON = {
  'lead-capture': 'user',
  'order-confirmation': 'check-circle',
  'daily-report': 'gauge',
  'appointment-reminders': 'calendar',
  'content-repost': 'scissors',
  'support-triage': 'chat',
} as const satisfies Record<TemplateId, IconName>;

const STATE_TONE = { running: 'info', enabled: 'ok', setup: 'muted' } as const satisfies Record<Exclude<WorkflowRowState, 'soon'>, Tone>;

export function WorkflowsView() {
  const t = useT();
  const locale = useLocale();
  const { view } = useWorkspace();
  const viewer = useWorkflowViewer();
  const clipsConnections = useClipsConnections();
  const [filter, setFilter] = useState<WorkflowFilter>('all');
  const [text, setText] = useState('');
  const listId = useSteadyId();

  const { uploadOf } = useUploads();
  const worksHere = clipsConnections.length > 0;
  const rows = useMemo(
    () =>
      workflowRows({
        installs: view.data.installs,
        runs: view.data.runs,
        available: new Set<TemplateId>(worksHere ? [CLIPS_TEMPLATE] : []),
        uploadOf: (runId) => uploadOf(runId)?.state,
      }),
    [view.data.installs, view.data.runs, worksHere, uploadOf],
  );
  const nameOf = (row: WorkflowRow): string => (row.kind === 'template' ? t(`tpl.${row.id}.name`) : row.install.templateId);
  const shown = shownRows(rows, { filter, text }, nameOf);
  const open = rows.filter((row) => row.href !== null);
  const onlyOpen = open.length === 1 ? open[0] : undefined;
  const working = workingCount(view.data.runs, (runId) => uploadOf(runId)?.state);
  const connectionOf = (install: WorkflowInstall | null): EngineConnection | null =>
    install ? (view.data.connections.find((c) => c.id === install.connectionId) ?? null) : null;

  return (
    <RevealGroup className="flex flex-col gap-5">
      <RevealItem>
        <PageHeader
          title={t('wf.title')}
          lede={t('wf.lede')}
          actions={
            <>
              {onlyOpen?.href ? (
                // on a phone two actions leave the title a strip of a column: the row's own "Open" is the way in there
                <ButtonLink href={onlyOpen.href} icon="settings" className="hidden sm:inline-flex">
                  {t('wf.configure')}
                  <span className="sr-only"> — {nameOf(onlyOpen)}</span>
                </ButtonLink>
              ) : null}
              <ButtonLink href="/runs" variant="solid" iconAfter="arrow-right">
                {t('nav.runs')}
              </ButtonLink>
            </>
          }
        />
      </RevealItem>

      <DegradedNotice />

      <RevealItem>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Figure icon="check-circle" label={t('wf.stat.enabled')} value={String(enabledCount(rows))} />
          <Figure icon="activity" label={t('wf.stat.working')} value={String(working)} />
          <Figure icon="clock" label={t('wf.stat.latest')} value={view.runs.lastAt ? since(view.runs.lastAt, locale) : t('wf.stat.never')} />
        </ul>
      </RevealItem>

      <RevealItem>
        <Card flush>
          <div className="flex flex-wrap items-center gap-3 border-b border-ink-900/[0.07] px-5 py-3">
            <h2 id={listId} className="sr-only">
              {t('wf.list.title')}
            </h2>
            <Segmented
              value={filter}
              onChange={setFilter}
              items={[
                { key: 'all', label: t('wf.filter.all') },
                { key: 'enabled', label: t('wf.filter.enabled') },
                { key: 'running', label: t('wf.filter.running') },
              ]}
              label={t('wf.filter.label')}
              size="sm"
              grow={false}
            />
            <div className="relative ms-auto min-w-[min(100%,12rem)] flex-1 sm:max-w-xs">
              <Icon name="search" size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-500" />
              <input
                type="search"
                value={text}
                onChange={(event) => setText(event.target.value)}
                aria-label={t('wf.search.label')}
                placeholder={t('wf.search.label')}
                className={cn(inputClass, 'h-[32px] ps-8 text-sm')}
              />
            </div>
          </div>
          {shown.length === 0 ? (
            <p role="status" className="px-5 py-10 text-center text-body text-ink-700">
              {t('wf.search.none')}
            </p>
          ) : (
            <ul aria-labelledby={listId}>
              {shown.map((row) => (
                <WorkflowListRow
                  key={row.kind === 'template' ? row.id : row.install.id}
                  row={row}
                  name={nameOf(row)}
                  connection={connectionOf(row.install)}
                  onSteps={(connection, workflowId, name) => viewer.open(connection, { id: workflowId, name })}
                />
              ))}
            </ul>
          )}
          <p className="border-t border-ink-900/[0.07] px-5 py-3 text-xs text-ink-600">{t('wf.list.note')}</p>
        </Card>
      </RevealItem>

      <RevealItem>
        <div className={cn('grid gap-4', view.data.connections.length > 0 && 'lg:grid-cols-[minmax(0,1fr)_320px]')}>
          {view.data.connections.length > 0 ? (
            <Card>
              <CardHead title={t('wf.yours.title')} sub={String(view.data.connections.length)} />
              <p className="-mt-2 text-body text-ink-600">{t('wf.yours.sub')}</p>
              <ul className="mt-3 grid gap-3 xl:grid-cols-2">
                {view.data.connections.map((c) => (
                  <li key={c.id} className="glass-tile flex flex-col gap-2 rounded-in p-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <EngineMark id={c.engine} size={24} />
                      <span dir="auto" className="min-w-0 truncate text-body font-semibold text-ink-900 align-page">
                        {c.label || ENGINE_REGISTRY[c.engine].name}
                      </span>
                    </div>
                    <EngineWorkflows connection={c} />
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {/* the one card that offers a person's own work (ADR-148): the logo's ring and seal, the light crossing it */}
          <Card className="vip-card brand-pattern relative h-fit overflow-clip">
            <Glint />
            <div className="flex items-center gap-3">
              <span aria-hidden className="vip-seal relative grid size-14 shrink-0 place-items-center">
                <Image src="/brand/logo-320.webp" alt="" width={56} height={56} unoptimized draggable={false} className="relative select-none" />
              </span>
              <p className="eyebrow">{t('action.contactSales')}</p>
            </div>
            <h2 className="mt-4 text-hero font-semibold tracking-tight text-ink-900">{t('wf.custom.title')}</h2>
            <p className="mt-2 text-body leading-relaxed text-ink-700">{t('wf.custom.body')}</p>
            <ButtonLink href="/contact" otherHost variant="solid" iconAfter="arrow-right" className="mt-5 rtl:[&>svg]:-scale-x-100">
              {t('action.contactSales')}
            </ButtonLink>
          </Card>
        </div>
      </RevealItem>
      {viewer.dialog}
    </RevealGroup>
  );
}

/**
 * One workflow. An open row names it with a link to its page and says how it stands; a locked row is a group
 * that says "Soon" and offers nothing. The name keeps a line of its own on a phone and wraps, never truncates.
 */
function WorkflowListRow({
  row,
  name,
  connection,
  onSteps,
}: {
  row: WorkflowRow;
  name: string;
  connection: EngineConnection | null;
  onSteps: (connection: EngineConnection, workflowId: string, name: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const template = row.kind === 'template' ? TEMPLATE_REGISTRY[row.id] : null;
  const icon: IconName = row.kind === 'template' ? TEMPLATE_ICON[row.id] : 'branch';
  const workflowId = row.install?.engineWorkflowId ?? null;

  if (row.state === 'soon' && row.kind === 'template') {
    return (
      <li className="border-t border-ink-900/[0.06] first:border-t-0">
        <div role="group" aria-disabled aria-label={`${name} — ${t('cap.soon')}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
          <RowIcon name={icon} locked />
          <div className="min-w-[min(100%,13rem)] flex-1 basis-[14rem]">
            <h3 className="text-card font-semibold text-ink-700">{name}</h3>
            <p className="mt-0.5 text-xs text-ink-600">{t(`wf.cat.${TEMPLATE_REGISTRY[row.id].category}`)}</p>
          </div>
          <p className="min-w-[min(100%,14rem)] flex-[2] basis-[18rem] text-body text-ink-600">{t(`tpl.${row.id}.desc`)}</p>
          <TemplateSoonBadge id={row.id} className="ms-auto" />
        </div>
      </li>
    );
  }

  return (
    <li className="border-t border-ink-900/[0.06] first:border-t-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
        <RowIcon name={icon} />
        <div className="min-w-[min(100%,13rem)] flex-1 basis-[14rem]">
          <h3 className="break-words text-card font-semibold text-ink-900">
            {row.href ? (
              <Link href={row.href} className="rounded-sm underline-offset-4 hover:underline focus-visible:underline">
                {name}
              </Link>
            ) : (
              <span dir="auto" className="align-page">
                {name}
              </span>
            )}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-600">
            {template ? <Tag>{t(`wf.cat.${template.category}`)}</Tag> : null}
            {row.install ? <Tag>{t('wf.version', { n: row.install.templateVersion })}</Tag> : null}
            {connection ? <Tag caps={false}>{connection.label || ENGINE_REGISTRY[connection.engine].name}</Tag> : null}
          </div>
        </div>
        <div className="min-w-[min(100%,14rem)] flex-[2] basis-[18rem]">
          {row.kind === 'template' ? <p className="text-body text-ink-700">{t(`tpl.${row.id}.desc`)}</p> : null}
          <p className="mt-0.5 text-xs text-ink-600">{row.lastAt ? t('wf.row.last', { when: since(row.lastAt, locale) }) : t('wf.row.never')}</p>
        </div>
        <div className="ms-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
          {row.state === 'soon' ? null : (
            <StatusPill tone={STATE_TONE[row.state]}>{row.state === 'running' ? t('wf.state.running', { n: row.working }) : t(`wf.state.${row.state}`)}</StatusPill>
          )}
          {connection && workflowId ? (
            <Button size="sm" variant="ghost" icon="eye" onClick={() => onSteps(connection, workflowId, name)}>
              {t('wf.view.open')}
              <span className="sr-only"> — {name}</span>
            </Button>
          ) : null}
          {row.href ? (
            <ButtonLink href={row.href} size="sm" iconAfter="arrow-right">
              {t('action.open')}
              <span className="sr-only"> — {name}</span>
            </ButtonLink>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/** The row's mark: what kind of workflow it is, quieter on a locked row. Decorative: the name is beside it. */
function RowIcon({ name, locked = false }: { name: IconName; locked?: boolean }) {
  return (
    <span aria-hidden className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-in border border-ink-150 bg-white/70', locked ? 'text-ink-400' : 'text-ink-700')}>
      <Icon name={name} size={19} />
    </span>
  );
}
