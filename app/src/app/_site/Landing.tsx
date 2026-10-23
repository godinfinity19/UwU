'use client';

import { usePrefs, useT } from '@/lib/prefs';

import { SiteFooter } from './SiteFooter';
import { SiteHero } from './SiteHero';
import { SiteNav } from './SiteNav';
import { Capabilities } from './sections/Capabilities';
import { CallToAction } from './sections/CallToAction';
import { Engines } from './sections/Engines';
import { Faq } from './sections/Faq';
import { Pricing } from './sections/Pricing';
import { Servers } from './sections/Servers';
import { Steps } from './sections/Steps';
import { Templates } from './sections/Templates';

/**
 * The public site (ADR-063), built from the product's own atoms — `Card`,
 * `Button`, `EngineMark`, `SoonBadge`, the glass materials and the message
 * table — so "the site looks like the app" stays true after the next change to
 * either, and a template or plan cannot be called one thing here and another
 * in the dashboard.
 *
 * The order is an argument, not a menu:
 *   promise → where it runs → how you use it → what you get → what is ready →
 *   who runs it for you → what it costs → what you are still worried about → the ask
 *
 * A client component because the copy follows the locale switch without a
 * reload; `app/page.tsx` stays a server component so it can export metadata.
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
      <main id="main">
        <SiteHero />
        <Engines />
        <Steps />
        <Capabilities />
        <Templates />
        <Servers />
        <Pricing />
        <Faq />
        <CallToAction />
      </main>
      <SiteFooter />
    </div>
  );
}
