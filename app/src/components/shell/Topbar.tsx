'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { cn } from '@/lib/cn';
import { LOCALE_META, LOCALES } from '@/lib/i18n';
import { T } from '@/lib/motion';
import { titleKeyFor } from '@/lib/nav';
import { nowInstant } from '@/lib/now';
import type { OrgSummary } from '@/lib/org/types';
import { usePrefs, useT, type Currency } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { NotificationIsland } from '@/components/shell/NotificationIsland';
import { OrgSwitcher } from '@/components/shell/OrgSwitcher';
import { Avatar } from '@/components/ui/Avatar';
import { IconButton } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';

/**
 * The chrome.
 *
 * It condenses past eighteen pixels of scroll and slides the page title in as
 * the real `<h1>` leaves the viewport — so the reader never loses their place,
 * and the heading is never on screen twice at once.
 */
export function Topbar({
  onOpenPalette,
  activeOrg,
  orgs,
}: {
  onOpenPalette: () => void;
  /** the tenant this request is acting as — validated against membership in
      `getActiveOrg`, never taken from the browser's cookie directly */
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
        'no-print sticky top-0 z-40 flex items-center gap-3 border-b bg-paper/85 px-4 backdrop-blur-[10px] transition-[height,border-color] duration-240 ease-brand sm:px-6',
        condensed ? 'h-[52px] border-ink-150' : 'h-[62px] border-transparent',
      )}
    >
      {/*
        Three zones, reading from the start: the page title (only once the real
        <h1> has scrolled away), the search field, then the utility controls
        pushed to the end. A header that carries live readouts at rest is a header
        that competes with the page, so everything in that last group is quiet
        until you ask it something.
      */}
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

      {/*
        The search sits at the START of the row and the rest of the controls take
        the `ms-auto`. It used to be the last item inside that group, which parked
        it at the far end beside four icon-sized controls — a field wearing a
        chip's proportions, as far as possible from where the eye lands. Search is
        the widest thing in this header because it is the one control you aim at
        rather than glance at.
      */}
      <SearchField onOpen={onOpenPalette} label={t('action.search')} reduce={!!reduce} />

      <div className="ms-auto flex shrink-0 items-center gap-2">
        <WorldClocks />

        {/* The island replaces BOTH the old bell and the floating bottom
            capsule. It is the only place the product reports what is running
            and what is blocked — two surfaces for one story was two places to
            look and two chances to miss the one that mattered. */}
        <NotificationIsland />

        <LocaleSwitch />
        <OrgSwitcher active={activeOrg} orgs={orgs} />
      </div>
    </header>
  );
}

/* ── search ──────────────────────────────────────────────────────────────── */

/**
 * The palette's trigger, shaped like the field it opens.
 *
 * Three deliberate choices:
 *
 *  · **A rectangle with soft corners (`rounded-in`, 10px on a 36px field), not a
 *    pill.** A pill is the product's shape for *state* — the locale switch, the
 *    status chips, the plan badge. Search is an input, and inputs in this system
 *    are rectangles. Reading the shape should tell you which of the two a control
 *    is, before you have read its label.
 *
 *  · **No `⌘K` badge.** It advertised the shortcut to people who do not use
 *    shortcuts, and to people who do it was a reminder they did not need. The
 *    binding still works — it is registered in `Topbar` and unaffected by this.
 *
 *  · **The hover is a motion, not a colour swap.** The border lifts, the field
 *    takes a real white fill, the magnifier nudges toward the text, and a single
 *    soft sheen crosses the surface once. All of it is `transform`/`opacity` bar
 *    the fill, and all of it stops under `prefers-reduced-motion`.
 */
function SearchField({
  onOpen,
  label,
  reduce,
}: {
  onOpen: () => void;
  label: string;
  reduce: boolean;
}) {
  const [hover, setHover] = useState(false);

  return (
    <button
      type="button"
      onClick={onOpen}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className={cn(
        'group/search relative hidden shrink-0 overflow-hidden rounded-in border border-ink-200 bg-white/70',
        'h-[36px] w-[240px] items-center gap-2 px-3 text-xs text-ink-500 lg:w-[320px]',
        'transition-[border-color,background-color,box-shadow] duration-240 ease-brand',
        'hover:border-ink-300 hover:bg-white hover:text-ink-900 hover:shadow-[0_2px_10px_-4px_rgb(24_23_26_/_0.25)]',
        'focus-visible:border-ink-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-200 sm:flex',
      )}
    >
      {/* one sheen, crossing once per hover — not a loop, which would be a
          decoration that never stops asking for attention */}
      {!reduce ? (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-1/4"
          style={{
            background: 'linear-gradient(90deg, transparent, rgb(24 23 26 / 0.05), transparent)',
          }}
          initial={false}
          animate={hover ? { x: ['-120%', '520%'] } : { x: '-120%' }}
          transition={hover ? { duration: 0.85, ease: [0.2, 0.8, 0.25, 1] } : { duration: 0.2 }}
        />
      ) : null}

      <motion.span
        className="relative flex shrink-0 items-center"
        animate={reduce ? {} : { scale: hover ? 1.12 : 1 }}
        transition={{ type: 'spring', stiffness: 460, damping: 24 }}
      >
        <Icon name="search" size={14} />
      </motion.span>

      <span className="relative min-w-0 flex-1 truncate text-start">{label}</span>
    </button>
  );
}

/* ── world clocks ────────────────────────────────────────────────────────── */

const ZONES = [
  ['القاهرة', 'Africa/Cairo', 'Cairo'],
  ['الرياض', 'Asia/Riyadh', 'Riyadh'],
  ['دبي', 'Asia/Dubai', 'Dubai'],
  ['الكويت', 'Asia/Kuwait', 'Kuwait'],
  ['البحرين', 'Asia/Bahrain', 'Bahrain'],
  ['بيروت', 'Asia/Beirut', 'Beirut'],
  ['الدار البيضاء', 'Africa/Casablanca', 'Casablanca'],
] as const;

/**
 * The audience sits across seven offsets, and "publish at 21:00" means a
 * different thing in each one — so the clocks have to be reachable. They do not
 * have to be *running in the header*: a live readout at rest competes with the
 * page for the same attention the page was asking for. One quiet icon, and the
 * seven zones on demand.
 */
function WorldClocks() {
  const [open, setOpen] = useState(false);
  const { locale } = usePrefs();
  const t = useT();

  const at = (tz: string) =>
    new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(nowInstant());

  return (
    <div
      className="relative hidden sm:block"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <IconButton
        name="globe"
        label={t('a11y.clocks')}
        onClick={() => setOpen((o) => !o)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      />

      <AnimatePresence>
        {open ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={T.fast}
            className="absolute end-0 top-full z-10 mt-1 w-[190px] rounded-lg border border-ink-150 bg-white p-2 shadow-pop"
          >
            {ZONES.map(([labelAr, tz, labelEn]) => (
              <div key={tz} className="rule-dotted flex items-baseline justify-between gap-3 px-1 py-[5px]">
                <span className="text-xs text-ink-600">{locale === 'en' ? labelEn : labelAr}</span>
                <span className="ltr-num font-mono text-mono-lg text-ink-900 tabular-nums">{at(tz)}</span>
              </div>
            ))}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/* ── currency ────────────────────────────────────────────────────────────────
   Lives on the pages that show money — `/tools` and `/billing/credits` — rather
   than in the global chrome. A switch parked in the header of twenty-six screens
   that contain no prices is furniture. */

const CURRENCIES: Currency[] = ['USD', 'EGP'];
const CURRENCY_LABEL: Record<Currency, string> = { USD: '$', EGP: 'EGP' };

export function CurrencySwitch() {
  const { currency, setCurrency } = usePrefs();
  const t = useT();
  return (
    <div role="group" aria-label={t('a11y.currency')} className="flex items-center rounded-full border border-ink-200 bg-white p-[2px]">
      {CURRENCIES.map((c) => (
        <button
          key={c}
          type="button"
          aria-pressed={currency === c}
          onClick={() => setCurrency(c)}
          className={cn(
            'rounded-full px-[10px] py-[4px] font-mono text-mono-lg transition-colors duration-150 ease-brand',
            currency === c ? 'bg-ink-900 font-semibold text-white' : 'text-ink-500 hover:text-ink-900',
          )}
        >
          {CURRENCY_LABEL[c]}
        </button>
      ))}
    </div>
  );
}

function LocaleSwitch() {
  const { locale, setLocale } = usePrefs();
  return (
    <div role="group" aria-label="Language" className="flex items-center rounded-full border border-ink-200 bg-white/70 p-[2px]">
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={locale === l}
          onClick={() => setLocale(l)}
          title={LOCALE_META[l].label}
          className={cn(
            'rounded-full px-[9px] py-[3px] font-mono text-mono-lg uppercase transition-colors duration-150 ease-brand',
            locale === l ? 'bg-ink-900 font-semibold text-white' : 'text-ink-500 hover:text-ink-900',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

/* ── identity moved out ──────────────────────────────────────────────────────
 *
 * The account menu that lived here is now `components/shell/UserCard.tsx`, at the
 * bottom of the rail. This header's avatar is the ORGANIZATION, not the person.
 *
 * The split is the point of the tenancy work: "which workspace am I acting
 * inside" changes during a session and belongs in the chrome that answers where
 * you are; "who am I" does not change and belongs with the account. Sign-out —
 * the one control that must never become unreachable — moved with the person,
 * and it is still a real Server Action rather than a client redirect, because a
 * client redirect leaves the httpOnly session cookie perfectly valid.
 */

/* `Avatar` is re-exported here because the landing page and several older call
   sites import it from this module. The atom itself lives in components/ui. */
export { Avatar };
