'use client';

import { usePrefs, useT } from '@/lib/prefs';

import { SectionRail } from './SectionRail';
import { SiteFooter } from './SiteFooter';
import { SiteHero } from './SiteHero';
import { SiteNav } from './SiteNav';
import { LANDING_CAPABILITY_IDS } from './content';
import { CallToAction } from './sections/CallToAction';
import { Capabilities } from './sections/Capabilities';
import { Engines } from './sections/Engines';
import { Faq } from './sections/Faq';
import { Partners } from './sections/Partners';
import { HowItWorks } from './sections/HowItWorks';
import { Pricing } from './sections/Pricing';
import { Servers } from './sections/Servers';
import { Templates } from './sections/Templates';

/**
 * The public site's front page (ADR-063, ADR-084), built from the product's own
 * atoms — `Card`, `Button`, `EngineMark`, `SoonBadge`, the glass materials and
 * the message table — so "the site looks like the app" stays true after the
 * next change to either.
 *
 * Ten blocks, scrolled freely: the owner removed block-by-block snapping
 * (2026-10-25, ADR-088), so each block is as tall as what it holds and moves
 * with the scroll (`data-blocks`, the section transitions in globals.css). The
 * order is an argument, not a menu:
 *   the promise → where it runs → how it works, shown → what you get → what is
 *   ready → who runs it for you → what it costs → what you still ask → who backs us
 *   (ADR-123) → the ask.
 * Each block ends in a way to its own page, so the landing is a summary of the
 * site rather than all of it.
 *
 * A client component because the copy follows the locale switch without a
 * reload; `app/(site)/page.tsx` stays a server component so it can export
 * metadata.
 */
export function Landing() {
  const { dir, locale } = usePrefs();
  const t = useT();

  return (
    <div dir={dir} lang={locale} className="min-h-dvh text-ink-900">
      <a
        href="#main"
        className="sheet fixed start-4 top-3 z-50 -translate-y-24 rounded-full px-4 py-2 text-body font-semibold text-ink-900 focus:translate-y-0"
      >
        {t('a11y.skip')}
      </a>
      <SiteNav />
      <SectionRail />
      <main id="main" data-blocks>
        <SiteHero />
        <Engines block />
        <HowItWorks />
        <Capabilities block ids={LANDING_CAPABILITY_IDS} />
        <Templates block limit={5} />
        <Servers block />
        <Pricing block />
        <Faq block />
        <Partners block />
        <CallToAction block />
      </main>
      <SiteFooter />
    </div>
  );
}
