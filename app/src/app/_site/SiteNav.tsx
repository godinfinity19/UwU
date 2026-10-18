'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { getSiteContent } from './content';
import { cn } from '@/lib/cn';
import { usePrefs } from '@/lib/prefs';
import { ButtonLink } from '@/components/ui/Button';
import { Logomark } from '@/components/ui/Icon';

export function SiteNav() {
  const [scrolled, setScrolled] = useState(false);
  const { locale, setLocale } = usePrefs();
  const { NAV_LINKS } = getSiteContent(locale);
  const isAr = locale === 'ar';

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className="no-print sticky top-0 z-40 px-4 pt-3 lg:px-6">
      <div
        className={cn(
          'mx-auto flex h-[56px] max-w-shell items-center rounded-full border bg-paper/85 px-3 backdrop-blur-[12px] transition-[border-color,box-shadow] duration-240 ease-brand',
          scrolled ? 'border-ink-200 shadow-card' : 'border-ink-150 shadow-hair',
        )}
      >
        <Link
          href="/"
          aria-label={isAr ? 'UwUMat9 — الصفحة الرئيسية' : 'UwUMat9 — Home'}
          className="flex shrink-0 items-center gap-2.5 rounded-full ps-1 outline-offset-4"
        >
          <Logomark size={38} />
          <span className="hidden text-sub font-bold tracking-tight text-ink-900 sm:inline">
            UwUMat9
          </span>
        </Link>

        <nav
          aria-label={isAr ? 'أقسام الصفحة' : 'Site navigation'}
          className="hidden items-center gap-6 ps-[clamp(20px,4vw,64px)] md:flex"
        >
          {NAV_LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="text-body font-medium text-ink-600 transition-colors duration-150 ease-brand hover:text-ink-900"
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="ms-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setLocale(isAr ? 'en' : 'ar')}
            aria-label={isAr ? 'Switch to English' : 'التبديل إلى العربية'}
            className="inline-flex h-[36px] items-center gap-1.5 rounded-full border border-ink-200 bg-white px-3 text-xs font-semibold text-ink-800 transition-colors hover:border-ink-300 hover:bg-canvas"
          >
            <span>{isAr ? 'EN' : 'عربي'}</span>
          </button>
          <ButtonLink href="https://dashboard.uwumat9.com/login" variant="outline">
            {isAr ? 'تسجيل الدخول' : 'Sign In'}
          </ButtonLink>
          <ButtonLink href="https://dashboard.uwumat9.com/signup" variant="solid" icon="spark">
            {isAr ? 'ابدأ مجانًا' : 'Start Free'}
          </ButtonLink>
        </div>
      </div>
    </header>
  );
}
