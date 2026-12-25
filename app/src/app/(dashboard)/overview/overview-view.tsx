'use client';

import Link from 'next/link';

import { cn } from '@/lib/cn';
import { engineNameParams } from '@/lib/engines/names';
import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { since, shortDate } from '@/lib/format';
import { useLocale, useT } from '@/lib/prefs';
import type { SetupStepId } from '@/lib/workspace/derive';
import { useWorkspace } from '@/lib/workspace/provider';
import { statusKey } from '@/lib/runs/status';
import { useUploads } from '@/components/uploads/upload-provider';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { Card, CardHead, LinkCard } from '@/components/ui/Card';
import { Icon, type IconName } from '@/components/ui/Icon';
import { StatusPill, type Tone } from '@/components/ui/Pill';
import { RUN_TONE } from '@/components/runs/run-tone';
import { SoonBadge } from '@/components/ui/SoonBadge';
import { Empty } from '@/components/ui/States';
import { DegradedNotice } from '@/components/ui/DegradedNotice';

const STEP_ICON: Record<SetupStepId, IconName> = { engine: 'engine', workflow: 'branch', run: 'history' };

/**
 * The first screen. When the workspace is empty it is a three-step setup; once
 * something exists it is four readouts and the two lists that matter — what
 * ran, and what needs a person. Every number is derived from one snapshot.
 */
export function OverviewView() {
  const t = useT();
  const locale = useLocale();
  const { view, stateOf, incomplete, dropped, connectionsUnread, installsUnread, runsUnread, serversUnread } = useWorkspace();
  const { uploadOf } = useUploads();
  const { setup } = view;
  const firstServer = view.servers.all[0];
  /* a step over a read that failed would be counted as not done */
  const stepsUnread = connectionsUnread || installsUnread || runsUnread;
  const noEngine = view.connected.length === 0 && !connectionsUnread;

  return (
    <RevealGroup className="flex flex-col gap-5">
      <RevealItem>
        <PageHeader title={t('ov.title')} eyebrow={t('app.tagline')} />
      </RevealItem>

      <DegradedNotice />

      {!stepsUnread && setup.doneCount < setup.steps.length ? (
        <RevealItem>
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="eyebrow">{t('ov.setup.progress', { done: setup.doneCount, total: setup.steps.length })}</p>
                <h2 className="mt-1 text-hero font-semibold tracking-tight text-ink-900">{t('ov.setup.title')}</h2>
                <p className="mt-1 max-w-prose text-body text-ink-700">{t('ov.setup.lede')}</p>
              </div>
              <ButtonLink href="/engines" variant="solid" icon="plus">
                {t('action.connectEngine')}
              </ButtonLink>
            </div>
            <ol className="mt-5 grid gap-3 sm:grid-cols-3">
              {setup.steps.map((step, i) => (
                <li key={step.id}>
                  <Link
                    href={step.href}
                    className={cn(
                      'glass-tile glass-tile-hover flex h-full flex-col gap-3 rounded-card p-4 transition-[background-color,box-shadow] duration-240 ease-brand',
                      step.done && 'opacity-80',
                    )}
                  >
                    <span className="flex items-center justify-between">
                      <span
                        className={cn(
                          'grid h-8 w-8 place-items-center rounded-full',
                          step.done ? 'bg-success-wash text-success-ink' : 'bg-white text-brand-600 shadow-hair',
                        )}
                      >
                        <Icon name={step.done ? 'check' : STEP_ICON[step.id]} size={15} strokeWidth={2} />
                      </span>
                      <span className="font-mono text-mono-sm text-ink-600">{`0${i + 1}`}</span>
                    </span>
                    <span>
                      <span className="block text-card font-semibold text-ink-900">{t(`ov.setup.${step.id}`)}</span>
                      <span className="mt-1 block text-xs leading-relaxed text-ink-600">{t(`ov.setup.${step.id}.sub`, engineNameParams(locale))}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </Card>
        </RevealItem>
      ) : null}

      <RevealItem>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat
            href="/engines"
            label={t('ov.engines.title')}
            value={figure(view.connected.length, connectionsUnread)}
            sub={view.connected.length > 0 ? t('ov.engines.connected', { n: view.connected.length }) : t(connectionsUnread ? 'state.incomplete.title' : 'ov.engines.none')}
            icon="engine"
            tone={view.erroring.length > 0 ? 'bad' : view.connected.length > 0 ? 'ok' : 'muted'}
          />
          <Stat
            href="/workflows"
            label={t('ov.workflows.title')}
            value={figure(view.installs.active.length, installsUnread)}
            sub={view.installs.active.length > 0 ? t('ov.workflows.active', { n: view.installs.active.length }) : t(installsUnread ? 'state.incomplete.title' : 'ov.workflows.none')}
            icon="branch"
            tone={view.installs.failing.length > 0 ? 'bad' : view.installs.active.length > 0 ? 'ok' : 'muted'}
          />
          <Stat
            href="/runs"
            label={t('ov.runs.title')}
            value={view.runs.successRate === null ? '—' : `${Math.round(view.runs.successRate * 100)}%`}
            sub={
              view.runs.lastAt
                ? t('ov.runs.last', { when: since(view.runs.lastAt, locale) })
                : t(runsUnread ? 'state.incomplete.title' : 'ov.runs.none')
            }
            icon="history"
            tone={view.runs.failedRecently.length > 0 ? 'warn' : view.data.runs.length > 0 ? 'ok' : 'muted'}
          />
          <Stat
            href="/servers"
            label={t('ov.servers.title')}
            value={figure(view.servers.ready, serversUnread)}
            sub={view.servers.pending > 0 ? t('alert.serverPending', { n: view.servers.pending }) : firstServer ? t(`srv.status.${firstServer.status}`) : t(serversUnread ? 'state.incomplete.title' : 'ov.servers.none')}
            icon="server"
            tone={view.servers.pending > 0 ? 'info' : 'muted'}
            badge={<SoonBadge id="managedServers" />}
          />
        </div>
      </RevealItem>

      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <RevealItem>
          <Card>
            <CardHead title={t('ov.runs.title')} sub={view.data.runs.length > 0 ? t('runs.count', { n: view.data.runs.length }) : undefined}>
              {view.data.runs.length > 0 ? (
                <ButtonLink href="/runs" size="sm" iconAfter="arrow-right">
                  {t('action.viewAll')}
                </ButtonLink>
              ) : null}
            </CardHead>
            {runsUnread && view.runs.recent.length === 0 ? (
              <p className="text-body text-ink-700">{t('state.incomplete.title')}</p>
            ) : stateOf('runs') === 'empty' ? (
              <Empty
                icon="history"
                headline={t('runs.none.title')}
                body={noEngine ? t('runs.none.noEngine') : t('runs.none.body')}
                action={noEngine ? { label: t('action.connectEngine'), href: '/engines' } : { label: t('action.sync'), href: '/runs' }}
                compact
              />
            ) : (
              /* One grid for the list, a subgrid per row: the names start where the widest status ends, in either language. */
              <ul className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3">
                {view.runs.recent.slice(0, 8).map((r) => (
                  <li key={r.id} className="rule-dotted col-span-3 grid grid-cols-subgrid items-center py-[9px]">
                    <StatusPill tone={RUN_TONE[r.status]} className="justify-self-start">
                      {t(statusKey(r, uploadOf(r.id)?.state))}
                    </StatusPill>
                    <span dir="auto" className="min-w-0 flex-1 truncate text-body text-ink-900 align-page">{r.workflowName ?? t('runs.unnamed')}</span>
                    <span className="ltr-num shrink-0 font-mono text-mono-sm text-ink-600">
                      {r.startedAt ? shortDate(r.startedAt, locale) : t('time.unknown')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </RevealItem>

        <RevealItem>
          <Card>
            <CardHead title={t('ov.alerts.title')} />
            {view.alerts.length === 0 && (incomplete || dropped > 0) ? (
              // no all-clear over what was not read
              <p className="text-body text-ink-700">{t(incomplete ? 'state.incomplete.title' : 'state.dropped.title')}</p>
            ) : view.alerts.length === 0 ? (
              <div className="flex items-center gap-3 rounded-card bg-success-wash/70 p-4 text-success-ink">
                <Icon name="check-circle" size={18} />
                <p className="text-body font-medium">{t('ov.alerts.none')}</p>
              </div>
            ) : (
              <ul className="flex flex-col">
                {view.alerts.map((a) => (
                  <li key={a.id} className="rule-dotted">
                    <Link href={a.href ?? '/overview'} className="flex items-center gap-3 py-[9px] text-body text-ink-900 hover:text-brand-700">
                      <Icon
                        name={a.tone === 'bad' ? 'alert' : a.tone === 'warn' ? 'clock' : 'info'}
                        size={15}
                        className={a.tone === 'bad' ? 'text-critical-ink' : a.tone === 'warn' ? 'text-warning-ink' : 'text-ink-600'}
                      />
                      <span className="min-w-0 flex-1">{t(a.key, a.params)}</span>
                      <Icon name="chevron-right" size={12} className="text-ink-400 rtl:rotate-180" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-4 border-t border-ink-900/[0.07] pt-4">
              <p className="eyebrow mb-2">{t('ov.engines.title')}</p>
              <ul className="flex flex-wrap gap-2">
                {view.engines.map((e) => (
                  <li
                    key={e.entry.id}
                    className={cn(
                      'inline-flex items-center gap-2 rounded-full border px-3 py-[5px] text-xs font-semibold',
                      e.connectedCount > 0 ? 'border-success-line bg-success-wash text-success-ink' : 'border-ink-900/10 bg-white/60 text-ink-600',
                    )}
                  >
                    <span aria-hidden className={cn('h-[7px] w-[7px] rounded-full', e.connectedCount > 0 ? 'bg-success-lift' : 'bg-ink-300')} />
                    <bdi>{ENGINE_REGISTRY[e.entry.id].name}</bdi>
                    <SoonBadge id={e.entry.id} className="ms-1" />
                  </li>
                ))}
              </ul>
            </div>
          </Card>
        </RevealItem>
      </div>
    </RevealGroup>
  );
}

/** A count as a tile writes it: a dash for a read that failed, never a nought. */
const figure = (count: number, unread: boolean): string => (unread && count === 0 ? '—' : String(count));

function Stat({
  href,
  label,
  value,
  sub,
  icon,
  tone,
  badge,
}: {
  href: string;
  label: string;
  value: string;
  sub: string;
  icon: IconName;
  tone: Tone;
  badge?: React.ReactNode;
}) {
  return (
    <LinkCard href={href} className="min-h-[128px]">
      <div className="flex items-start justify-between gap-2">
        <span className="eyebrow">{label}</span>
        <span className="flex items-center gap-2">
          {badge}
          <span
            className={cn(
              'grid h-7 w-7 place-items-center rounded-full',
              tone === 'ok' && 'bg-success-wash text-success-ink',
              tone === 'bad' && 'bg-critical-wash text-critical-ink',
              tone === 'warn' && 'bg-warning-wash text-warning-ink',
              tone === 'info' && 'bg-info-wash text-info-ink',
              (tone === 'muted' || tone === 'neutral') && 'bg-white/70 text-ink-600',
            )}
          >
            <Icon name={icon} size={14} />
          </span>
        </span>
      </div>
      <p className="tnum mt-3 text-kpi font-semibold tracking-tight text-ink-900">{value}</p>
      <p className="mt-1 truncate text-xs text-ink-600">{sub}</p>
    </LinkCard>
  );
}
