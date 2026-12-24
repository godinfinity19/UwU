'use client';

import { shortDate } from '@/lib/format';
import { useLocale, useT } from '@/lib/prefs';
import { useWorkspace } from '@/lib/workspace/provider';
import type { ManagedServer } from '@/lib/workspace/types';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { DegradedNotice } from '@/components/ui/DegradedNotice';
import { Icon, type IconName } from '@/components/ui/Icon';
import { StatusPill, Tag, type Tone } from '@/components/ui/Pill';
import { SoonBadge } from '@/components/ui/SoonBadge';

const SERVER_TONE = { requested: 'info', provisioning: 'info', ready: 'ok', error: 'bad', suspended: 'warn', retired: 'neutral' } as const satisfies Record<ManagedServer['status'], Tone>;
const POINTS: readonly { id: 'dedicated' | 'installed' | 'addons' | 'selfManaged'; icon: IconName }[] = [
  { id: 'dedicated', icon: 'shield' },
  { id: 'installed', icon: 'engine' },
  { id: 'addons', icon: 'puzzle' },
  { id: 'selfManaged', icon: 'key' },
];

/**
 * Managed servers (ADR-080: ours, one per customer, n8n kept closed; or the
 * customer's own, self-managed) — shown, locked, labelled Soon. Provisioning is not
 * automated, so the only control is a real one: talk to us. Servers that exist
 * (set up by hand) still list with their real status.
 */
export function ServersView() {
  const t = useT();
  const locale = useLocale();
  const { view } = useWorkspace();

  return (
    <RevealGroup className="flex flex-col gap-5">
      <RevealItem>
        <PageHeader
          title={t('srv.title')}
          lede={t('srv.lede')}
          actions={
            <ButtonLink href="/contact" otherHost variant="solid" iconAfter="arrow-right">
              {t('action.contactSales')}
            </ButtonLink>
          }
        />
      </RevealItem>

      <DegradedNotice />

      <RevealItem>
        <div role="group" aria-disabled="true" aria-label={`${t('srv.title')} — ${t('cap.soon')}`} className="surface-card rounded-card p-5 shadow-hair">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">{t('cap.soonTitle')}</p>
              <p className="mt-1 max-w-prose text-body text-ink-700">{t('srv.soon.body')}</p>
            </div>
            <SoonBadge id="managedServers" />
          </div>
          <ul className="mt-5 grid gap-3 sm:grid-cols-2">
            {POINTS.map((p) => (
              <li key={p.id} className="glass-tile flex gap-3 rounded-card p-4">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-brand-600 shadow-hair">
                  <Icon name={p.icon} size={16} />
                </span>
                <div>
                  <p className="text-body font-semibold text-ink-900">{t(`srv.point.${p.id}`)}</p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-600">{t(`srv.point.${p.id}.sub`)}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </RevealItem>

      {view.servers.all.length > 0 ? (
        <RevealItem>
          <Card>
            <CardHead title={t('srv.title')} sub={String(view.servers.all.length)} />
            <ul className="flex flex-col">
              {view.servers.all.map((s) => (
                <li key={s.id} className="rule-dotted flex flex-wrap items-center gap-3 py-[10px]">
                  <StatusPill tone={SERVER_TONE[s.status]}>{t(`srv.status.${s.status}`)}</StatusPill>
                  <span className="min-w-0 flex-1 truncate text-body font-medium text-ink-900">{s.hostname ?? s.provider}</span>
                  {s.region ? <Tag>{s.region}</Tag> : null}
                  {s.plan ? <Tag>{s.plan}</Tag> : null}
                  <span className="ltr-num font-mono text-mono-sm text-ink-600">{shortDate(s.requestedAt, locale)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </RevealItem>
      ) : null}
    </RevealGroup>
  );
}
