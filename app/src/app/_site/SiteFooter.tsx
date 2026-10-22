'use client';

import Link from 'next/link';

import { getSiteContent } from './content';
import { usePrefs } from '@/lib/prefs';
import { Logomark } from '@/components/ui/Icon';
import { BuildChip } from '@/components/ui/SoonBadge';

export function SiteFooter() {
  const { locale } = usePrefs();
  const { BROKER_NAME, FOOTER, FOOT_COLS } = getSiteContent(locale);
  const isAr = locale === 'ar';

  return (
    <footer className="border-t border-ink-150 bg-canvas">
      <div className="mx-auto max-w-shell px-4 pb-10 pt-14 lg:px-6">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Link href="/" className="flex items-center gap-3">
              <Logomark size={34} />
              <div className="flex flex-col">
                <span className="text-sub font-bold tracking-tight text-ink-900">UwUMat9</span>
                <span className="text-xs text-ink-500">{FOOTER.tagline}</span>
              </div>
            </Link>
            <p className="mt-4 max-w-[36ch] text-body leading-relaxed text-ink-600">{FOOTER.blurb}</p>
            {/* One plain fact, then registry items that carry their own state. The
                row used to say "AWS Cloud Ready" — there is no AWS adapter. */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="inline-flex shrink-0 items-center rounded-sm border border-ink-200 bg-white px-2 py-0.5 text-xs font-semibold text-ink-700">
                AES-256-GCM
              </span>
              {FOOTER.chipIds.map((id) => (
                <BuildChip key={id} id={id} name={BROKER_NAME(id)} />
              ))}
            </div>
          </div>

          {FOOT_COLS.map((col) => (
            <div key={col.title} className="lg:col-span-2">
              <p className="eyebrow mb-3">{col.title}</p>
              <ul className="flex flex-col gap-1.5">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link
                      href={l.href}
                      className="block py-1 text-body text-ink-600 transition-colors duration-150 ease-brand hover:text-ink-900"
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-ink-150 pt-5">
          <span className="eyebrow">
            {isAr ? '© ٢٠٢٦ UwUMat9 — جميع الحقوق محفوظة' : '© 2026 UwUMat9 — All rights reserved'}
          </span>
          <div className="flex items-center gap-4 text-xs text-ink-500">
            <Link href="/terms" className="hover:text-ink-900">
              {isAr ? 'الشروط والأحكام' : 'Terms of Service'}
            </Link>
            <span>·</span>
            <Link href="/privacy" className="hover:text-ink-900">
              {isAr ? 'سياسة الخصوصية' : 'Privacy Policy'}
            </Link>
            <span>·</span>
            <Link href="/data-deletion" className="hover:text-ink-900">
              {isAr ? 'حذف البيانات' : 'Data Deletion'}
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
