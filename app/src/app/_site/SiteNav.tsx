'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/cn';
import { LOCALES, type Locale } from '@/lib/i18n';
import { EASE } from '@/lib/motion';
import { usePrefs, useT } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { ButtonLink, IconButton } from '@/components/ui/Button';
import { Logomark } from '@/components/ui/Icon';

import { CONTAINER } from './Section';
import { SITE_URLS, siteCopy } from './content';

const LOCALE_LABEL: Record<Locale, string> = { en: 'EN', ar: 'عربي' };

/**
 * A floating glass capsule. It never condenses — the site has no page title to
 * slide in — but it does gain a shadow once content scrolls under it, which is
 * the one cue a pane needs to read as *over* the page rather than part of it.
 * On phones the links move into a thick-glass sheet under the bar.
 */
export function SiteNav() {
  const { locale, setLocale } = usePrefs();
  const t = useT();
  const copy = siteCopy(locale);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className="no-print sticky top-0 z-40 pt-3">
      <div className={CONTAINER}>
        <div
          className={cn(
            'glass flex h-[58px] items-center gap-2 rounded-full border px-2.5 transition-[box-shadow] duration-240 ease-brand',
            scrolled && 'shadow-card',
          )}
        >
          <Link
            href="/"
            aria-label="UwUMat9"
            className="flex shrink-0 items-center gap-2.5 rounded-full py-1 pe-2 ps-1 outline-offset-4"
          >
            <Logomark size={34} />
            <span className="text-sub font-bold tracking-tight text-ink-900">UwUMat9</span>
          </Link>

          <nav aria-label={t('a11y.navigate')} className="hidden items-center gap-1 ps-4 md:flex">
            {copy.nav.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="rounded-full px-3 py-2 text-body font-medium text-ink-600 transition-colors duration-150 ease-brand hover:bg-white/60 hover:text-ink-900"
              >
                {l.label}
              </Link>
            ))}
          </nav>

          <div className="ms-auto flex shrink-0 items-center gap-2">
            <LocaleSwitch locale={locale} onChange={setLocale} />
            <ButtonLink href={SITE_URLS.login} variant="ghost" className="hidden sm:inline-flex">
              {copy.signIn}
            </ButtonLink>
            <ButtonLink href={SITE_URLS.signup} variant="solid" className="hidden sm:inline-flex">
              {copy.startFree}
            </ButtonLink>
            <MobileMenu />
          </div>
        </div>
      </div>
    </header>
  );
}

function LocaleSwitch({ locale, onChange }: { locale: Locale; onChange: (l: Locale) => void }) {
  const t = useT();
  return (
    <div role="group" aria-label={t('a11y.language')} className="glass-tile flex items-center rounded-full p-[2px]">
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={locale === l}
          lang={l}
          onClick={() => onChange(l)}
          className={cn(
            'h-[30px] min-w-[36px] rounded-full px-2.5 text-xs font-semibold transition-colors duration-150 ease-brand',
            locale === l ? 'bg-ink-900 text-white' : 'text-ink-500 hover:text-ink-900',
          )}
        >
          {LOCALE_LABEL[l]}
        </button>
      ))}
    </div>
  );
}

function MobileMenu() {
  const { locale } = usePrefs();
  const t = useT();
  const copy = siteCopy(locale);
  const reduce = useReduce();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  return (
    <div ref={root} className="md:hidden">
      <IconButton name={open ? 'close' : 'rows'} label={t('a11y.menu')} aria-expanded={open} onClick={() => setOpen((o) => !o)} />
      <AnimatePresence>
        {open ? (
          <motion.nav
            aria-label={t('a11y.menu')}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.2, ease: EASE }}
            className="sheet absolute inset-x-5 top-[74px] z-50 rounded-shell p-2 sm:inset-x-8"
          >
            {copy.nav.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className="block rounded-in px-3 py-[10px] text-card font-medium text-ink-800 transition-colors duration-150 ease-brand hover:bg-white/70"
              >
                {l.label}
              </Link>
            ))}
            <div className="mt-2 flex gap-2 border-t border-ink-900/[0.06] p-2 pt-3 sm:hidden">
              <ButtonLink href={SITE_URLS.login} variant="outline" className="flex-1">
                {copy.signIn}
              </ButtonLink>
              <ButtonLink href={SITE_URLS.signup} variant="solid" className="flex-1">
                {copy.startFree}
              </ButtonLink>
            </div>
          </motion.nav>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
