'use client';

import { useMemo, useState, useTransition } from 'react';

import { cn } from '@/lib/cn';
import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { duration, shortDate } from '@/lib/format';
import { useLocale, useT } from '@/lib/prefs';
import { useWorkspace } from '@/lib/workspace/provider';
import { type RunStatus, type WorkflowRun } from '@/lib/workspace/types';
import { ENGINE_RUN_STATUSES } from '@/lib/engines/port';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { RunProgressBar, RunStoppedAt } from '@/components/runs/RunProgress';
import { PageHeader } from '@/components/shell/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DegradedNotice } from '@/components/ui/DegradedNotice';
import { Icon } from '@/components/ui/Icon';
import { StatusPill, Tag, type Tone } from '@/components/ui/Pill';
import { Segmented, type SegItem } from '@/components/ui/Segmented';
import { Empty } from '@/components/ui/States';

import { syncEngineRuns } from '@/app/(dashboard)/engines/actions';
import { useWorkflowViewer } from '@/app/(dashboard)/engines/use-workflow-viewer';

const RUN_TONE = { queued: 'muted', running: 'info', succeeded: 'ok', failed: 'bad', cancelled: 'neutral' } as const satisfies Record<RunStatus, Tone>;
type Filter = 'all' | RunStatus;

function runSeconds(run: WorkflowRun): number | null {
  if (!run.startedAt || !run.finishedAt) return null;
  const s = Date.parse(run.startedAt);
  const e = Date.parse(run.finishedAt);
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return null;
  return Math.round((e - s) / 1000);
}

/**
 * The run history, as a table on wide screens and a list on narrow ones.
 * Sync is per connection and idempotent; the status filter is a view over the
 * snapshot, never a second fetch. A run's workflow opens read-only from its
 * name (ADR-075) — from a failed run straight to the steps that ran.
 */
export function RunsView() {
  const t = useT();
  const locale = useLocale();
  const { view, stateOf, toast, retry } = useWorkspace();
  const [filter, setFilter] = useState<Filter>('all');
  const [pending, start] = useTransition();
  const [syncing, setSyncing] = useState<string | null>(null);
  const viewer = useWorkflowViewer();

  const rows = useMemo(
    () => (filter === 'all' ? view.data.runs : view.data.runs.filter((r) => r.status === filter)),
    [view.data.runs, filter],
  );

  const sync = (connectionId: string) => {
    setSyncing(connectionId);
    start(async () => {
      const res = await syncEngineRuns(connectionId);
      toast(res.ok ? 'ok' : 'bad', t(res.key, res.params));
      setSyncing(null);
      retry();
    });
  };

  const items: SegItem<Filter>[] = [
    { key: 'all', label: t('runs.filter.all') },
    ...ENGINE_RUN_STATUSES.map((s) => ({ key: s, label: t(`runs.status.${s}`) })),
  ];

  return (
    <RevealGroup className="flex flex-col gap-5">
      <RevealItem>
        <PageHeader
          title={t('runs.title')}
          lede={t('runs.lede')}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {view.connected.map((c) => (
                <Button key={c.id} icon="history" disabled={pending} onClick={() => sync(c.id)}>
                  {syncing === c.id ? t('action.syncing') : t('runs.syncFrom', { label: c.label || ENGINE_REGISTRY[c.engine].name })}
                </Button>
              ))}
            </div>
          }
        />
      </RevealItem>

      <DegradedNotice />

      <RevealItem>
        <div className="grid gap-3 sm:grid-cols-3">
          <Metric label={t('runs.total')} value={String(view.data.runs.length)} />
          <Metric label={t('runs.rate')} value={view.runs.successRate === null ? '—' : `${Math.round(view.runs.successRate * 100)}%`} />
          <Metric label={t('runs.status.running')} value={String(view.runs.running.length)} />
        </div>
      </RevealItem>

      <RevealItem>
        <Card flush>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-900/[0.07] px-5 py-3">
            <Segmented value={filter} onChange={setFilter} items={items} label={t('runs.col.status')} size="sm" grow={false} />
            <span className="font-mono text-mono-sm text-ink-600">{t('runs.count', { n: rows.length })}</span>
          </div>

          {stateOf('runs') === 'empty' ? (
            <div className="p-5">
              <Empty
                icon="history"
                headline={t('runs.none.title')}
                body={view.connected.length === 0 ? t('runs.none.noEngine') : t('runs.none.body')}
                action={view.connected.length === 0 ? { label: t('action.connectEngine'), href: '/engines' } : undefined}
              />
            </div>
          ) : rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-body text-ink-600">{t('cmd.empty')}</p>
          ) : (
            <table className="w-full border-collapse text-start">
              <thead className="hidden md:table-header-group">
                <tr className="text-start">
                  {(['status', 'workflow', 'engine', 'started', 'duration'] as const).map((k) => (
                    <th key={k} scope="col" className="eyebrow whitespace-nowrap px-5 py-3 text-start font-semibold">
                      {t(`runs.col.${k}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const connection = view.data.connections.find((c) => c.id === r.connectionId);
                  const secs = runSeconds(r);
                  return (
                    <tr key={r.id} className="border-t border-ink-900/[0.06] align-middle transition-colors duration-150 ease-brand hover:bg-white/50">
                      <td className="whitespace-nowrap px-5 py-3">
                        <StatusPill tone={RUN_TONE[r.status]}>{t(`runs.status.${r.status}`)}</StatusPill>
                      </td>
                      {/* `max-w-0` + `w-full`: the cell takes what the other columns leave, and its name wraps there — without it a
                          long name or error line widens the whole table past a phone's screen (the table's own min-content wins). The
                          name wraps rather than truncates, as in a connection's list: an ellipsis on an English name in a right-to-left
                          row cuts its beginning, the part a person recognises. */}
                      <td className="w-full max-w-0 px-5 py-3">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          {connection ? (
                            <button
                              type="button"
                              onClick={() => viewer.open(connection, { id: r.engineWorkflowId, name: r.workflowName ?? t('runs.unnamed') })}
                              className="group inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-sm text-start text-body font-medium text-ink-900 underline-offset-4 hover:underline"
                            >
                              <span dir="auto" className="min-w-0 break-words align-page">
                                {r.workflowName ?? t('runs.unnamed')}
                              </span>
                              <Icon name="eye" size={13} className="shrink-0 text-ink-400 transition-colors duration-150 ease-brand group-hover:text-ink-700" />
                              <span className="sr-only"> — {t('wf.view.open')}</span>
                            </button>
                          ) : (
                            <span dir="auto" className="min-w-0 break-words text-body font-medium text-ink-900 align-page">
                              {r.workflowName ?? t('runs.unnamed')}
                            </span>
                          )}
                          {r.installId ? <Tag>{t('runs.ours')}</Tag> : null}
                        </div>
                        {r.progress && (r.status === 'running' || r.status === 'queued') ? (
                          <RunProgressBar progress={r.progress} name={r.workflowName ?? t('runs.unnamed')} />
                        ) : null}
                        {r.error ? <p className="ltr-num mt-1 truncate font-mono text-mono-sm text-critical-ink align-page">{r.error}</p> : null}
                        {r.progress && r.status === 'failed' ? <RunStoppedAt progress={r.progress} /> : null}
                      </td>
                      <td className="hidden whitespace-nowrap px-5 py-3 text-xs text-ink-600 md:table-cell">
                        {connection ? connection.label || ENGINE_REGISTRY[connection.engine].name : '—'}
                      </td>
                      <td className="ltr-num hidden whitespace-nowrap px-5 py-3 font-mono text-mono-lg text-ink-600 md:table-cell">
                        {r.startedAt ? shortDate(r.startedAt, locale) : t('time.unknown')}
                      </td>
                      <td className={cn('ltr-num hidden whitespace-nowrap px-5 py-3 font-mono text-mono-lg md:table-cell', secs === null ? 'text-ink-600' : 'text-ink-600')}>
                        {secs === null ? (r.status === 'running' ? <Icon name="spinner" size={13} className="animate-spin" /> : '—') : duration(secs)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </RevealItem>
      {viewer.dialog}
    </RevealGroup>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <Card className="min-h-[96px]">
      <p className="eyebrow">{label}</p>
      <p className="tnum mt-2 text-kpi font-semibold tracking-tight text-ink-900">{value}</p>
    </Card>
  );
}
