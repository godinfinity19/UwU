'use client';

import { usePrefs, useT } from '@/lib/prefs';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { ButtonLink } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { SoonBadge } from '@/components/ui/SoonBadge';

import { Section, SectionHead } from '../Section';
import { SITE_URLS, siteCopy } from '../content';

/** The points are the dashboard's own (`srv.point.*`), so the offer reads the same in both places. */
const POINTS = [
  { key: 'srv.point.owned', icon: 'user' },
  { key: 'srv.point.installed', icon: 'engine' },
  { key: 'srv.point.addons', icon: 'layers' },
] as const satisfies readonly { key: string; icon: IconName }[];

/**
 * The reseller offer (ADR-056). Provisioning is not automated, so the section
 * carries the Soon mark from the registry and sends the visitor to a person,
 * never to a checkout.
 */
export function Servers() {
  const { locale } = usePrefs();
  const t = useT();
  const copy = siteCopy(locale).servers;

  return (
    <Section id="servers" className="scroll-mt-24">
      <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
        <div>
          <SectionHead eyebrow={copy.eyebrow} title={copy.title} lede={`${t('srv.lede')} ${t('srv.soon.body')}`} />

          <RevealGroup className="mt-8 flex flex-col gap-4">
            {POINTS.map((p) => (
              <RevealItem key={p.key} className="flex items-start gap-4">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/75 text-brand-600 shadow-hair">
                  <Icon name={p.icon} size={18} />
                </span>
                <div>
                  <h3 className="text-card font-semibold text-ink-900">{t(p.key)}</h3>
                  <p className="mt-1 text-body leading-relaxed text-ink-600">{t(`${p.key}.sub`)}</p>
                </div>
              </RevealItem>
            ))}
          </RevealGroup>

          <RevealBlock className="mt-8">
            <ButtonLink href={SITE_URLS.contact} variant="solid" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
              {t('action.contactSales')}
            </ButtonLink>
          </RevealBlock>
        </div>

        <RevealBlock delay={0.08}>
          <ServerIllustration chips={copy.card} />
        </RevealBlock>
      </div>
    </Section>
  );
}

/** A server drawn in glass: three rack units and what comes with it. Decorative — the words beside it carry the meaning. */
function ServerIllustration({ chips }: { chips: readonly string[] }) {
  const t = useT();
  return (
    <div className="card relative p-5 shadow-card" aria-hidden>
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-ink-900 text-white">
            <Icon name="server" size={17} />
          </span>
          <span className="text-card font-semibold text-ink-900">{t('srv.title')}</span>
        </span>
        <SoonBadge id="managedServers" />
      </div>

      <div className="mt-5 flex flex-col gap-2">
        {[0, 1, 2].map((unit) => (
          <div key={unit} className="glass-tile flex h-[46px] items-center gap-3 rounded-in px-4">
            <span className="flex gap-1.5">
              <span className={unit === 0 ? 'h-2 w-2 rounded-full bg-success-ink' : 'h-2 w-2 rounded-full bg-ink-300'} />
              <span className="h-2 w-2 rounded-full bg-ink-200" />
            </span>
            <span className="h-[5px] flex-1 rounded-full bg-gradient-to-r from-ink-200 via-ink-150 to-transparent" />
            <span className="flex gap-[3px]">
              {[0, 1, 2, 3, 4].map((v) => (
                <span key={v} className="h-[14px] w-[3px] rounded-full bg-ink-200" />
              ))}
            </span>
          </div>
        ))}
      </div>

      <ul className="mt-5 grid grid-cols-2 gap-2">
        {chips.map((chip) => (
          <li key={chip} className="flex items-center gap-2 rounded-in bg-white/55 px-3 py-2 text-xs font-medium text-ink-700">
            <Icon name="check" size={12} strokeWidth={2.4} className="shrink-0 text-success-ink" />
            {chip}
          </li>
        ))}
      </ul>
    </div>
  );
}
