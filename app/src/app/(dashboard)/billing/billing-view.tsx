'use client';

import { useT } from '@/lib/prefs';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { Icon } from '@/components/ui/Icon';

import type { RightsShown } from './rights';
import { RightsSection } from './rights-section';

const PLANS = ['starter', 'business', 'scale'] as const;

/**
 * Billing is not live: no plan is sold, no card is taken, nothing is metered.
 * The page says so first, then shows the planned ladder locked (ADR-058) so a
 * customer can see where the product is going without being asked to pay for
 * something that does not exist yet. An organization that was granted something
 * sees what it holds above that (W-222 (h)); one that was not sees no trace of it.
 */
export function BillingView({ rights }: { rights: RightsShown }) {
  const t = useT();
  return (
    <RevealGroup className="flex flex-col gap-5">
      <RevealItem>
        <PageHeader title={t('bill.title')} lede={t('bill.lede')} />
      </RevealItem>
      {rights === null ? null : (
        <RevealItem>
          <RightsSection rights={rights} />
        </RevealItem>
      )}
      <RevealItem>
        <Callout icon="check-circle" tone="ok" title={t('bill.free')}>
          {t('bill.notice')}
        </Callout>
      </RevealItem>
      <RevealItem>
        <ul className="grid gap-3 md:grid-cols-3">
          {PLANS.map((p, i) => (
            <li key={p} className="flex">
              <div
                role="group"
                aria-disabled="true"
                aria-label={`${t(`bill.plan.${p}`)} — ${t('cap.soon')}`}
                className="surface-card flex flex-1 flex-col gap-3 rounded-card p-5 shadow-hair"
              >
              <div className="flex items-start justify-between gap-2">
                <p className="eyebrow">{t(`bill.plan.${p}`)}</p>
                <span className="inline-flex items-center gap-[5px] rounded-full border border-dashed border-ink-300 bg-ink-50 px-2.5 py-[3px] font-mono text-mono-sm uppercase text-ink-600 ltr:tracking-wide">
                  <Icon name="lock" size={10} strokeWidth={2} />
                  {t('cap.soon')}
                </span>
              </div>
              <p className="text-hero font-semibold tracking-tight text-ink-900">{i === 0 ? t('bill.free') : '—'}</p>
              <p className="text-body leading-relaxed text-ink-600">{t(`bill.plan.${p}.sub`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </RevealItem>
      <RevealItem>
        <ButtonLink href="/contact" otherHost iconAfter="arrow-right">
          {t('action.contactSales')}
        </ButtonLink>
      </RevealItem>
    </RevealGroup>
  );
}
