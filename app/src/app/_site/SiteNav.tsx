'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type RefObject } from 'react';

import { hangUnder, useAnchorRect } from '@/lib/anchor';
import { cn } from '@/lib/cn';
import { LOCALES, type Locale } from '@/lib/i18n';
import { EASE } from '@/lib/motion';
import { usePrefs, useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { usePopover } from '@/lib/usePopover';
import { useReduce } from '@/components/motion/reduce';
import { ButtonLink, IconButton } from '@/components/ui/Button';
import { Logomark } from '@/components/ui/Icon';
import { Portal } from '@/components/ui/Portal';

import { CONTAINER } from './Section';
import { siteCopy } from './content';
import { useSiteLinks } from './SiteLinks';

const LOCALE_LABEL: Record<Locale, string> = { en: 'EN', ar: 'عربي' };

/**
 * A floating glass capsule. It never condenses — the site has no page title to
 * slide in — but once content scrolls under it, it gains a shadow (the cue a
 * pane needs to read as *over* the page) and the thick fill (`.over-words`):
 * clear glass is for sky, and over words, a card or an ink pane its own words
 * would sit on smudges (ADR-083). At the top of a page it is clear.
 *
 * Six pages are named in it (ADR-084: the site is pages now, not anchors on
 * one), so below 1280px the links move into a thick-glass sheet under the bar:
 * six links, the language switch and two buttons do not fit one line at a
 * laptop's 1024px. The page you are on is marked (`aria-current`).
 */
export function SiteNav() {
  const { locale, setLocale } = usePrefs();
  const links = useSiteLinks();
  const t = useT();
  const copy = siteCopy(locale);
  const [scrolled, setScrolled] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const here = usePathname();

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
          ref={bar}
          className={cn(
            'glass flex h-[58px] items-center gap-2 rounded-full border px-2.5 transition-[box-shadow,background-color] duration-240 ease-brand',
            scrolled && 'over-words shadow-card',
          )}
        >
          <Link href="/" className="flex shrink-0 items-center gap-2.5 rounded-full py-1 pe-2 ps-1 outline-offset-4">
            <Logomark size={34} />
            <span className="flex flex-col">
              <span className="text-sub font-bold leading-tight tracking-tight text-ink-900">UwUMat9</span>
              <span className="hidden text-[10px] font-semibold uppercase leading-tight text-ink-600 sm:block ltr:tracking-caps">{t('app.tagline')}</span>
            </span>
          </Link>

          <nav aria-label={t('a11y.navigate')} className="hidden items-center gap-0.5 ps-3 xl:flex">
            {copy.nav.map((l) => {
              const current = here === l.href;
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  aria-current={current ? 'page' : undefined}
                  className={cn(
                    'rounded-full px-3 py-2 text-body font-medium transition-colors duration-150 ease-brand',
                    current ? 'bg-white/70 text-ink-900 shadow-hair' : 'text-ink-700 hover:bg-white/60 hover:text-ink-900',
                  )}
                >
                  {l.label}
                </Link>
              );
            })}
          </nav>

          <div className="ms-auto flex shrink-0 items-center gap-2">
            <LocaleSwitch locale={locale} onChange={setLocale} />
            <ButtonLink href={links.login} variant="ghost" className="hidden sm:inline-flex">
              {copy.signIn}
            </ButtonLink>
            <ButtonLink href={links.signup} variant="solid" className="hidden sm:inline-flex">
              {copy.startFree}
            </ButtonLink>
            <MobileMenu bar={bar} />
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
            locale === l ? 'bg-ink-900 text-white' : 'text-ink-600 hover:text-ink-900',
          )}
        >
          {LOCALE_LABEL[l]}
        </button>
      ))}
    </div>
  );
}

/**
 * The links under a button, below 1024px. Focus moves to the first link as the
 * sheet appears, Escape closes it and hands focus back to the button, and a
 * click outside or focus leaving closes it — the shared popover rules
 * (`lib/usePopover.ts`, `CL-75`); this sheet had kept its own Escape and
 * outside click, without the focus. It hangs under the bar as wide as the bar,
 * portalled out of it (`lib/anchor.ts`): inside the blurred bar it could not
 * blur the page, and the hero's words showed through it.
 */
function MobileMenu({ bar }: { bar: RefObject<HTMLDivElement | null> }) {
  const { locale } = usePrefs();
  const links = useSiteLinks();
  const t = useT();
  const copy = siteCopy(locale);
  const here = usePathname();
  const reduce = useReduce();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const sheetId = useSteadyId();
  const { panelRef, onPanelKey } = usePopover({ open, onClose: () => setOpen(false), trigger });
  const rect = useAnchorRect(bar, open);

  return (
    <div className="xl:hidden">
      <IconButton
        ref={trigger}
        name={open ? 'close' : 'rows'}
        label={t('a11y.menu')}
        aria-expanded={open}
        aria-controls={open ? sheetId : undefined}
        onClick={() => setOpen((o) => !o)}
      />
      <AnimatePresence>
        {open && rect ? (
          <Portal>
            <motion.nav
              ref={panelRef}
              id={sheetId}
              aria-label={t('a11y.menu')}
              onKeyDown={onPanelKey}
              style={hangUnder(rect)}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.2, ease: EASE }}
              className="sheet rounded-card p-2"
            >
              {copy.nav.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  aria-current={here === l.href ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                  className={cn(
                    'block rounded-in px-3 py-[10px] text-card font-medium transition-colors duration-150 ease-brand hover:bg-white/70',
                    here === l.href ? 'bg-white/70 text-ink-900' : 'text-ink-800',
                  )}
                >
                  {l.label}
                </Link>
              ))}
              <div className="mt-2 flex gap-2 border-t border-ink-900/[0.06] p-2 pt-3 sm:hidden">
                <ButtonLink href={links.login} variant="outline" className="flex-1">
                  {copy.signIn}
                </ButtonLink>
                <ButtonLink href={links.signup} variant="solid" className="flex-1">
                  {copy.startFree}
                </ButtonLink>
              </div>
            </motion.nav>
          </Portal>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
