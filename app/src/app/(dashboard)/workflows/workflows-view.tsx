'use client';

import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { shortDate } from '@/lib/format';
import { useLocale, useT } from '@/lib/prefs';
import { TEMPLATE_ORDER, TEMPLATE_REGISTRY, isTemplateId, templatesIn, type TemplateEntry } from '@/lib/templates/catalog';
import { useWorkspace } from '@/lib/workspace/provider';
import type { WorkflowInstall } from '@/lib/workspace/types';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { EngineMark } from '@/components/ui/EngineMark';
import { DegradedNotice } from '@/components/ui/DegradedNotice';
import { StatusPill, Tag, type Tone } from '@/components/ui/Pill';
import { TemplateSoonBadge } from '@/components/ui/SoonBadge';
import { Empty } from '@/components/ui/States';

import { EngineWorkflows } from '../engines';
import { useWorkflowViewer } from '../engines/use-workflow-viewer';

import { ClipsEntry } from './clips-module';
import { useClipsConnections } from './use-clips-connections';

const INSTALL_TONE = { installing: 'info', active: 'ok', inactive: 'muted', error: 'bad', removed: 'neutral' } as const satisfies Record<WorkflowInstall['status'], Tone>;

/**
 * Installed workflows first — the thing that is running, each openable
 * read-only as its steps once the engine has given it an id (ADR-075) — then
 * the way into clips from a YouTube video, the content-repost template tried by
 * hand on a page of its own (`clips-module.tsx`, ADR-113), only where an n8n
 * connection's engine holds its workflow or it was set up on one
 * (`useClipsConnections`; no card where there is none), then
 * the workflows the customer already has in each connected engine (read live,
 * on request, with the panel the Engines page uses — ADR-069), then the
 * catalogue. Every
 * catalogue entry today is `soon`, shown locked with no install control
 * (ADR-058): the catalogue is the roadmap until a builder exists.
 */
export function WorkflowsView() {
  const t = useT();
  const locale = useLocale();
  const { view, stateOf } = useWorkspace();
  const built = templatesIn('built').length;
  const viewer = useWorkflowViewer();
  const clipsConnections = useClipsConnections();

  return (
    <RevealGroup className="flex flex-col gap-5">
      <RevealItem>
        <PageHeader title={t('wf.title')} lede={t('wf.lede')} eyebrow={t('cap.builtOf', { built, total: TEMPLATE_ORDER.length })} />
      </RevealItem>

      <DegradedNotice />

      <RevealItem>
        <Card>
          <CardHead title={t('wf.installed')} sub={view.installs.all.length > 0 ? String(view.installs.all.length) : undefined} />
          {stateOf('workflows') === 'empty' ? (
            <Empty icon="branch" headline={t('wf.none.title')} body={t('wf.none.body')} action={{ label: t('action.contactSales'), href: '/contact' }} compact />
          ) : (
            <ul className="flex flex-col">
              {view.installs.all.map((i) => {
                const connection = view.data.connections.find((c) => c.id === i.connectionId);
                const name = isTemplateId(i.templateId) ? t(`tpl.${i.templateId}.name`) : i.templateId;
                const workflowId = i.engineWorkflowId;
                return (
                  // The name keeps a line of its own on a phone — it wraps, never truncates — and the details drop below it.
                  <li key={i.id} className="rule-dotted flex flex-wrap items-center gap-x-3 gap-y-1.5 py-[10px]">
                    <StatusPill tone={INSTALL_TONE[i.status]}>{t(`wf.status.${i.status}`)}</StatusPill>
                    <span dir="auto" className="min-w-[min(100%,12rem)] flex-1 break-words text-body font-medium text-ink-900 align-page">
                      {name}
                    </span>
                    <div className="ms-auto flex flex-wrap items-center justify-end gap-2">
                      <Tag>{t('wf.version', { n: i.templateVersion })}</Tag>
                      {connection ? <Tag caps={false}>{connection.label || ENGINE_REGISTRY[connection.engine].name}</Tag> : null}
                      <span className="ltr-num font-mono text-mono-sm text-ink-600">{shortDate(i.installedAt, locale)}</span>
                      {connection && workflowId ? (
                        <Button size="sm" variant="ghost" icon="eye" onClick={() => viewer.open(connection, { id: workflowId, name })}>
                          {t('wf.view.open')}
                          <span className="sr-only"> — {name}</span>
                        </Button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </RevealItem>

      {clipsConnections.length > 0 ? (
        <RevealItem>
          <ClipsEntry />
        </RevealItem>
      ) : null}

      {view.data.connections.length > 0 ? (
        <RevealItem>
          <Card>
            <CardHead title={t('wf.yours.title')} sub={String(view.data.connections.length)} />
            <p className="-mt-2 text-body text-ink-600">{t('wf.yours.sub')}</p>
            <ul className="mt-3 grid gap-3 lg:grid-cols-2">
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
        </RevealItem>
      ) : null}

      <RevealItem>
        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <section aria-labelledby="catalogue">
            <h2 id="catalogue" className="eyebrow mb-3 px-1">
              {t('wf.catalogue')}
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {TEMPLATE_ORDER.map((id) => (
                <TemplateCard key={id} entry={TEMPLATE_REGISTRY[id]} />
              ))}
            </ul>
          </section>

          <Card tone="ink" className="h-fit">
            <p className="eyebrow text-white/60">{t('action.contactSales')}</p>
            <h3 className="mt-2 text-hero font-semibold tracking-tight text-white">{t('wf.custom.title')}</h3>
            <p className="mt-2 text-body leading-relaxed text-white/75">{t('wf.custom.body')}</p>
            <ButtonLink href="/contact" variant="onInkSolid" iconAfter="arrow-right" className="mt-5">
              {t('action.contactSales')}
            </ButtonLink>
          </Card>
        </div>
      </RevealItem>
      {viewer.dialog}
    </RevealGroup>
  );
}

function TemplateCard({ entry }: { entry: TemplateEntry }) {
  const t = useT();
  const soon = entry.state === 'soon';
  return (
    <li className="flex">
      <div
        role="group"
        aria-disabled={soon || undefined}
        aria-label={`${t(`tpl.${entry.id}.name`)}${soon ? ` — ${t('cap.soon')}` : ''}`}
        className="surface-card flex flex-1 flex-col gap-3 rounded-card p-4 shadow-hair"
      >
      <div className="flex items-start justify-between gap-2">
        <Tag>{t(`wf.cat.${entry.category}`)}</Tag>
        <TemplateSoonBadge id={entry.id} />
      </div>
      <div>
        <h3 className="text-card font-semibold text-ink-900">{t(`tpl.${entry.id}.name`)}</h3>
        <p className="mt-1 text-xs leading-relaxed text-ink-600">{t(`tpl.${entry.id}.desc`)}</p>
      </div>
      <dl className="mt-auto flex flex-col gap-1.5 text-xs text-ink-600">
        <div className="flex flex-wrap items-center gap-1.5">
          <dt className="font-mono text-mono-sm uppercase tracking-caps text-ink-600">{t('wf.engines')}</dt>
          {entry.engines.map((e) => (
            <dd key={e}>
              <Tag caps={false}>
                <bdi>{ENGINE_REGISTRY[e].name}</bdi>
              </Tag>
            </dd>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <dt className="font-mono text-mono-sm uppercase tracking-caps text-ink-600">{t('wf.needs')}</dt>
          {entry.needs.map((n) => (
            <dd key={n}>{t(`needs.${n}`)}</dd>
          ))}
        </div>
      </dl>
      </div>
    </li>
  );
}
