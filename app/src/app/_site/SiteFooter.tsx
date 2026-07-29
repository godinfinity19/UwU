'use client';

import Link from 'next/link';

import { FOOT_COLS } from './content';
import { Logomark } from '@/components/ui/Icon';

/**
 * The footer.
 *
 * Only links that resolve. A footer padded out with Careers, Press and Changelog
 * that all point at `#` is the fastest way to tell a visitor the company is
 * smaller than it is pretending to be — and the fastest way to lose the trust the
 * rest of the page just earned.
 */
export function SiteFooter() {
  return (
    <footer className="border-t border-ink-150 bg-canvas">
      <div className="mx-auto max-w-shell px-4 pb-10 pt-14 lg:px-6">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <Link href="/" className="flex items-center gap-3">
              <Logomark size={30} />
              <span className="text-sub font-semibold tracking-tight">UwUMat9</span>
            </Link>
            <p className="mt-4 max-w-[34ch] text-body leading-relaxed text-ink-500">
              فيديو واحد يدخل، وكل المنصات تخرج. القص والكابشن والجدولة والنشر — من مكان واحد.
            </p>
          </div>

          {FOOT_COLS.map((col) => (
            <div key={col.title} className="lg:col-span-2">
              <p className="eyebrow mb-3">{col.title}</p>
              <ul className="flex flex-col gap-1">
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

        <div className="mt-14 flex flex-wrap items-center gap-4 border-t border-ink-150 pt-5">
          <span className="eyebrow">© ٢٠٢٦ UwUMat9</span>
          <span className="eyebrow ms-auto">الشروط · الخصوصية</span>
        </div>
      </div>
    </footer>
  );
}
