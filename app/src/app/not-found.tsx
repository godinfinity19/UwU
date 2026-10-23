'use client';

import Link from 'next/link';
import { usePrefs } from '@/lib/prefs';
import { Icon, Logomark } from '@/components/ui/Icon';
import { Uwu } from '@/components/uwu/Uwu';

export default function NotFound() {
  const { dir, t } = usePrefs();

  return (
    <main
      dir={dir}
      className="relative flex min-h-dvh flex-col items-center justify-center px-5 py-12 text-center"
    >
      <span aria-hidden className="site-dots pointer-events-none absolute inset-0 opacity-60" />

      <div className="relative z-10 mx-auto flex max-w-lg flex-col items-center rounded-card border border-ink-200 bg-white p-8 shadow-lift sm:p-10">
        <div className="mb-3 inline-flex items-center gap-2.5">
          <Logomark size={28} />
          <span className="text-sub font-bold tracking-tight text-ink-900">UwUMat9</span>
        </div>

        {/* 240px uses the 512px loop file per UWU_WEB_INTEGRATION_PROMPT.md §6 */}
        <div className="my-2 p-3">
          <Uwu
            state="error404"
            size={240}
            label={t('nf.label')}
          />
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-pill border border-warning-line bg-warning-wash px-3 py-1 text-xs font-semibold text-warning-ink">
          <span className="h-2 w-2 rounded-full bg-warning-lift" />
          <span className="font-mono">{t('nf.code')}</span>
        </span>

        <h1 className="mt-4 text-hero font-bold tracking-tight text-ink-900">{t('nf.title')}</h1>
        <p className="mt-2 max-w-[38ch] text-body leading-relaxed text-ink-600">{t('nf.lede')}</p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/"
            className="inline-flex h-[42px] items-center gap-2 rounded-in bg-ink-900 px-5 text-card font-semibold text-white shadow-hair transition-colors hover:bg-ink-850"
          >
            <span>{t('nf.home')}</span>
            <Icon name="arrow-left" size={15} className="ltr:rotate-180" />
          </Link>
          <a
            href="https://dashboard.uwumat9.com/overview"
            className="inline-flex h-[42px] items-center gap-2 rounded-in border border-ink-200 bg-white px-5 text-card font-semibold text-ink-900 shadow-hair transition-colors hover:bg-ink-50"
          >
            <span>{t('nf.dashboard')}</span>
            <Icon name="dashboard" size={15} />
          </a>
        </div>
      </div>
    </main>
  );
}
