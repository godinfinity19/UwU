'use client';

import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { usePrefs, useT } from '@/lib/prefs';

import { CONTAINER } from './Section';
import { SiteFooter } from './SiteFooter';
import { SiteNav } from './SiteNav';

/**
 * Every page on the apex that is not the landing: the same glass nav and
 * footer, and one of two bodies.
 *
 *   · `prose` — a reading column on a glass pane, for the legal pages and the
 *     short company pages (`.legal-prose` styles the HTML they carry);
 *   · `sections` — the landing's own sections composed into a page (pricing,
 *     features, FAQ), so a section has one implementation wherever it appears.
 */
export function SitePageShell({ children, body = 'prose' }: { children: ReactNode; body?: 'prose' | 'sections' }) {
  const { dir, locale } = usePrefs();
  const t = useT();

  return (
    <div dir={dir} lang={locale} data-site-scale className="site-root text-ink-900">
      <a
        href="#main"
        className="sheet fixed start-4 top-3 z-50 -translate-y-24 rounded-full px-4 py-2 text-body font-semibold text-ink-900 focus:translate-y-0"
      >
        {t('a11y.skip')}
      </a>
      <SiteNav />
      <main id="main" className={cn(body === 'prose' && cn(CONTAINER, 'py-10 lg:py-16'))}>
        {body === 'prose' ? <div className="card mx-auto max-w-[820px] px-6 py-10 sm:px-12 sm:py-14">{children}</div> : children}
      </main>
      <SiteFooter />
    </div>
  );
}

/**
 * Two complete versions of one page, chosen by the locale (ADR-057). The HTML
 * is authored in this repository, never user input, so it is set directly.
 */
export function BilingualProse({ en, ar }: { en: string; ar: string }) {
  const { locale } = usePrefs();
  return <div className="legal-prose mx-auto" dangerouslySetInnerHTML={{ __html: locale === 'ar' ? ar : en }} />;
}
