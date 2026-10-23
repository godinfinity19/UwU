'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { cn } from '@/lib/cn';
import { LOCALE_META, LOCALES } from '@/lib/i18n';
import { T } from '@/lib/motion';
import { titleKeyFor } from '@/lib/nav';
import type { OrgSummary } from '@/lib/org/types';
import { usePrefs, useT } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { ActivityIsland } from '@/components/shell/ActivityIsland';
import { OrgSwitcher } from '@/components/shell/OrgSwitcher';
import { Icon } from '@/components/ui/Icon';

/**
 * The chrome. A frosted bar that condenses past eighteen pixels of scroll and
 * slides the page title in as the real `<h1>` leaves the viewport, so the
 * heading is never on screen twice and the reader never loses their place.
 */
export function Topbar({
  onOpenPalette,
  activeOrg,
  orgs,
}: {
  onOpenPalette: () => void;
  activeOrg: OrgSummary;
  orgs: OrgSummary[];
}) {
  const pathname = usePathname();
  const reduce = useReduce();
  const [condensed, setCondensed] = useState(false);
  const t = useT();

  useEffect(() => {
    const onScroll = () => setCondensed(window.scrollY > 18);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenPalette();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onOpenPalette]);

  return (
    <header
      className={cn(
        'surface-chrome no-print sticky top-0 z-40 flex items-center gap-3 px-4 transition-[height,box-shadow] duration-240 ease-brand sm:px-6 lg:px-8',
        condensed ? 'h-[54px] shadow-hair' : 'h-[64px]',
      )}
    >
      <AnimatePresence mode="wait">
        {condensed ? (
          <motion.h2
            key={pathname}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={T.swap}
            className="min-w-0 truncate text-card font-semibold"
          >
            {t(titleKeyFor(pathname))}
          </motion.h2>
        ) : null}
      </AnimatePresence>

      <SearchField onOpen={onOpenPalette} label={t('action.search')} />

      <div className="ms-auto flex shrink-0 items-center gap-2">
        <ActivityIsland />
        <LocaleSwitch />
        <OrgSwitcher active={activeOrg} orgs={orgs} />
      </div>
    </header>
  );
}

/** The palette's trigger, shaped like the field it opens. */
function SearchField({ onOpen, label }: { onOpen: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'glass-tile hidden h-[36px] w-[240px] shrink-0 items-center gap-2 rounded-full px-3.5 text-xs text-ink-500 sm:flex lg:w-[320px]',
        'transition-[background-color,color,box-shadow] duration-240 ease-brand hover:bg-white/85 hover:text-ink-900',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40',
      )}
    >
      <Icon name="search" size={14} />
      <span className="min-w-0 flex-1 truncate text-start">{label}</span>
      <kbd className="ltr-num hidden rounded-sm border border-ink-900/10 bg-white/70 px-[5px] py-px font-mono text-mono-xs text-ink-500 lg:inline">
        ⌘K
      </kbd>
    </button>
  );
}

function LocaleSwitch() {
  const { locale, setLocale } = usePrefs();
  const t = useT();
  return (
    <div role="group" aria-label={t('a11y.language')} className="glass-tile flex items-center rounded-full p-[2px]">
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={locale === l}
          onClick={() => setLocale(l)}
          title={LOCALE_META[l].label}
          className={cn(
            'rounded-full px-[9px] py-[4px] font-mono text-mono-lg uppercase transition-colors duration-150 ease-brand',
            locale === l ? 'bg-ink-900 font-semibold text-white' : 'text-ink-500 hover:text-ink-900',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
