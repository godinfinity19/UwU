'use client';

import Image from 'next/image';

import { usePrefs, useT } from '@/lib/prefs';
import { Glint } from '@/components/motion/Glint';
import { RevealBlock } from '@/components/motion/Reveal';
import { ButtonLink } from '@/components/ui/Button';

import { Section } from '../Section';
import { SITE_URLS, siteCopy } from '../content';
import { useSiteLinks } from '../SiteLinks';

/**
 * The last ask, on the one ink pane of the page, signed with the flat logo
 * (ADR-090: the owner's call, 2026-10-25; the 3D one is the hero's). Every
 * page ends on it, so every page ends on the brand. The logo is decorative: the
 * words beside it are the ask.
 */
export function CallToAction({ block = false }: { block?: boolean }) {
  const { locale } = usePrefs();
  const links = useSiteLinks();
  const t = useT();
  const copy = siteCopy(locale);

  return (
    <Section block={block ? 'start' : undefined}>
      <RevealBlock>
        <div className="on-ink relative isolate overflow-hidden rounded-canvas px-6 py-12 sm:px-12 lg:py-16">
          <Glint tone="ink" />
          {/* the sky field, seen through the one dark pane: atmosphere, never a fill (ADR-062) */}
          <span
            aria-hidden
            className="pointer-events-none absolute -end-24 -top-32 -z-10 h-[360px] w-[360px] rounded-full bg-[rgb(var(--cloud-sky)/0.32)] blur-[90px]"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute -bottom-40 -start-20 -z-10 h-[320px] w-[320px] rounded-full bg-[rgb(var(--cloud-lilac)/0.26)] blur-[90px]"
          />
          <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-16">
            <div className="max-w-[54ch]">
              <h2 className="text-balance text-site-title font-semibold text-white">{copy.cta.title}</h2>
              <p className="mt-4 text-site-lede text-white/75">{copy.cta.lede}</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <ButtonLink href={links.signup} variant="onInkSolid" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
                  {copy.startFree}
                </ButtonLink>
                <ButtonLink href={SITE_URLS.contact} variant="onInk">
                  {t('action.contactSales')}
                </ButtonLink>
              </div>
            </div>
            <div aria-hidden className="cta-seal relative hidden justify-self-center lg:me-8 lg:block">
              <Image
                src="/brand/logo-320.webp"
                alt=""
                width={176}
                height={176}
                unoptimized
                draggable={false}
                className="relative select-none"
              />
            </div>
          </div>
        </div>
      </RevealBlock>
    </Section>
  );
}
