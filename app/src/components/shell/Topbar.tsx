'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';

import Link from 'next/link';

import { cn } from '@/lib/cn';
import { LOCALE_META, LOCALES } from '@/lib/i18n';
import { EASE, T } from '@/lib/motion';
import { ACCOUNT, HELP, NAV, PLATFORM, isActive, titleKeyFor } from '@/lib/nav';
import type { OrgSummary } from '@/lib/org/types';
import { usePrefs, useT } from '@/lib/prefs';
import { usePopover } from '@/lib/usePopover';
import { useReduce } from '@/components/motion/reduce';
import { ActivityIsland } from '@/components/shell/ActivityIsland';
import { condensedAfter } from '@/components/shell/condense';
import { OrgSwitcher } from '@/components/shell/OrgSwitcher';
import { IconButton } from '@/components/ui/Button';
import { Icon, Logomark } from '@/components/ui/Icon';
import { Portal } from '@/components/ui/Portal';
import { hangBelow, pageDirection, useAnchorRect } from '@/lib/anchor';

/** The phone menu's width. */
const SHEET_WIDTH = 240;

/**
 * The chrome. A frosted bar that condenses past eighteen pixels of scroll and
 * slides the page title in as the real `<h1>` leaves the viewport, so the
 * heading is never on screen twice and the reader never loses their place.
 * Condensed, the page is scrolling under it, so it takes the thick fill
 * (`.over-words`, ADR-083): its words would sit on blurred words otherwise.
 */
export function Topbar({
  onOpenPalette,
  activeOrg,
  orgs,
  platformAdmin = false,
}: {
  onOpenPalette: () => void;
  activeOrg: OrgSummary;
  orgs: OrgSummary[];
  /** the server's answer to "is this person a platform administrator" — adds the platform page to the menu (ADR-087) */
  platformAdmin?: boolean;
}) {
  const pathname = usePathname();
  const reduce = useReduce();
  const [condensed, setCondensed] = useState(false);
  const t = useT();

  useEffect(() => {
    const onScroll = () => setCondensed((was) => condensedAfter(was, window.scrollY));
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
        'surface-chrome no-print sticky top-0 z-40 flex items-center gap-3 px-4 transition-[height,box-shadow,background-color] duration-240 ease-brand sm:px-6 lg:px-8',
        condensed ? 'over-words h-[54px] shadow-hair' : 'h-[64px]',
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

      {/* on phones the rail is gone: the mark stands in for it */}
      <Link href="/overview" aria-label={t('app.name')} className="shrink-0 lg:hidden">
        <Logomark size={30} />
      </Link>

      <SearchField onOpen={onOpenPalette} label={t('action.search')} />

      <div className="ms-auto flex shrink-0 items-center gap-2">
        <IconButton name="search" label={t('action.search')} onClick={onOpenPalette} className="sm:hidden" />
        <ActivityIsland />
        <LocaleSwitch />
        <OrgSwitcher active={activeOrg} orgs={orgs} />
        <MobileMenu platformAdmin={platformAdmin} />
      </div>
    </header>
  );
}

/**
 * The organisation group, help and the account, for screens without the rail.
 * The workspace group lives in the floating dock; everything else is here.
 * Focus moves to the first link as the sheet appears, Escape closes it and
 * hands focus back to the button, a click outside or focus leaving closes it —
 * the shared popover rules (`lib/usePopover.ts`, `CL-75`), which this sheet
 * had been left out of. Portalled and hung under the button (`lib/anchor.ts`):
 * inside the blurred bar it could not blur the page behind it.
 */
function MobileMenu({ platformAdmin }: { platformAdmin: boolean }) {
  const t = useT();
  const pathname = usePathname();
  const reduce = useReduce();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const sheetId = useId();
  const { panelRef, onPanelKey } = usePopover({ open, onClose: () => setOpen(false), trigger });
  const rect = useAnchorRect(trigger, open);
  const items = [...(NAV[1]?.items ?? []), HELP, ACCOUNT, ...(platformAdmin ? [PLATFORM] : [])];

  return (
    <div className="lg:hidden">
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
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.2, ease: EASE }}
              style={hangBelow(rect, { width: SHEET_WIDTH, dir: pageDirection(), viewport: window.innerWidth })}
              className="sheet rounded-card p-2 shadow-pop"
            >
              {items.map((item) => {
                const on = isActive(pathname, item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={on ? 'page' : undefined}
                    onClick={() => setOpen(false)}
                    className={cn(
                      'flex items-center gap-3 rounded-in px-3 py-[9px] text-body transition-colors duration-150 ease-brand',
                      on ? 'bg-white/85 font-semibold text-ink-900 shadow-hair' : 'text-ink-700 hover:bg-white/60 hover:text-ink-900',
                    )}
                  >
                    <Icon name={item.icon} size={15} className={on ? 'text-brand-600' : 'text-ink-400'} />
                    {t(item.labelKey)}
                  </Link>
                );
              })}
            </motion.nav>
          </Portal>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/** The palette's trigger, shaped like the field it opens. */
function SearchField({ onOpen, label }: { onOpen: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'glass-tile hidden h-[36px] w-[240px] shrink-0 items-center gap-2 rounded-full px-3.5 text-xs text-ink-600 sm:flex lg:w-[320px]',
        'transition-[background-color,color,box-shadow] duration-240 ease-brand hover:bg-white/85 hover:text-ink-900',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40',
      )}
    >
      <Icon name="search" size={14} />
      <span className="min-w-0 flex-1 truncate text-start">{label}</span>
      <kbd className="ltr-num hidden rounded-sm border border-ink-900/10 bg-white/70 px-[5px] py-px font-mono text-mono-xs text-ink-600 lg:inline">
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
            locale === l ? 'bg-white font-semibold text-ink-900 shadow-hair' : 'text-ink-600 hover:text-ink-900',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
