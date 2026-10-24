'use client';

import { usePrefs, useT } from '@/lib/prefs';
import { RevealBlock } from '@/components/motion/Reveal';
import { ButtonLink } from '@/components/ui/Button';
import { Uwu } from '@/components/uwu/Uwu';

import { Section } from '../Section';
import { SITE_URLS, siteCopy } from '../content';

/**
 * The last ask, on the one ink pane of the page. The mascot greets here only on
 * the landing (`mascot`): it has a few places of its own (ADR-084 — the
 * landing's last block, the support and community page, sign-up and the 404),
 * and every other page ends on the ask alone.
 */
export function CallToAction({ mascot = false, block = false }: { mascot?: boolean; block?: boolean }) {
  const { locale } = usePrefs();
  const t = useT();
  const copy = siteCopy(locale);

  return (
    <Section pad="tight" block={block ? 'start' : undefined} fill={false}>
      <RevealBlock>
        <div className="on-ink relative isolate overflow-hidden rounded-canvas px-6 py-12 sm:px-12 lg:py-16">
          {/* the sky field, seen through the one dark pane — atmosphere, never a fill (ADR-062) */}
          <span
            aria-hidden
            className="pointer-events-none absolute -end-24 -top-32 -z-10 h-[360px] w-[360px] rounded-full bg-[rgb(var(--cloud-sky)/0.32)] blur-[90px]"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute -bottom-40 -start-20 -z-10 h-[320px] w-[320px] rounded-full bg-[rgb(var(--cloud-lilac)/0.26)] blur-[90px]"
          />
          <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_auto]">
            <div className="max-w-[54ch]">
              <h2 className="text-balance text-site-title font-semibold text-white">{copy.cta.title}</h2>
              <p className="mt-4 text-site-lede text-white/75">{copy.cta.lede}</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <ButtonLink href={SITE_URLS.signup} variant="onInkSolid" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
                  {copy.startFree}
                </ButtonLink>
                <ButtonLink href={SITE_URLS.contact} variant="onInk">
                  {t('action.contactSales')}
                </ButtonLink>
              </div>
            </div>
            {mascot ? (
              <div className="hidden justify-self-center lg:block">
                <Uwu state="welcome" size={168} label={t('mascot.welcome')} />
              </div>
            ) : null}
          </div>
        </div>
      </RevealBlock>
    </Section>
  );
}
