'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { signOut } from '@/lib/auth/actions';
import { cn } from '@/lib/cn';
import { LOCALE_META, LOCALES } from '@/lib/i18n';
import { T } from '@/lib/motion';
import { titleKeyFor } from '@/lib/nav';
import { nowInstant } from '@/lib/now';
import { usePrefs, useT, type Currency } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { useReduce } from '@/components/motion/reduce';
import { NotificationIsland } from '@/components/shell/NotificationIsland';
import { Avatar } from '@/components/ui/Avatar';
import { Button, IconButton } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';

/**
 * The chrome.
 *
 * It condenses past eighteen pixels of scroll and slides the page title in as
 * the real `<h1>` leaves the viewport — so the reader never loses their place,
 * and the heading is never on screen twice at once.
 */
export function Topbar({
  onOpenPalette,
  userName,
  email,
}: {
  onOpenPalette: () => void;
  /** the signed-in user, from the server — not the first `owner` row */
  userName: string;
  email: string;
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
        The title is the only thing that occupies the left half, and only once
        the real <h1> has scrolled away. Everything else lives in one row of
        equally-weighted controls on the right — a header that carries live
        readouts at rest is a header that competes with the page.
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

      <div className="ms-auto flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onOpenPalette}
          className="hidden items-center gap-2 rounded-full border border-ink-200 bg-white/70 py-[6px] pe-2 ps-3 text-xs text-ink-500 transition-colors duration-150 ease-brand hover:border-ink-300 hover:text-ink-900 sm:flex"
        >
          <Icon name="search" size={13} />
          <span>{t('action.search')}</span>
          <kbd className="ltr-num rounded-sm border border-ink-200 bg-ink-50 px-[5px] py-px font-mono text-mono-xs text-ink-500">
            ⌘K
          </kbd>
        </button>

        <WorldClocks />
        <LocaleSwitch />

        {/* The island replaces BOTH the old bell and the floating bottom
            capsule. It is the only place the product reports what is running
            and what is blocked — two surfaces for one story was two places to
            look and two chances to miss the one that mattered. */}
        <NotificationIsland />

        <Account userName={userName} email={email} />
      </div>
    </header>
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
const CURRENCY_LABEL: Record<Currency, string> = { USD: '$', EGP: 'ج.م' };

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
    <div role="group" aria-label="اللغة" className="flex items-center rounded-full border border-ink-200 bg-white/70 p-[2px]">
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

/* ── account ─────────────────────────────────────────────────────────────── */

/* `Avatar` moved to components/ui/Avatar.tsx — it is a pure atom, and leaving it
   here meant the landing page imported the whole Topbar (and with it the demo
   store) to get 14 lines. Re-exported so existing call sites keep working; the
   plain `export … from` form does NOT bind the name locally, and Topbar renders
   <Avatar> itself twice, so it is imported at the top of this file as well. */
export { Avatar };

/**
 * The account menu.
 *
 * Identity comes from the server session, not from `view.data.members` — the
 * design source picked the first row with `role: 'owner'`, which is the signed-in
 * person only for as long as the workspace has exactly one seat.
 */
function Account({ userName, email }: { userName: string; email: string }) {
  const { view } = useStudio();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const isOwner = view.data.members.find((m) => m.email === email)?.role !== 'member';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="حسابي"
        className="flex items-center gap-2 rounded-full border border-ink-200 bg-white/70 p-[3px] pe-2 transition-colors duration-150 ease-brand hover:border-ink-300"
      >
        <Avatar name={userName} size={26} />
        <Icon name="chevron-down" size={12} className="text-ink-500" />
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={T.fast}
            className="absolute end-0 top-full z-10 mt-1 w-[230px] rounded-lg border border-ink-150 bg-white p-2 shadow-pop"
          >
            <div className="flex items-center gap-3 px-2 py-2">
              <Avatar name={userName} size={34} />
              <div className="min-w-0">
                <p className="truncate text-body font-semibold">{userName}</p>
                <p className="ltr-num truncate font-mono text-mono-sm text-ink-500">{email}</p>
              </div>
            </div>
            <div className="px-2 pb-2">
              <StatusPill tone={isOwner ? 'info' : 'neutral'} icon={isOwner ? 'shield' : 'eye'}>
                {isOwner ? 'مالك' : 'عضو'}
              </StatusPill>
            </div>
            <div className="my-1 h-px bg-ink-150" />
            <Link
              href="/profile"
              role="menuitem"
              className="flex items-center gap-2 rounded-in px-2 py-[7px] text-body text-ink-600 transition-colors duration-150 ease-brand hover:bg-ink-50 hover:text-ink-900"
            >
              <Icon name="user" size={14} /> ملف المحتوى
            </Link>
            <Link
              href="/settings"
              role="menuitem"
              className="flex items-center gap-2 rounded-in px-2 py-[7px] text-body text-ink-600 transition-colors duration-150 ease-brand hover:bg-ink-50 hover:text-ink-900"
            >
              <Icon name="settings" size={14} /> الإعدادات
            </Link>
            <div className="my-1 h-px bg-ink-150" />
            {/* The design source left this as a <Button> with no handler — a dead
                control in the one menu where it matters. It posts to the real
                sign-out Server Action, which clears the httpOnly session cookie
                on the server; a client-side redirect would navigate away and
                leave the session valid. */}
            <form action={signOut}>
              <Button type="submit" size="sm" variant="ghost" icon="logout" className="w-full justify-start">
                تسجيل الخروج
              </Button>
            </form>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
