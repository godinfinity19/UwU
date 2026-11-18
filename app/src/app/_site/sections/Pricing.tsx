'use client';

import { cn } from '@/lib/cn';
import { usePrefs, useT } from '@/lib/prefs';
import { Glint } from '@/components/motion/Glint';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { ButtonLink } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';

import { MoreLink } from '../MoreLink';
import { CARD_PAD, SPACE, Section, SectionHead } from '../Section';
import { LIVE_PLAN, PLAN_ORDER, SITE_URLS, siteCopy, type PlanId } from '../content';
import { useSiteLinks } from '../SiteLinks';

/**
 * The planned ladder, the same three plans the dashboard's Billing page shows
 * (`bill.plan.*`). Only the free tier is live, so it is the one that is lit and
 * the only one with a sign-up button; the others carry "Not live yet" and route
 * to a person. No price is printed that nobody can pay.
 */
export function Pricing({ as = 'section', block = false }: { as?: 'section' | 'page'; block?: boolean }) {
  const { locale } = usePrefs();
  const copy = siteCopy(locale).pricing;

  return (
    <Section id="pricing" block={block ? 'pricing' : undefined}>
      <SectionHead eyebrow={copy.eyebrow} title={copy.title} lede={copy.lede} align="center" level={as === 'page' ? 'h1' : 'h2'} />

      <RevealGroup className={cn('grid lg:grid-cols-3', SPACE.content, SPACE.cards)}>
        {PLAN_ORDER.map((plan) => (
          <RevealItem key={plan} className="flex">
            <PlanCard plan={plan} titleLevel={as === 'page' ? 'h2' : 'h3'} />
          </RevealItem>
        ))}
      </RevealGroup>

      {as === 'section' ? (
        <RevealBlock className="mt-8 flex justify-center">
          <MoreLink href="/pricing">{copy.more}</MoreLink>
        </RevealBlock>
      ) : null}
    </Section>
  );
}

function PlanCard({ plan, titleLevel: Title }: { plan: PlanId; titleLevel: 'h2' | 'h3' }) {
  const { locale } = usePrefs();
  const links = useSiteLinks();
  const t = useT();
  const copy = siteCopy(locale);
  const live = plan === LIVE_PLAN;

  return (
    <article
      className={cn(
        'card relative isolate flex w-full flex-col',
        CARD_PAD,
        live && 'shadow-card ring-2 ring-brand-500/70',
      )}
    >
      {live ? <Glint /> : null}
      <div className="flex items-center justify-between gap-3">
        <Title className="text-sub font-semibold text-ink-900">{t(`bill.plan.${plan}`)}</Title>
        {live ? null : (
          <span className="inline-flex items-center gap-[5px] rounded-full border border-dashed border-ink-300 bg-ink-50 px-2.5 py-[3px] font-mono text-mono-sm uppercase text-ink-600 ltr:tracking-wide">
            <Icon name="clock" size={10} strokeWidth={2} />
            {copy.pricing.notLive}
          </span>
        )}
      </div>
      <p className={cn('mt-4 font-semibold tracking-tight', live ? 'text-kpi text-ink-900' : 'text-tile text-ink-600')}>
        {live ? t('bill.free') : copy.pricing.announced}
      </p>
      <p className="mt-2 text-body leading-relaxed text-ink-600">{t(`bill.plan.${plan}.sub`)}</p>

      <ul className="mb-6 mt-5 flex flex-col gap-2 border-t border-ink-900/[0.06] pt-4">
        {copy.pricing.rows[plan].map((row) => (
          <li key={row} className="flex items-start gap-2.5 text-body text-ink-700">
            <Icon name="check" size={14} strokeWidth={2.4} className={cn('mt-[3px] shrink-0', live ? 'text-success-ink' : 'text-ink-400')} />
            {row}
          </li>
        ))}
      </ul>

      <ButtonLink
        href={live ? links.signup : SITE_URLS.contact}
        variant={live ? 'solid' : 'outline'}
        className="mt-auto w-full"
      >
        {live ? copy.startFree : t('action.contactSales')}
      </ButtonLink>
    </article>
  );
}
