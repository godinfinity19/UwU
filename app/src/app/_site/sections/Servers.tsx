'use client';

import { cn } from '@/lib/cn';
import { usePrefs, useT } from '@/lib/prefs';
import { Glint } from '@/components/motion/Glint';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { ButtonLink } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { SoonBadge } from '@/components/ui/SoonBadge';

import { IconTile } from '../IconTile';
import { MoreLink } from '../MoreLink';
import { CARD_PAD, SPACE, Section, SectionHead } from '../Section';
import { SERVER_MODES, SITE_URLS, siteCopy, type ServerMode } from '../content';

const MODE_ICON: Record<ServerMode, IconName> = { managed: 'server', selfManaged: 'key' };

/**
 * The two ways to have a server (ADR-080): one we run for the customer, with
 * n8n kept closed, or n8n the customer installs and lets us into, and how
 * either one starts. The section carries the registry's Soon mark and sends
 * the visitor to a person, never to a checkout.
 */
export function Servers({ onward = true, block = false }: { onward?: boolean; block?: boolean }) {
  const { locale } = usePrefs();
  const t = useT();
  const copy = siteCopy(locale).servers;

  return (
    <Section id="servers" block={block ? 'servers' : undefined}>
      <div className={cn(SPACE.split, 'lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]')}>
        <div className={SPACE.column}>
          <SectionHead eyebrow={copy.eyebrow} title={copy.title} lede={copy.lede} badge={<SoonBadge id="managedServers" />} />
          <RevealBlock>
            <p className="eyebrow">{copy.steps.title}</p>
            <ol className="mt-3 flex flex-col gap-2.5">
              {copy.steps.items.map((step, i) => (
                <li key={step} className="flex items-center gap-3 text-card text-ink-800">
                  <span className="ltr-num grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink-900 font-mono text-mono-lg font-semibold text-white">{i + 1}</span>
                  {step}
                </li>
              ))}
            </ol>
          </RevealBlock>
          <RevealBlock className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <ButtonLink href={SITE_URLS.contact} variant="solid" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
              {t('action.contactSales')}
            </ButtonLink>
            {onward ? <MoreLink href="/managed-servers">{copy.more}</MoreLink> : null}
          </RevealBlock>
        </div>

        <RevealGroup className={cn('grid', SPACE.cards)}>
          {SERVER_MODES.map((mode) => (
            <RevealItem key={mode} className="flex">
              <ModeCard mode={mode} />
            </RevealItem>
          ))}
        </RevealGroup>
      </div>
    </Section>
  );
}

export function ModeCard({ mode }: { mode: ServerMode }) {
  const { locale } = usePrefs();
  const copy = siteCopy(locale).servers.modes[mode];
  const ink = mode === 'managed';
  return (
    <article className={cn('group relative isolate flex w-full flex-col gap-4 rounded-card sm:flex-row sm:gap-6', CARD_PAD, ink ? 'on-ink' : 'card')}>
      <Glint tone={ink ? 'ink' : 'glass'} />
      <IconTile name={MODE_ICON[mode]} tone={ink ? 'onInk' : 'ink'} />
      <div className="min-w-0 flex-1">
        <p className={cn('font-mono text-mono-sm uppercase ltr:tracking-wide', ink ? 'text-white/70' : 'text-ink-600')}>{copy.name}</p>
        <h3 className={cn('mt-1 text-tile font-semibold', ink ? 'text-white' : 'text-ink-900')}>{copy.title}</h3>
        <p className={cn('mt-2 text-body leading-relaxed', ink ? 'text-white/80' : 'text-ink-600')}>{copy.body}</p>
        <ul className={cn('mt-4 flex flex-col gap-2 border-t pt-4', ink ? 'border-white/10' : 'border-ink-900/[0.06]')}>
          {copy.points.map((point) => (
            <li key={point} className={cn('flex items-center gap-2.5 text-body font-semibold', ink ? 'text-white' : 'text-ink-800')}>
              <span className={cn('grid h-5 w-5 shrink-0 place-items-center rounded-full', ink ? 'bg-white/10' : 'glass-tile')}>
                <Icon name="check" size={11} strokeWidth={2.5} className={ink ? 'text-brand-lift' : 'text-success-ink'} />
              </span>
              {point}
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}
