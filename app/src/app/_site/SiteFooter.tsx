'use client';

import Link from 'next/link';

import { ENGINE_ORDER, tally } from '@/lib/engines/registry';
import { usePrefs, useT } from '@/lib/prefs';
import { Logomark } from '@/components/ui/Icon';

import { CONTAINER } from './Section';
import { SITE_URLS, siteCopy } from './content';

/** derived, never typed: the footer's count moves the day an adapter ships */
const ENGINES = tally(ENGINE_ORDER);

/**
 * Every page of the site, by group — the product, the company, support and the
 * legal centre — under the logo and the brand line. On the landing it is the
 * last stop of block-by-block scrolling (`data-snap-end`).
 */
export function SiteFooter() {
  const { locale } = usePrefs();
  const t = useT();
  const copy = siteCopy(locale);

  return (
    <footer data-snap-end className="mt-10 pb-8">
      <div className={CONTAINER}>
        <div className="card px-6 py-10 sm:px-10">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <Link href="/" className="inline-flex items-center gap-3">
                <Logomark size={36} />
                <span className="flex flex-col">
                  <span className="text-sub font-bold tracking-tight text-ink-900">UwUMat9</span>
                  <span className="text-xs text-ink-600">{t('app.tagline')}</span>
                </span>
              </Link>
              <p className="mt-4 max-w-[38ch] text-body leading-relaxed text-ink-600">{copy.footer.blurb}</p>
              <a
                href={`mailto:${SITE_URLS.email}`}
                className="mt-4 inline-flex items-center rounded-full text-body font-semibold text-brand-700 hover:text-brand-800"
              >
                <bdi>{SITE_URLS.email}</bdi>
              </a>
            </div>

            {copy.footer.cols.map((col) => (
              <nav key={col.title} aria-label={col.title} className="lg:col-span-2">
                <p className="eyebrow mb-3">{col.title}</p>
                <ul className="flex flex-col gap-1">
                  {col.links.map((l) => (
                    <li key={l.href}>
                      <Link
                        href={l.href}
                        className="block py-1 text-body text-ink-600 transition-colors duration-150 ease-brand hover:text-ink-900"
                      >
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-ink-900/[0.06] pt-5 text-xs text-ink-600">
            <span>{copy.footer.rights}</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-success-ink" aria-hidden />
              {t('ov.engines.title')} · {t('cap.builtOf', { built: ENGINES.built, total: ENGINES.built + ENGINES.soon })}
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
